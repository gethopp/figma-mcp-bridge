import { afterEach, beforeEach, expect, test } from "bun:test";
import { setStrokeProperties } from "./strokes";

let nodes: Map<string, { id: string; type: string; name: string; [field: string]: unknown }>;

beforeEach(() => {
  nodes = new Map([
    [
      "1:1",
      {
        id: "1:1",
        type: "FRAME",
        name: "Sidebar",
        strokeWeight: 1,
        strokeTopWeight: 1,
        strokeRightWeight: 1,
        strokeBottomWeight: 1,
        strokeLeftWeight: 1,
      },
    ],
    ["1:2", { id: "1:2", type: "LINE", name: "Line", strokeWeight: 1 }],
  ]);
  Object.assign(globalThis, {
    figma: { getNodeByIdAsync: async (id: string) => nodes.get(id) ?? null },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("sets per-side stroke weights after the uniform weight", async () => {
  const result = await setStrokeProperties({
    nodeIds: ["1:1"],
    params: { strokeWeight: 0, strokeRightWeight: 1 },
  });
  expect(result).toEqual({
    nodeId: "1:1",
    nodeName: "Sidebar",
    applied: { strokeWeight: 0, strokeRightWeight: 1 },
  });
  expect(nodes.get("1:1")).toMatchObject({ strokeRightWeight: 1, strokeLeftWeight: 1 });
});

test("rejects per-side weights on nodes without them", async () => {
  await expect(
    setStrokeProperties({ nodeIds: ["1:2"], params: { strokeTopWeight: 2 } })
  ).rejects.toThrow("Node does not support per-side stroke weights: 1:2 (LINE)");
  await expect(
    setStrokeProperties({ nodeIds: ["1:1"], params: { strokeTopWeight: -1 } })
  ).rejects.toThrow("strokeTopWeight must be a non-negative number");
});
