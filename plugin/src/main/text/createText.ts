import { solidPaint } from "../appearance/paints";
import { appendToParentIfProvided, positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";
import { ensureFont } from "./fonts";

export const createText = async ({ params }: OperationInput<"create_text">) => {
  const text = figma.createText();

  const fontFamily = params.fontFamily ?? "Inter";
  const fontStyle = params.fontStyle ?? "Regular";
  text.fontName = await ensureFont(fontFamily, fontStyle);

  if (params.name !== undefined) {
    text.name = params.name;
  }
  if (params.characters !== undefined) {
    text.characters = params.characters;
  }
  if (params.fontSize !== undefined) {
    text.fontSize = params.fontSize;
  }
  if (params.fillHex !== undefined) {
    const fillOpacity = params.fillOpacity;
    text.fills = [solidPaint(params.fillHex, fillOpacity)];
  }

  if (params.textAlignHorizontal !== undefined) {
    text.textAlignHorizontal = params.textAlignHorizontal;
  }

  if (params.textAutoResize !== undefined) {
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
