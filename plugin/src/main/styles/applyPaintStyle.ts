import { requireFigmaDesign } from "../figma/editor";
import type { OperationInput } from "../registry";
import { applyLocalStyle } from "./linkStyle";

export const applyPaintStyle = async (input: OperationInput) => {
  requireFigmaDesign("apply_paint_style");
  const target = input.params.target ?? "fill";
  if (target !== "fill" && target !== "stroke") {
    throw new Error("target must be fill or stroke");
  }
  return applyLocalStyle("apply_paint_style", input, "PAINT", target);
};
