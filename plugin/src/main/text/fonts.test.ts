import { afterEach, describe, expect, test } from "bun:test";
import { ensureFont, fontsInUse, loadFontsForText, loadFontWithFallback } from "./fonts";
import type { FontSource } from "./fonts";

const inter: FontName = { family: "Inter", style: "Regular" };
const interBold: FontName = { family: "Inter", style: "Bold" };

const styledText: FontSource = {
  id: "1:1",
  characters: "Hello world",
  fontName: Symbol("mixed"),
  getRangeAllFontNames: () => [inter, interBold, { ...inter }],
};

const loaded: FontName[] = [];

const installFigma = () =>
  Object.assign(globalThis, {
    figma: {
      loadFontAsync: async (font: FontName) => {
        loaded.push(font);
      },
    },
  });

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
  loaded.length = 0;
});

describe("fontsInUse", () => {
  test("lists each font used across the text once", () => {
    expect(fontsInUse(styledText)).toEqual([inter, interBold]);
  });

  test("uses the node font when the text is empty", () => {
    expect(fontsInUse({ characters: "", fontName: inter, getRangeAllFontNames: () => [] })).toEqual(
      [inter]
    );
  });

  test("rejects empty text with mixed fonts, naming the node when it has an id", () => {
    const empty = { characters: "", fontName: Symbol("mixed"), getRangeAllFontNames: () => [] };
    expect(() => fontsInUse({ ...empty, id: "1:2" })).toThrow(
      "Cannot determine font for empty mixed-font text node: 1:2"
    );
    expect(() => fontsInUse(empty)).toThrow(
      "Cannot determine font for empty mixed-font text node: text sublayer"
    );
  });
});

test("loadFontsForText loads every distinct font", async () => {
  installFigma();
  await loadFontsForText(styledText);
  expect(loaded).toEqual([inter, interBold]);
});

test("ensureFont loads the requested font and returns it", async () => {
  installFigma();
  expect(await ensureFont("Roboto", "Medium")).toEqual({ family: "Roboto", style: "Medium" });
  expect(loaded).toEqual([{ family: "Roboto", style: "Medium" }]);
});

describe("loadFontWithFallback", () => {
  const available = [
    { family: "Inter", style: "Regular" },
    { family: "Inter", style: "Semi Bold" },
  ];

  const installFonts = () =>
    Object.assign(globalThis, {
      figma: {
        loadFontAsync: async (font: FontName) => {
          if (!available.some((f) => f.family === font.family && f.style === font.style)) {
            throw new Error(`The font "${font.family} ${font.style}" could not be loaded`);
          }
          loaded.push(font);
        },
        listAvailableFontsAsync: async () => available.map((fontName) => ({ fontName })),
      },
    });

  test("loads the requested font when it exists", async () => {
    installFonts();
    expect(await loadFontWithFallback("Inter", "Regular")).toEqual({
      font: { family: "Inter", style: "Regular" },
      substituted: false,
    });
  });

  test("falls back to a style that differs only in spacing or case", async () => {
    installFonts();
    expect(await loadFontWithFallback("Inter", "Semibold")).toEqual({
      font: { family: "Inter", style: "Semi Bold" },
      substituted: true,
    });
    expect(loaded).toEqual([{ family: "Inter", style: "Semi Bold" }]);
  });

  test("lists the family's styles when none match", async () => {
    installFonts();
    await expect(loadFontWithFallback("Inter", "Black")).rejects.toThrow(
      'Font "Inter Black" is not available. Inter styles: Regular, Semi Bold'
    );
    await expect(loadFontWithFallback("Nope", "Regular")).rejects.toThrow(
      'Font family "Nope" is not available'
    );
  });
});
