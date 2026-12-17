import { requireFigmaDesign } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

type StyleTarget = "fill" | "stroke";

const linkPaintStyle = async (nodeId: string, style: PaintStyle, target: StyleTarget) => {
  const node = await getSceneNodeById(nodeId);
  let previousStyleId: string | "mixed";
  let linkedStyleId: string | "mixed";

  if (target === "fill") {
    if (
      !("setFillStyleIdAsync" in node) ||
      typeof node.setFillStyleIdAsync !== "function" ||
      !("fillStyleId" in node)
    ) {
      throw new Error(`Node does not support fill styles: ${node.id} (${node.type})`);
    }
    previousStyleId = typeof node.fillStyleId === "symbol" ? "mixed" : node.fillStyleId;
    await node.setFillStyleIdAsync(style.id);
    linkedStyleId = typeof node.fillStyleId === "symbol" ? "mixed" : node.fillStyleId;
  } else {
    if (
      !("setStrokeStyleIdAsync" in node) ||
      typeof node.setStrokeStyleIdAsync !== "function" ||
      !("strokeStyleId" in node)
    ) {
      throw new Error(`Node does not support stroke styles: ${node.id} (${node.type})`);
    }
    previousStyleId = typeof node.strokeStyleId === "symbol" ? "mixed" : node.strokeStyleId;
    await node.setStrokeStyleIdAsync(style.id);
    linkedStyleId = typeof node.strokeStyleId === "symbol" ? "mixed" : node.strokeStyleId;
  }

  if (linkedStyleId !== style.id) {
    throw new Error(`Figma did not confirm the ${target} style link on ${node.id}`);
  }
  return {
    nodeId: node.id,
    nodeName: node.name,
    target,
    styleId: style.id,
    styleName: style.name,
    previousStyleId,
    linkedStyleId,
    verified: true,
  };
};

export const applyPaintStyle = async ({ nodeIds, params }: OperationInput) => {
  requireFigmaDesign("apply_paint_style");

  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for apply_paint_style");
  }

  const styleId = params.styleId;
  if (typeof styleId !== "string" || !styleId.trim()) {
    throw new Error("styleId is required for apply_paint_style");
  }
  const target = params.target ?? "fill";
  if (target !== "fill" && target !== "stroke") {
    throw new Error("target must be fill or stroke");
  }

  const style = await figma.getStyleByIdAsync(styleId);
  if (!style || style.type !== "PAINT") {
    throw new Error(`Paint Style not found: ${styleId}`);
  }
  const localStyles = await figma.getLocalPaintStylesAsync();
  if (!localStyles.some((localStyle) => localStyle.id === style.id)) {
    throw new Error(`Paint Style is not local to this file: ${styleId}`);
  }

  if (nodeIds.length === 1) {
    return linkPaintStyle(nodeIds[0], style, target);
  }

  // Batch failures are independent, matching other per-item editing tools.
  const results = [];
  for (const nodeId of nodeIds) {
    try {
      results.push(await linkPaintStyle(nodeId, style, target));
    } catch (error) {
      results.push({
        nodeId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return {
    updatedCount: results.filter((result) => "verified" in result).length,
    failedCount: results.filter((result) => "error" in result).length,
    results,
  };
};
