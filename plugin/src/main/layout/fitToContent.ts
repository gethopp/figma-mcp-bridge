import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const fitToContent = async ({ nodeIds, params }: OperationInput) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for fit_to_content");
  }

  const node = await getSceneNodeById(nodeId);
  if (node.type !== "SECTION") {
    throw new Error(`fit_to_content only supports SECTION nodes (got ${node.type}: ${nodeId})`);
  }

  const padding = typeof params.padding === "number" ? params.padding : 0;
  if (!(padding >= 0)) {
    throw new Error("padding must be >= 0 for fit_to_content");
  }

  const children = node.children;
  if (children.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const child of children) {
      minX = Math.min(minX, child.x);
      minY = Math.min(minY, child.y);
      maxX = Math.max(maxX, child.x + child.width);
      maxY = Math.max(maxY, child.y + child.height);
    }
    const shiftX = padding - minX;
    const shiftY = padding - minY;
    if (shiftX !== 0 || shiftY !== 0) {
      for (const child of children) {
        child.x = child.x + shiftX;
        child.y = child.y + shiftY;
      }
    }
    const width = maxX - minX + padding * 2;
    const height = maxY - minY + padding * 2;
    node.resizeWithoutConstraints(Math.max(width, 0.01), Math.max(height, 0.01));
  } else {
    const size = Math.max(padding * 2, 0.01);
    node.resizeWithoutConstraints(size, size);
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    childCount: children.length,
  };
};
