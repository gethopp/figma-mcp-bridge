import { applySolidPaint } from "../appearance/fills";
import { solidPaint } from "../appearance/paints";
import { requireFigJamApi } from "../figma/editor";
import { appendToParentIfProvided, positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";
import { ensureFont } from "../text/fonts";

export const createShapeWithText = async ({ params }: OperationInput) => {
  requireFigJamApi("create_shape_with_text", "createShapeWithText", figma.createShapeWithText);

  const shape = figma.createShapeWithText();

  if (typeof params.name === "string") {
    shape.name = params.name;
  }

  if (typeof params.shapeType === "string") {
    shape.shapeType = params.shapeType as ShapeWithTextNode["shapeType"];
  }

  resizeNodeIfSupported(shape, params.width, params.height);

  if (typeof params.rotation === "number") {
    shape.rotation = params.rotation;
  }

  if (typeof params.fillHex === "string") {
    const fillOpacity = typeof params.fillOpacity === "number" ? params.fillOpacity : undefined;
    applySolidPaint(shape, params.fillHex, fillOpacity);
  }

  if (typeof params.strokeHex === "string") {
    const strokeOpacity =
      typeof params.strokeOpacity === "number" ? params.strokeOpacity : undefined;
    applySolidPaint(shape, params.strokeHex, strokeOpacity, "stroke");
  }
  if (typeof params.strokeWeight === "number") {
    shape.strokeWeight = params.strokeWeight;
  }

  if (typeof params.textFillHex === "string") {
    const textFillOpacity =
      typeof params.textFillOpacity === "number" ? params.textFillOpacity : undefined;
    shape.text.fills = [solidPaint(params.textFillHex, textFillOpacity)];
  }

  if (typeof params.characters === "string") {
    try {
      // The sublayer's current font must be loaded before any text edit.
      const currentFont = shape.text.fontName;
      if (typeof currentFont !== "symbol") {
        await figma.loadFontAsync(currentFont);
      }
      if (typeof params.fontFamily === "string" || typeof params.fontStyle === "string") {
        shape.text.fontName = await ensureFont(
          typeof params.fontFamily === "string" ? params.fontFamily : "Inter",
          typeof params.fontStyle === "string" ? params.fontStyle : "Regular"
        );
      }
      shape.text.characters = params.characters;
      if (typeof params.fontSize === "number") {
        shape.text.fontSize = params.fontSize;
      }
    } catch (e) {
      shape.remove();
      throw new Error(`Failed to set shape text: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  try {
    await appendToParentIfProvided(shape, params.parentId);
  } catch (e) {
    shape.remove();
    throw new Error(
      `Failed to append shape to parent: ${e instanceof Error ? e.message : String(e)}`
    );
  }
  positionNode(shape, params.x, params.y);

  return {
    nodeId: shape.id,
    nodeName: shape.name,
    parentId: shape.parent?.id,
    shapeType: shape.shapeType,
    characters: shape.text.characters,
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
  };
};
