import { afterEach, beforeEach, expect, test } from "bun:test";
import { setLayoutSizing } from "./sizing";

type FakeNode = {
  id: string;
  type: string;
  name: string;
  parent: FakeNode | null;
  layoutMode?: string;
  layoutPositioning?: string;
  layoutSizingHorizontal?: string;
  layoutSizingVertical?: string;
  width?: number;
  height?: number;
};

let nodes: Map<string, FakeNode>;

const add = (node: Omit<FakeNode, "name">) => {
  const full = {
    name: `${node.type} ${node.id}`,
    layoutSizingHorizontal: "FIXED",
    layoutSizingVertical: "FIXED",
    width: 100,
    height: 40,
    ...node,
  };
  nodes.set(full.id, full);
  return full;
};

beforeEach(() => {
  nodes = new Map();
  const page = { id: "0:1", type: "PAGE", name: "Page", parent: null };
  const stack = add({ id: "1:0", type: "FRAME", parent: page, layoutMode: "VERTICAL" });
  add({ id: "1:1", type: "FRAME", parent: stack, layoutMode: "NONE" });
  add({ id: "1:2", type: "TEXT", parent: stack });
  add({ id: "1:3", type: "RECTANGLE", parent: stack, layoutPositioning: "ABSOLUTE" });
  add({ id: "2:0", type: "FRAME", parent: page, layoutMode: "NONE" });
  Object.assign(globalThis, {
    figma: { editorType: "figma", getNodeByIdAsync: async (id: string) => nodes.get(id) ?? null },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("sets sizing and reports the previous values", async () => {
  expect(await setLayoutSizing({ nodeIds: ["1:1"], params: { horizontal: "FILL" } })).toMatchObject(
    {
      nodeId: "1:1",
      previous: { horizontal: "FIXED", vertical: "FIXED" },
      applied: { horizontal: "FILL", vertical: "FIXED" },
      verified: true,
    }
  );
  expect(
    await setLayoutSizing({ nodeIds: ["1:2"], params: { horizontal: "FILL", vertical: "HUG" } })
  ).toMatchObject({ applied: { horizontal: "FILL", vertical: "HUG" } });
});

test("explains Figma's HUG and FILL rules per node", async () => {
  const result = await setLayoutSizing({
    nodeIds: ["1:1", "2:0", "1:3"],
    params: { horizontal: "FILL", vertical: "HUG" },
  });
  expect(result).toMatchObject({
    updatedCount: 0,
    failedCount: 3,
    results: [
      { error: expect.stringContaining("vertical HUG needs an auto-layout frame or a text node") },
      { error: "horizontal FILL needs an auto-layout parent; the parent of 2:0 has none" },
      { error: "horizontal FILL does not apply to absolutely positioned 1:3" },
    ],
  });
});

test("requires an axis and is not available in FigJam", async () => {
  await expect(setLayoutSizing({ nodeIds: ["1:1"], params: {} })).rejects.toThrow(
    "set_layout_sizing: pass horizontal, vertical or both"
  );
  await expect(
    setLayoutSizing({ nodeIds: ["1:1"], params: { horizontal: "AUTO" } })
  ).rejects.toThrow("horizontal must be FIXED, HUG or FILL");
  Object.assign(globalThis, { figma: { editorType: "figjam" } });
  await expect(
    setLayoutSizing({ nodeIds: ["1:1"], params: { horizontal: "FILL" } })
  ).rejects.toThrow("set_layout_sizing is not available in FigJam");
});
