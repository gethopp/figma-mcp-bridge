import { afterEach, beforeEach, expect, test } from "bun:test";
import { createStyleResolver } from "./resolve";

const local = { id: "S:heading,", type: "TEXT", name: "Heading/H1" };
const localPaint = { id: "S:fill,", type: "PAINT", name: "Fill/Primary" };
const library = { id: "S:brand,1:0", type: "PAINT", name: "Brand/Primary" };

beforeEach(() => {
  Object.assign(globalThis, {
    figma: {
      getLocalPaintStylesAsync: async () => [localPaint, library],
      getLocalTextStylesAsync: async () => [local],
      getLocalEffectStylesAsync: async () => [],
      getLocalGridStylesAsync: async () => [],
      getStyleByIdAsync: async () => null,
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("matches a local style id with or without the trailing comma", async () => {
  const resolve = createStyleResolver("apply_text_style");
  expect((await resolve(local.id, "TEXT")).id).toBe(local.id);
  expect((await resolve("S:heading", "TEXT")).id).toBe(local.id);
});

test("does not treat a library id prefix as a match", async () => {
  const resolve = createStyleResolver("apply_paint_style");
  expect((await resolve(library.id, "PAINT")).id).toBe(library.id);
  await expect(resolve("S:brand", "PAINT")).rejects.toThrow(
    'apply_paint_style: no local paint style with id or name "S:brand"'
  );
});

test("still reports a type mismatch when the trailing comma is omitted", async () => {
  const resolve = createStyleResolver("apply_text_style");
  await expect(resolve("S:fill", "TEXT")).rejects.toThrow(
    'apply_text_style: style "Fill/Primary" has type PAINT; expected TEXT'
  );
});
