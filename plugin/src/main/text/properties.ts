import { solidPaint } from "../appearance/paints";
import { positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";
import { ensureFont, loadFontsForText } from "./fonts";
import { getTextTargetById } from "./targets";

export const setTextProperties = async ({
  nodeIds,
  params,
}: OperationInput<"set_text_properties">) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_text_properties");
  }

  const target = await getTextTargetById(nodeId, "set_text_properties");
  const text = target.text;
  const applied: Record<string, unknown> = {};

  await loadFontsForText(text);

  if (params.fontFamily !== undefined || params.fontStyle !== undefined) {
    const currentFontName = typeof text.fontName === "symbol" ? null : text.fontName;
    const nextFamily = params.fontFamily ?? currentFontName?.family;
    const nextStyle = params.fontStyle ?? currentFontName?.style;

    if (!nextFamily || !nextStyle) {
      throw new Error(
        "fontFamily and fontStyle must resolve to a concrete font for set_text_properties"
      );
    }

    text.fontName = await ensureFont(nextFamily, nextStyle);
    applied.fontName = text.fontName;
  }

  if (params.fontSize !== undefined) {
    text.fontSize = params.fontSize;
    applied.fontSize = text.fontSize;
  }

  if (
    params.textAlignHorizontal !== undefined ||
    params.textAlignVertical !== undefined ||
    params.textAutoResize !== undefined
  ) {
    if (target.kind !== "text") {
      throw new Error(
        "textAlignHorizontal/textAlignVertical/textAutoResize are only supported on TEXT nodes — they do not exist on STICKY/SHAPE_WITH_TEXT text"
      );
    }
    const node = target.node;
    if (params.textAlignHorizontal !== undefined) {
      node.textAlignHorizontal = params.textAlignHorizontal;
      applied.textAlignHorizontal = node.textAlignHorizontal;
    }

    if (params.textAlignVertical !== undefined) {
      node.textAlignVertical = params.textAlignVertical;
      applied.textAlignVertical = node.textAlignVertical;
    }

    if (params.textAutoResize !== undefined) {
      node.textAutoResize = params.textAutoResize;
      applied.textAutoResize = node.textAutoResize;
    }
  }

  if (params.lineHeightPx !== undefined) {
    text.lineHeight = {
      unit: "PIXELS",
      value: params.lineHeightPx,
    };
    applied.lineHeight = text.lineHeight;
  }

  if (params.letterSpacingPx !== undefined) {
    text.letterSpacing = {
      unit: "PIXELS",
      value: params.letterSpacingPx,
    };
    applied.letterSpacing = text.letterSpacing;
  }

  if (params.fillHex !== undefined) {
    const fillOpacity = params.fillOpacity;
    text.fills = [solidPaint(params.fillHex, fillOpacity)];
    applied.fillHex = params.fillHex;
    applied.fillOpacity = fillOpacity ?? 1;
  }

  const node = target.node;
  if (params.x !== undefined || params.y !== undefined) {
    positionNode(node, params.x, params.y);
    applied.x = node.x;
    applied.y = node.y;
  }

  resizeNodeIfSupported(node, params.width, params.height);
  if (params.width !== undefined || params.height !== undefined) {
    applied.width = node.width;
    applied.height = node.height;
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    applied,
  };
};
