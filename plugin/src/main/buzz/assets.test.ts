import { afterEach, beforeEach, expect, test } from "bun:test";
import { getBuzzAssetContent, getBuzzAssets, smartResizeBuzzAsset } from "./assets";

const asset = { id: "1:2", name: "Post", width: 1080, height: 1080 };

beforeEach(() => {
  Object.assign(globalThis, {
    figma: {
      editorType: "buzz",
      viewport: { canvasView: "single-asset" },
      currentPage: { focusedNode: asset },
      getCanvasGrid: () => [[], [{ ...asset }]],
      buzz: {
        getBuzzAssetTypeForNode: () => null,
        getTextContent: () => [
          { node: { id: "1:3" }, value: "Hello" },
          { node: null, value: null },
        ],
        getMediaContent: () => [
          { node: { id: "1:4" }, type: "IMAGE", hash: "abc" },
          { node: null, type: null, hash: null },
        ],
        smartResize: (node: typeof asset, width: number, height: number) => {
          node.width = width;
          node.height = height;
        },
      },
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("preserves grid rows, focus and untyped assets", () => {
  expect(getBuzzAssets()).toEqual({
    canvasView: "single-asset",
    canSmartResize: true,
    focusedNodeId: "1:2",
    grid: [[], [{ nodeId: "1:2", name: "Post", width: 1080, height: 1080, assetType: null }]],
  });
  Object.assign(figma.viewport, { canvasView: "grid" });
  expect(getBuzzAssets().focusedNodeId).toBeNull();
});

test("reports missing resize support before callers make a copy", () => {
  Reflect.deleteProperty(figma.buzz, "smartResize");
  expect(getBuzzAssets().canSmartResize).toBe(false);
});

test("returns only plain field data, including empty fields", () => {
  expect(getBuzzAssetContent({ nodeIds: ["1:2"], params: {} })).toEqual({
    nodeId: "1:2",
    text: [
      { nodeId: "1:3", value: "Hello" },
      { nodeId: null, value: null },
    ],
    media: [
      { nodeId: "1:4", type: "IMAGE", hash: "abc" },
      { nodeId: null, type: null, hash: null },
    ],
  });
});

test("resizes one grid asset and reports both sizes", () => {
  const params = { width: 1080, height: 1920 };
  expect(smartResizeBuzzAsset({ nodeIds: ["1:2"], params })).toEqual({
    nodeId: "1:2",
    previous: { width: 1080, height: 1080 },
    width: 1080,
    height: 1920,
  });
  expect(() => smartResizeBuzzAsset({ nodeIds: ["1:3"], params })).toThrow(
    "1:3 is not a grid asset"
  );
});

test("rejects other editors before accessing any Buzz API", () => {
  for (const editorType of ["figma", "figjam", "dev"]) {
    Object.assign(globalThis, { figma: { editorType } });
    expect(getBuzzAssets).toThrow("only available in Figma Buzz");
    expect(() => getBuzzAssetContent({ nodeIds: ["1:2"], params: {} })).toThrow(
      "only available in Figma Buzz"
    );
    expect(() =>
      smartResizeBuzzAsset({ nodeIds: ["1:2"], params: { width: 1, height: 1 } })
    ).toThrow("only available in Figma Buzz");
  }
});

test("reports a missing Buzz API clearly", () => {
  Object.assign(globalThis, { figma: { editorType: "buzz" } });
  expect(getBuzzAssets).toThrow("requires the Buzz API");
});

test("identifies missing methods in a partial Buzz API", () => {
  Object.assign(figma, { buzz: {} });
  expect(() =>
    smartResizeBuzzAsset({ nodeIds: ["1:2"], params: { width: 1080, height: 1920 } })
  ).toThrow("requires figma.buzz.smartResize");
});

test("reports the asset and host error when smart resize fails", () => {
  Object.assign(figma.buzz, {
    smartResize() {
      throw new Error("locked");
    },
  });
  expect(() =>
    smartResizeBuzzAsset({ nodeIds: ["1:2"], params: { width: 1080, height: 1920 } })
  ).toThrow("smart_resize_buzz_asset: 1:2: locked");
});
