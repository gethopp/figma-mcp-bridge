/**
 * figma.combineAsVariants leaves every variant at (0,0) inside the new set, so
 * combine_as_variants spaces them out; the padding keeps the set's border off
 * the variants.
 */
export const DEFAULT_VARIANT_GAP = 100;
export const VARIANT_SET_PADDING = 20;

export type VariantLayout = "ROW" | "COLUMN" | "GRID";

type Size = { width: number; height: number };

/** Start offset of each track, given the size of every track. */
const trackOffsets = (sizes: number[], gap: number) => {
  let offset = VARIANT_SET_PADDING;
  return sizes.map((size) => {
    const start = offset;
    offset += size + gap;
    return start;
  });
};

const sum = (sizes: number[]) => sizes.reduce((total, size) => total + size, 0);

/**
 * Positions for each variant, in order, and the size of the set that wraps them. Variants
 * fill rows left to right; each column is as wide as its widest variant and each row as
 * tall as its tallest. ROW is a single row and COLUMN a single column.
 */
export const layoutVariants = (
  variants: readonly Size[],
  layout: VariantLayout,
  gap: number,
  columns = variants.length
) => {
  const perRow = Math.max(
    1,
    layout === "ROW" ? variants.length : layout === "COLUMN" ? 1 : columns
  );
  const columnWidths: number[] = [];
  const rowHeights: number[] = [];
  variants.forEach(({ width, height }, index) => {
    const column = index % perRow;
    const row = Math.floor(index / perRow);
    columnWidths[column] = Math.max(columnWidths[column] ?? 0, width);
    rowHeights[row] = Math.max(rowHeights[row] ?? 0, height);
  });
  const columnX = trackOffsets(columnWidths, gap);
  const rowY = trackOffsets(rowHeights, gap);
  const span = (sizes: number[]) =>
    sum(sizes) + gap * Math.max(0, sizes.length - 1) + VARIANT_SET_PADDING * 2;
  return {
    positions: variants.map((_, index) => ({
      x: columnX[index % perRow],
      y: rowY[Math.floor(index / perRow)],
    })),
    width: span(columnWidths),
    height: span(rowHeights),
  };
};
