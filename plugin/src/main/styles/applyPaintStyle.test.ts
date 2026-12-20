import { afterEach, describe, expect, test } from "bun:test";
import { applyPaintStyle } from "./applyPaintStyle";

const style = { id: "S:brand,1:1", type: "PAINT", name: "Brand/Primary" };

const fillable = (id: string) => ({
  id,
  name: `Fill ${id}`,
  type: "RECTANGLE",
  fillStyleId: "",
  async setFillStyleIdAsync(styleId: string) {
    this.fillStyleId = styleId;
  },
});

/** A node whose setter resolves without linking, so verification must catch it. */
const ignoresLink = (id: string) => ({
  ...fillable(id),
  async setFillStyleIdAsync() {},
});

const group = { id: "1:20", name: "Group", type: "GROUP" };

const installFigma = ({
  editorType = "figma",
  nodes = [] as { id: string }[],
  localStyles = [style],
} = {}) =>
  Object.assign(globalThis, {
    figma: {
      editorType,
      getStyleByIdAsync: async (id: string) => (id === style.id ? style : null),
      getLocalPaintStylesAsync: async () => localStyles,
      getLocalTextStylesAsync: async () => [],
      getLocalEffectStylesAsync: async () => [],
      getLocalGridStylesAsync: async () => [],
      getNodeByIdAsync: async (id: string) => nodes.find((node) => node.id === id) ?? null,
    },
  });

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

describe("apply_paint_style", () => {
  test("links a local paint style and reports the previous link", async () => {
    installFigma({ nodes: [fillable("1:10")] });
    expect(await applyPaintStyle({ nodeIds: ["1:10"], params: { styleId: style.id } })).toEqual({
      nodeId: "1:10",
      nodeName: "Fill 1:10",
      target: "fill",
      styleId: style.id,
      styleName: "Brand/Primary",
      previousStyleId: "",
      linkedStyleId: style.id,
      verified: true,
    });
  });

  test("reports per-node failures in a batch instead of aborting", async () => {
    installFigma({ nodes: [fillable("1:10"), group, ignoresLink("1:30")] });
    const result = await applyPaintStyle({
      nodeIds: ["1:10", "1:20", "9:99", "1:30"],
      params: { styleId: style.id },
    });
    expect(result).toMatchObject({
      updatedCount: 1,
      failedCount: 3,
      results: [
        { nodeId: "1:10", verified: true },
        { nodeId: "1:20", error: "Node does not support fill styles: 1:20 (GROUP)" },
        { nodeId: "9:99", error: "Node not found: 9:99" },
        { nodeId: "1:30", error: "Figma did not confirm the fill style link on 1:30" },
      ],
    });
  });

  test("throws for a single node that cannot be linked", async () => {
    installFigma({ nodes: [fillable("1:10")] });
    await expect(
      applyPaintStyle({ nodeIds: ["1:10"], params: { styleId: style.id, target: "stroke" } })
    ).rejects.toThrow("Node does not support stroke styles: 1:10 (RECTANGLE)");
  });

  test("rejects styles that are not local to the file", async () => {
    installFigma({ nodes: [fillable("1:10")], localStyles: [] });
    await expect(
      applyPaintStyle({ nodeIds: ["1:10"], params: { styleId: style.id } })
    ).rejects.toThrow(
      `apply_paint_style: style "Brand/Primary" (${style.id}) is not local to this file`
    );
  });

  test("accepts a style name in place of its id", async () => {
    installFigma({ nodes: [fillable("1:10")] });
    expect(
      await applyPaintStyle({ nodeIds: ["1:10"], params: { styleId: "Brand/Primary" } })
    ).toMatchObject({ styleId: style.id, verified: true });
  });

  test("is only available in Figma Design", async () => {
    installFigma({ editorType: "figjam" });
    await expect(
      applyPaintStyle({ nodeIds: ["1:10"], params: { styleId: style.id } })
    ).rejects.toThrow("apply_paint_style is only available in Figma Design");
  });
});
