import { solidPaint } from "../appearance/paints";
import { appendToParentIfProvided, positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";
import { ensureFont } from "./fonts";
import { isTextAlignHorizontal, isTextAutoResize } from "./properties";

export const createText = async ({ params }: OperationInput) => {
  const text = figma.createText();

  const fontFamily = typeof params.fontFamily === "string" ? params.fontFamily : "Inter";
  const fontStyle = typeof params.fontStyle === "string" ? params.fontStyle : "Regular";
  text.fontName = await ensureFont(fontFamily, fontStyle);

  if (typeof params.name === "string") {
    text.name = params.name;
  }
  if (typeof params.characters === "string") {
    text.characters = params.characters;
  }
  if (typeof params.fontSize === "number") {
    text.fontSize = params.fontSize;
  }
  if (typeof params.fillHex === "string") {
    const fillOpacity = typeof params.fillOpacity === "number" ? params.fillOpacity : undefined;
    text.fills = [solidPaint(params.fillHex, fillOpacity)];
  }

  if (isTextAlignHorizontal(params.textAlignHorizontal)) {
    text.textAlignHorizontal = params.textAlignHorizontal;
  }

  if (isTextAutoResize(params.textAutoResize)) {
    text.textAutoResize = params.textAutoResize;
  }

  resizeNodeIfSupported(text, params.width, params.height);
  await appendToParentIfProvided(text, params.parentId);
  positionNode(text, params.x, params.y);

  return {
    nodeId: text.id,
    nodeName: text.name,
    parentId: text.parent?.id,
    characters: text.characters,
    x: text.x,
    y: text.y,
    width: text.width,
    height: text.height,
  };
};
