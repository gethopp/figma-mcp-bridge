import { requireFigmaDesign } from "../figma/editor";
import type { OperationInput } from "../registry";
import { applyLocalStyle } from "./linkStyle";

export const applyPaintStyle = async (input: OperationInput<"apply_paint_style">) => {
  requireFigmaDesign("apply_paint_style");
  return applyLocalStyle("apply_paint_style", input, "PAINT", input.params.target ?? "fill");
};
