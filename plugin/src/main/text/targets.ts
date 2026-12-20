import { isSceneNode } from "../figma/lookup";

/**
 * A node whose text can be edited: a TEXT node itself, or the text sublayer of
 * a FigJam STICKY / SHAPE_WITH_TEXT node. `node` is the outer scene node (for
 * id/name/position), `text` is the editable target.
 */
export type TextTarget =
  | { kind: "text"; node: TextNode; text: TextNode }
  | { kind: "sublayer"; node: StickyNode | ShapeWithTextNode; text: TextSublayerNode };

export const getTextTargetById = async (nodeId: string, toolName: string): Promise<TextTarget> => {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!isSceneNode(node)) {
    throw new Error(`Node not found: ${nodeId}`);
  }
  if (node.type === "TEXT") {
    return { kind: "text", node, text: node };
  }
  if (node.type === "STICKY" || node.type === "SHAPE_WITH_TEXT") {
    return { kind: "sublayer", node, text: node.text };
  }
  throw new Error(
    `${toolName} supports TEXT, STICKY, and SHAPE_WITH_TEXT nodes (got ${node.type}: ${nodeId})`
  );
};
