import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { applyEffectStyle, applyTextStyle } from "./linkStyle";

const heading = {
  id: "S:heading,1:1",
  type: "TEXT",
  name: "Heading/H1",
  fontName: { family: "Inter", style: "Bold" },
};
const elevation = { id: "S:elevation,1:2", type: "EFFECT", name: "Elevation/1" };

const textNode = (id: string) => ({
  id,
  name: `Text ${id}`,
  type: "TEXT",
  characters: "Hi",
  fontName: { family: "Inter", style: "Regular" },
  getRangeAllFontNames: () => [{ family: "Inter", style: "Regular" }],
  textStyleId: "",
  async setTextStyleIdAsync(styleId: string) {
    this.textStyleId = styleId;
  },
});

const card = {
  id: "1:20",
  name: "Card",
  type: "FRAME",
  effectStyleId: "",
  async setEffectStyleIdAsync(styleId: string) {
    this.effectStyleId = styleId;
  },
};

let loadedFonts: string[];

beforeEach(() => {
  loadedFonts = [];
  const nodes = [textNode("1:10"), card];
  Object.assign(globalThis, {
    figma: {
      editorType: "figma",
      getNodeByIdAsync: async (id: string) => nodes.find((node) => node.id === id) ?? null,
      getLocalPaintStylesAsync: async () => [],
      getLocalTextStylesAsync: async () => [heading],
      getLocalEffectStylesAsync: async () => [elevation],
      getLocalGridStylesAsync: async () => [],
      getStyleByIdAsync: async () => null,
      loadFontAsync: async (font: FontName) => {
        loadedFonts.push(`${font.family} ${font.style}`);
      },
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

describe("apply_text_style", () => {
  test("loads the node's and the style's fonts, then links and verifies", async () => {
    const result = await applyTextStyle({ nodeIds: ["1:10"], params: { styleId: "Heading/H1" } });
    expect(loadedFonts).toEqual(["Inter Regular", "Inter Bold"]);
    expect(result).toEqual({
      nodeId: "1:10",
      nodeName: "Text 1:10",
      target: "text",
      styleId: heading.id,
      styleName: "Heading/H1",
      previousStyleId: "",
      linkedStyleId: heading.id,
      verified: true,
    });
  });

  test("reports non-text nodes per node in a batch", async () => {
    const result = await applyTextStyle({
      nodeIds: ["1:10", "1:20"],
      params: { styleId: heading.id },
    });
    expect(result).toMatchObject({
      updatedCount: 1,
      failedCount: 1,
      results: [
        { nodeId: "1:10", verified: true },
        { nodeId: "1:20", error: "Text styles can only be applied to TEXT nodes: 1:20 (FRAME)" },
      ],
    });
  });

  test("refuses a style of another type", async () => {
    await expect(
      applyTextStyle({ nodeIds: ["1:10"], params: { styleId: "Elevation/1" } })
    ).rejects.toThrow('apply_text_style: style "Elevation/1" has type EFFECT; expected TEXT');
  });
});

describe("apply_effect_style", () => {
  test("links an effect style", async () => {
    expect(
      await applyEffectStyle({ nodeIds: ["1:20"], params: { styleId: elevation.id } })
    ).toMatchObject({ target: "effect", linkedStyleId: elevation.id, verified: true });
  });

  test("is only available in Figma Design", async () => {
    Object.assign(globalThis, { figma: { editorType: "dev" } });
    await expect(
      applyEffectStyle({ nodeIds: ["1:20"], params: { styleId: elevation.id } })
    ).rejects.toThrow("apply_effect_style is only available in Figma Design");
  });
});
