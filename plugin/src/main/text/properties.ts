import { solidPaint } from "../appearance/paints";
import { positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";
import { ensureFont, loadFontsForText } from "./fonts";
import { getTextTargetById } from "./targets";

const TEXT_ALIGN_HORIZONTAL: readonly TextNode["textAlignHorizontal"][] = [
  "LEFT",
  "CENTER",
  "RIGHT",
  "JUSTIFIED",
];
const TEXT_ALIGN_VERTICAL: readonly TextNode["textAlignVertical"][] = ["TOP", "CENTER", "BOTTOM"];
const TEXT_AUTO_RESIZE: readonly TextNode["textAutoResize"][] = [
  "NONE",
  "WIDTH_AND_HEIGHT",
  "HEIGHT",
  "TRUNCATE",
];

export const isTextAlignHorizontal = (value: unknown): value is TextNode["textAlignHorizontal"] =>
  TEXT_ALIGN_HORIZONTAL.some((align) => align === value);

const isTextAlignVertical = (value: unknown): value is TextNode["textAlignVertical"] =>
  TEXT_ALIGN_VERTICAL.some((align) => align === value);

export const isTextAutoResize = (value: unknown): value is TextNode["textAutoResize"] =>
  TEXT_AUTO_RESIZE.some((mode) => mode === value);

export const setTextProperties = async ({ nodeIds, params }: OperationInput) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_text_properties");
  }

  const target = await getTextTargetById(nodeId, "set_text_properties");
  const text = target.text;
  const applied: Record<string, unknown> = {};

  await loadFontsForText(text);

  if (typeof params.fontFamily === "string" || typeof params.fontStyle === "string") {
    const currentFontName = typeof text.fontName === "symbol" ? null : text.fontName;
    const nextFamily =
      typeof params.fontFamily === "string" ? params.fontFamily : currentFontName?.family;
    const nextStyle =
      typeof params.fontStyle === "string" ? params.fontStyle : currentFontName?.style;

    if (!nextFamily || !nextStyle) {
      throw new Error(
        "fontFamily and fontStyle must resolve to a concrete font for set_text_properties"
      );
    }

    text.fontName = await ensureFont(nextFamily, nextStyle);
    applied.fontName = text.fontName;
  }

  if (typeof params.fontSize === "number") {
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
    if (isTextAlignHorizontal(params.textAlignHorizontal)) {
      node.textAlignHorizontal = params.textAlignHorizontal;
      applied.textAlignHorizontal = node.textAlignHorizontal;
    }

    if (isTextAlignVertical(params.textAlignVertical)) {
      node.textAlignVertical = params.textAlignVertical;
      applied.textAlignVertical = node.textAlignVertical;
    }

    if (isTextAutoResize(params.textAutoResize)) {
      node.textAutoResize = params.textAutoResize;
      applied.textAutoResize = node.textAutoResize;
    }
  }

  if (typeof params.lineHeightPx === "number") {
    text.lineHeight = {
      unit: "PIXELS",
      value: params.lineHeightPx,
    };
    applied.lineHeight = text.lineHeight;
  }

  if (typeof params.letterSpacingPx === "number") {
    text.letterSpacing = {
      unit: "PIXELS",
      value: params.letterSpacingPx,
    };
    applied.letterSpacing = text.letterSpacing;
  }

  if (typeof params.fillHex === "string") {
    const fillOpacity = typeof params.fillOpacity === "number" ? params.fillOpacity : undefined;
    text.fills = [solidPaint(params.fillHex, fillOpacity)];
    applied.fillHex = params.fillHex;
    applied.fillOpacity = fillOpacity ?? 1;
  }

  const node = target.node;
  if (typeof params.x === "number" || typeof params.y === "number") {
    positionNode(node, params.x, params.y);
    applied.x = node.x;
    applied.y = node.y;
  }

  resizeNodeIfSupported(node, params.width, params.height);
  if (typeof params.width === "number" || typeof params.height === "number") {
    applied.width = node.width;
    applied.height = node.height;
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    applied,
  };
};
