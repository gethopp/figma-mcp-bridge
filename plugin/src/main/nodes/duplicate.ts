import { findBuzzAsset } from "../buzz/assets";
import { isBuzz, requireBuzz } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import { placeAfterSource } from "../figma/placement";
import type { OperationInput } from "../registry";

const cloneNode = async (
  nodeId: string,
  toolName: string
): Promise<{ source: SceneNode; clone: SceneNode }> => {
  const source = await getSceneNodeById(nodeId);
  if (!("clone" in source) || typeof source.clone !== "function") {
    throw new Error(`Node does not support duplication: ${source.id}`);
  }
  const buzz = isBuzz();
  if (buzz) requireBuzz(toolName);
  const asset = buzz ? findBuzzAsset(source.id) : undefined;
  if (asset && toolName === "duplicate_with_offset") {
    throw new Error(
      `${toolName}: Buzz controls the position of ${source.id}. Use duplicate_nodes.`
    );
  }

  if (asset && typeof figma.moveNodesToCoord !== "function") {
    throw new Error(`${toolName} requires figma.moveNodesToCoord to place a Buzz grid copy.`);
  }

  const clone = source.clone();
  if (asset) {
    // clone() alone leaves the new asset outside the Buzz grid.
    // https://developers.figma.com/docs/plugins/working-in-buzz/
    try {
      figma.moveNodesToCoord([clone.id], asset.rowIndex, asset.columnIndex + 1);
    } catch (error) {
      clone.remove();
      throw new Error(
        `${toolName}: failed to place a copy of ${source.id} on the Buzz grid: ${error}`
      );
    }
  } else {
    placeAfterSource(source, clone, toolName);
  }
  return { source, clone };
};

/**
 * Duplicates each node and describes the copy with `finish`. A single node throws on failure;
 * a batch keeps the copies it made and reports the nodes it could not duplicate.
 */
const duplicateEach = async <T>(
  toolName: string,
  nodeIds: string[],
  finish: (source: SceneNode, clone: SceneNode) => T
) => {
  if (nodeIds.length === 0) {
    throw new Error(`nodeIds is required for ${toolName}`);
  }

  const duplicates: T[] = [];
  const errors: Array<{ nodeId: string; error: string }> = [];
  for (const nodeId of nodeIds) {
    try {
      const { source, clone } = await cloneNode(nodeId, toolName);
      duplicates.push(finish(source, clone));
    } catch (error) {
      if (nodeIds.length === 1) throw error;
      errors.push({ nodeId, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return {
    duplicatedCount: duplicates.length,
    duplicates,
    ...(errors.length > 0 ? { failedCount: errors.length, errors } : {}),
  };
};

export const duplicateNodes = async ({ nodeIds }: OperationInput<"duplicate_nodes">) =>
  duplicateEach("duplicate_nodes", nodeIds, (source, clone) => ({
    sourceNodeId: source.id,
    nodeId: clone.id,
    nodeName: clone.name,
    parentId: clone.parent?.id,
  }));

export const duplicateWithOffset = async ({
  nodeIds,
  params,
}: OperationInput<"duplicate_with_offset">) => {
  const { offsetX, offsetY } = params;
  return duplicateEach("duplicate_with_offset", nodeIds, (source, clone) => {
    if ("x" in clone && "y" in clone) {
      clone.x = clone.x + offsetX;
      clone.y = clone.y + offsetY;
    }
    return {
      sourceNodeId: source.id,
      nodeId: clone.id,
      nodeName: clone.name,
      parentId: clone.parent?.id,
      x: "x" in clone ? clone.x : undefined,
      y: "y" in clone ? clone.y : undefined,
    };
  });
};
