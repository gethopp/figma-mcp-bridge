import { isFigJam } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const setAutoLayout = async ({ nodeIds, params }: OperationInput) => {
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

  if (
    params.layoutMode === "NONE" ||
    params.layoutMode === "HORIZONTAL" ||
    params.layoutMode === "VERTICAL"
  ) {
    node.layoutMode = params.layoutMode;
    applied.layoutMode = params.layoutMode;
  }

  if (typeof params.itemSpacing === "number") {
    node.itemSpacing = params.itemSpacing;
    applied.itemSpacing = params.itemSpacing;
  }
  if (typeof params.counterAxisSpacing === "number") {
    node.counterAxisSpacing = params.counterAxisSpacing;
    applied.counterAxisSpacing = params.counterAxisSpacing;
  }

  if (typeof params.paddingTop === "number") {
    node.paddingTop = params.paddingTop;
    applied.paddingTop = params.paddingTop;
  }
  if (typeof params.paddingRight === "number") {
    node.paddingRight = params.paddingRight;
    applied.paddingRight = params.paddingRight;
  }
  if (typeof params.paddingBottom === "number") {
    node.paddingBottom = params.paddingBottom;
    applied.paddingBottom = params.paddingBottom;
  }
  if (typeof params.paddingLeft === "number") {
    node.paddingLeft = params.paddingLeft;
    applied.paddingLeft = params.paddingLeft;
  }

  if (
    params.primaryAxisAlignItems === "MIN" ||
    params.primaryAxisAlignItems === "MAX" ||
    params.primaryAxisAlignItems === "CENTER" ||
    params.primaryAxisAlignItems === "SPACE_BETWEEN"
  ) {
    node.primaryAxisAlignItems = params.primaryAxisAlignItems;
    applied.primaryAxisAlignItems = params.primaryAxisAlignItems;
  }
  if (
    params.counterAxisAlignItems === "MIN" ||
    params.counterAxisAlignItems === "MAX" ||
    params.counterAxisAlignItems === "CENTER" ||
    params.counterAxisAlignItems === "BASELINE"
  ) {
    node.counterAxisAlignItems = params.counterAxisAlignItems;
    applied.counterAxisAlignItems = params.counterAxisAlignItems;
  }

  if (params.primaryAxisSizingMode === "FIXED" || params.primaryAxisSizingMode === "AUTO") {
    node.primaryAxisSizingMode = params.primaryAxisSizingMode;
    applied.primaryAxisSizingMode = params.primaryAxisSizingMode;
  }
  if (params.counterAxisSizingMode === "FIXED" || params.counterAxisSizingMode === "AUTO") {
    node.counterAxisSizingMode = params.counterAxisSizingMode;
    applied.counterAxisSizingMode = params.counterAxisSizingMode;
  }

  if (params.layoutWrap === "NO_WRAP" || params.layoutWrap === "WRAP") {
    node.layoutWrap = params.layoutWrap;
    applied.layoutWrap = params.layoutWrap;
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    applied,
  };
};
