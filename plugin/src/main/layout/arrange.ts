import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

const distribute =
  <K extends "distribute_horizontally" | "distribute_vertically">(toolName: K) =>
  async ({ nodeIds }: OperationInput<K>) => {
    const horizontal = toolName === "distribute_horizontally";
    if (nodeIds.length < 3) {
      throw new Error(`${toolName} requires at least 3 nodeIds`);
    }

    const nodes = await Promise.all(nodeIds.map((id) => getSceneNodeById(id)));
    const pos = (n: SceneNode): number => (horizontal ? n.x : n.y);
    const size = (n: SceneNode): number => (horizontal ? n.width : n.height);
    const setPos = (n: SceneNode, value: number): void => {
      if (horizontal) n.x = value;
      else n.y = value;
    };

    const sorted = [...nodes].sort((a, b) => pos(a) - pos(b));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const span = pos(last) + size(last) - pos(first);
    const totalSize = sorted.reduce((sum, n) => sum + size(n), 0);
    const gap = (span - totalSize) / (sorted.length - 1);

    // First and last stay put; everything in between is repositioned so the
    // gaps between consecutive edges are equal.
    let cursor = pos(first) + size(first);
    const results = [];
    for (let i = 1; i < sorted.length; i++) {
      const node = sorted[i];
      const next = cursor + gap;
      setPos(node, next);
      results.push({ nodeId: node.id, [horizontal ? "x" : "y"]: next });
      cursor = next + size(node);
    }

    return {
      axis: horizontal ? "horizontal" : "vertical",
      gap,
      movedCount: results.length,
      results,
    };
  };

export const distributeHorizontally = distribute("distribute_horizontally");
export const distributeVertically = distribute("distribute_vertically");

export const alignToGrid = async ({ nodeIds, params }: OperationInput<"align_to_grid">) => {
  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for align_to_grid");
  }
  const { gridSize } = params;

  const nodes = await Promise.all(nodeIds.map((id) => getSceneNodeById(id)));
  const results = nodes.map((node) => {
    node.x = Math.round(node.x / gridSize) * gridSize;
    node.y = Math.round(node.y / gridSize) * gridSize;
    return { nodeId: node.id, x: node.x, y: node.y };
  });

  return {
    gridSize,
    updatedCount: results.length,
    results,
  };
};

const placeRelative =
  <K extends "place_below" | "place_right_of">(toolName: K) =>
  async ({ nodeIds, params }: OperationInput<K>) => {
    const below = toolName === "place_below";
    const nodeId = nodeIds[0];
    if (!nodeId) {
      throw new Error(`nodeIds is required for ${toolName}`);
    }
    const { relativeToId, gap = 0, align = "start" } = params;

    const target = await getSceneNodeById(nodeId);
    const relativeTo = await getSceneNodeById(relativeToId);

    if (below) {
      target.y = relativeTo.y + relativeTo.height + gap;
      target.x =
        align === "center" ? relativeTo.x + (relativeTo.width - target.width) / 2 : relativeTo.x;
    } else {
      target.x = relativeTo.x + relativeTo.width + gap;
      target.y =
        align === "center" ? relativeTo.y + (relativeTo.height - target.height) / 2 : relativeTo.y;
    }

    return {
      nodeId: target.id,
      nodeName: target.name,
      x: target.x,
      y: target.y,
    };
  };

export const placeBelow = placeRelative("place_below");
export const placeRightOf = placeRelative("place_right_of");
