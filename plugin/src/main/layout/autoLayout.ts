import { isFigJam } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const setAutoLayout = async ({ nodeIds, params }: OperationInput<"set_auto_layout">) => {
  if (isFigJam()) {
    throw new Error("set_auto_layout is not available in FigJam");
  }
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_auto_layout");
  }

  const node = await getSceneNodeById(nodeId);
  if (node.type === "SECTION") {
    throw new Error(`Auto-layout is not supported on sections in Figma's API: ${node.id}`);
  }
  if (!("layoutMode" in node)) {
    throw new Error(`Node does not support auto-layout: ${node.id}`);
  }
  const applied: Record<string, unknown> = {};

  if (params.layoutMode !== undefined) {
    node.layoutMode = params.layoutMode;
    applied.layoutMode = params.layoutMode;
  }

  if (params.itemSpacing !== undefined) {
    node.itemSpacing = params.itemSpacing;
    applied.itemSpacing = params.itemSpacing;
  }
  if (params.counterAxisSpacing !== undefined) {
    node.counterAxisSpacing = params.counterAxisSpacing;
    applied.counterAxisSpacing = params.counterAxisSpacing;
  }

  if (params.paddingTop !== undefined) {
    node.paddingTop = params.paddingTop;
    applied.paddingTop = params.paddingTop;
  }
  if (params.paddingRight !== undefined) {
    node.paddingRight = params.paddingRight;
    applied.paddingRight = params.paddingRight;
  }
  if (params.paddingBottom !== undefined) {
    node.paddingBottom = params.paddingBottom;
    applied.paddingBottom = params.paddingBottom;
  }
  if (params.paddingLeft !== undefined) {
    node.paddingLeft = params.paddingLeft;
    applied.paddingLeft = params.paddingLeft;
  }

  if (params.primaryAxisAlignItems !== undefined) {
    node.primaryAxisAlignItems = params.primaryAxisAlignItems;
    applied.primaryAxisAlignItems = params.primaryAxisAlignItems;
  }
  if (params.counterAxisAlignItems !== undefined) {
    node.counterAxisAlignItems = params.counterAxisAlignItems;
    applied.counterAxisAlignItems = params.counterAxisAlignItems;
  }

  if (params.primaryAxisSizingMode !== undefined) {
    node.primaryAxisSizingMode = params.primaryAxisSizingMode;
    applied.primaryAxisSizingMode = params.primaryAxisSizingMode;
  }
  if (params.counterAxisSizingMode !== undefined) {
    node.counterAxisSizingMode = params.counterAxisSizingMode;
    applied.counterAxisSizingMode = params.counterAxisSizingMode;
  }

  if (params.layoutWrap !== undefined) {
    node.layoutWrap = params.layoutWrap;
    applied.layoutWrap = params.layoutWrap;
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    applied,
  };
};
