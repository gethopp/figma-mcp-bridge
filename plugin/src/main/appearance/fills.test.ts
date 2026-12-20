import { afterEach, beforeEach, expect, test } from "bun:test";
import { clearPaints } from "./fills";

let nodes: Map<string, { id: string; type: string; name: string; [field: string]: unknown }>;

beforeEach(() => {
  nodes = new Map([
    [
      "1:1",
      {
        id: "1:1",
        type: "FRAME",
        name: "Ghost",
        fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1 }, opacity: 1 }],
        strokes: [],
      },
    ],
    ["1:2", { id: "1:2", type: "GROUP", name: "Group" }],
  ]);
  Object.assign(globalThis, {
    figma: { getNodeByIdAsync: async (id: string) => nodes.get(id) ?? null },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("clear_paints removes fills and returns what was there", async () => {
  expect(await clearPaints({ nodeIds: ["1:1"], params: {} })).toEqual({
    nodeId: "1:1",
    nodeName: "Ghost",
    target: "fill",
    previousPaints: [{ type: "SOLID", color: "#ffffff", opacity: 1 }],
    verified: true,
  });
  expect(nodes.get("1:1")?.fills).toEqual([]);
});

test("clear_paints keeps hidden paints in the snapshot it returns", async () => {
  const node = nodes.get("1:1");
  if (node) node.fills = [{ type: "SOLID", color: { r: 0, g: 0, b: 0 }, visible: false }];
  expect(await clearPaints({ nodeIds: ["1:1"], params: {} })).toMatchObject({
    previousPaints: [{ type: "SOLID", color: "#000000", visible: false }],
  });
});

test("clear_paints reports unsupported nodes per node", async () => {
  expect(
    await clearPaints({ nodeIds: ["1:1", "1:2"], params: { target: "stroke" } })
  ).toMatchObject({
    updatedCount: 1,
    failedCount: 1,
    results: [
      { nodeId: "1:1", previousPaints: [] },
      { nodeId: "1:2", error: "Node does not support strokes: 1:2 (GROUP)" },
    ],
  });
});
