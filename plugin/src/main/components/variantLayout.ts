/**
 * figma.combineAsVariants leaves every variant at (0,0) inside the new set, so
 * combine_as_variants spaces them out; the padding keeps the set's border off
 * the variants.
 */
export const DEFAULT_VARIANT_GAP = 100;
export const VARIANT_SET_PADDING = 20;

export type VariantLayout = "ROW" | "COLUMN";

type Size = { width: number; height: number };

/** Positions for each variant, in order, and the size of the set that wraps them. */
export const layoutVariants = (variants: readonly Size[], layout: VariantLayout, gap: number) => {
  let offset = VARIANT_SET_PADDING;
  let crossSize = 0;
  const positions = variants.map(({ width, height }) => {
    if (layout === "ROW") {
      const position = { x: offset, y: VARIANT_SET_PADDING };
      offset += width + gap;
      crossSize = Math.max(crossSize, height);
      return position;
    }
    const position = { x: VARIANT_SET_PADDING, y: offset };
    offset += height + gap;
    crossSize = Math.max(crossSize, width);
    return position;
  });
  const mainSize = offset - gap + VARIANT_SET_PADDING;
  crossSize += VARIANT_SET_PADDING * 2;
  return {
    positions,
    width: layout === "ROW" ? mainSize : crossSize,
    height: layout === "ROW" ? crossSize : mainSize,
  };
};
