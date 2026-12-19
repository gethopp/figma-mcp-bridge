import { expect, test } from "bun:test";
import { layoutVariants } from "./variantLayout";

const variants = [
  { width: 100, height: 40 },
  { width: 120, height: 60 },
];

test("lays variants out in a padded row sized to the tallest variant", () => {
  expect(layoutVariants(variants, "ROW", 10)).toEqual({
    positions: [
      { x: 20, y: 20 },
      { x: 130, y: 20 },
    ],
    width: 270,
    height: 100,
  });
});

test("lays variants out in a padded column sized to the widest variant", () => {
  expect(layoutVariants(variants, "COLUMN", 0)).toEqual({
    positions: [
      { x: 20, y: 20 },
      { x: 20, y: 60 },
    ],
    width: 160,
    height: 140,
  });
});

test("lays variants out in a grid with per-column widths and per-row heights", () => {
  const grid = [
    { width: 100, height: 40 },
    { width: 120, height: 60 },
    { width: 80, height: 50 },
  ];
  expect(layoutVariants(grid, "GRID", 10, 2)).toEqual({
    positions: [
      { x: 20, y: 20 },
      { x: 130, y: 20 },
      { x: 20, y: 90 },
    ],
    width: 270,
    height: 160,
  });
});
