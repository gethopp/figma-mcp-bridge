import { applySolidPaint } from "../appearance/fills";
import { solidPaint } from "../appearance/paints";
import { requireFigJamApi } from "../figma/editor";
import { appendToParentIfProvided, positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";
import { ensureFont } from "../text/fonts";

export const createShapeWithText = async ({ params }: OperationInput<"create_shape_with_text">) => {
  requireFigJamApi("create_shape_with_text", "createShapeWithText", figma.createShapeWithText);

  const shape = figma.createShapeWithText();

  if (params.name !== undefined) {
    shape.name = params.name;
  }

  if (params.shapeType !== undefined) {
    shape.shapeType = params.shapeType;
  }

  resizeNodeIfSupported(shape, params.width, params.height);

  if (params.rotation !== undefined) {
    shape.rotation = params.rotation;
  }

  if (params.fillHex !== undefined) {
    const fillOpacity = params.fillOpacity;
    applySolidPaint(shape, params.fillHex, fillOpacity);
  }

  if (params.strokeHex !== undefined) {
    const strokeOpacity = params.strokeOpacity;
    applySolidPaint(shape, params.strokeHex, strokeOpacity, "stroke");
  }
  if (params.strokeWeight !== undefined) {
    shape.strokeWeight = params.strokeWeight;
  }

  if (params.textFillHex !== undefined) {
    const textFillOpacity = params.textFillOpacity;
    shape.text.fills = [solidPaint(params.textFillHex, textFillOpacity)];
  }

  if (params.characters !== undefined) {
    try {
      // The sublayer's current font must be loaded before any text edit.
      const currentFont = shape.text.fontName;
      if (typeof currentFont !== "symbol") {
        await figma.loadFontAsync(currentFont);
      }
      if (params.fontFamily !== undefined || params.fontStyle !== undefined) {
        shape.text.fontName = await ensureFont(
          params.fontFamily ?? "Inter",
          params.fontStyle ?? "Regular"
        );
      }
      shape.text.characters = params.characters;
      if (params.fontSize !== undefined) {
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
