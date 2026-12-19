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
  const clone = source.clone();
  placeAfterSource(source, clone, toolName);
  return { source, clone };
};

export const duplicateNodes = async ({ nodeIds }: OperationInput) => {
  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for duplicate_nodes");
  }

  const duplicates = [];
  for (const nodeId of nodeIds) {
    const { source, clone } = await cloneNode(nodeId, "duplicate_nodes");
    duplicates.push({
      sourceNodeId: source.id,
      nodeId: clone.id,
      nodeName: clone.name,
      parentId: clone.parent?.id,
    });
  }

  return {
    duplicatedCount: duplicates.length,
    duplicates,
  };
};

export const duplicateWithOffset = async ({ nodeIds, params }: OperationInput) => {
  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for duplicate_with_offset");
  }
  const { offsetX, offsetY } = params;
  if (typeof offsetX !== "number" || typeof offsetY !== "number") {
    throw new Error("offsetX and offsetY are required for duplicate_with_offset");
  }

  const duplicates = [];
  for (const nodeId of nodeIds) {
    const { source, clone } = await cloneNode(nodeId, "duplicate_with_offset");
    if ("x" in clone && "y" in clone) {
      clone.x = clone.x + offsetX;
      clone.y = clone.y + offsetY;
    }
    duplicates.push({
      sourceNodeId: source.id,
      nodeId: clone.id,
      nodeName: clone.name,
      parentId: clone.parent?.id,
      x: "x" in clone ? clone.x : undefined,
      y: "y" in clone ? clone.y : undefined,
    });
  }

  return {
    duplicatedCount: duplicates.length,
    duplicates,
  };
};
