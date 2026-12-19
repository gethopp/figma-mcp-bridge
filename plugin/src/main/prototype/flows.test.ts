import { afterEach, beforeEach, expect, test } from "bun:test";
import { setFlowStartingPoints } from "./flows";

type FakeNode = { id: string; type: string; name: string; parent: FakeNode | null };

let nodes: Map<string, FakeNode>;
let page: FakeNode & {
  flowStartingPoints: { nodeId: string; name: string }[];
  loadAsync(): Promise<void>;
};
let loaded: boolean;

const add = (id: string, type: string, parent: FakeNode | null, name = `${type} ${id}`) => {
  const node = { id, type, name, parent };
  nodes.set(id, node);
  return node;
};

beforeEach(() => {
  nodes = new Map();
  loaded = false;
  page = {
    id: "0:1",
    type: "PAGE",
    name: "Screens",
    parent: null,
    flowStartingPoints: [{ nodeId: "1:1", name: "Old flow" }],
    loadAsync: async () => {
      loaded = true;
    },
  };
  nodes.set(page.id, page);
  add("1:1", "FRAME", page, "Dashboard / Light");
  const section = add("2:0", "SECTION", page);
  add("2:1", "FRAME", section, "Dashboard / Dark");
  const frame = add("3:0", "FRAME", page);
  add("3:1", "FRAME", frame, "Nested");
  add("4:0", "RECTANGLE", page);
  Object.assign(globalThis, {
    figma: {
      editorType: "figma",
      currentPage: page,
      getNodeByIdAsync: async (id: string) => nodes.get(id) ?? null,
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("replaces the current page's flows, accepting frames inside sections", async () => {
  const flows = [
    { nodeId: "1:1", name: "Light flow" },
    { nodeId: "2:1", name: "Dark flow" },
  ];
  expect(await setFlowStartingPoints({ nodeIds: [], params: { flows } })).toEqual({
    pageId: "0:1",
    pageName: "Screens",
    previousFlows: [{ nodeId: "1:1", name: "Old flow" }],
    flows,
    verified: true,
  });
  expect(loaded).toBe(true);
});

test("clears flows with an empty list", async () => {
  const result = await setFlowStartingPoints({ nodeIds: [], params: { pageId: "0:1", flows: [] } });
  expect(result).toMatchObject({ flows: [] });
  expect(page.flowStartingPoints).toEqual([]);
});

test("rejects nested frames, non-frames and repeated nodes without changing anything", async () => {
  await expect(
    setFlowStartingPoints({ nodeIds: [], params: { flows: [{ nodeId: "3:1", name: "x" }] } })
  ).rejects.toThrow('frame "Nested" (3:1) must sit directly on page "Screens" or inside a section');
  await expect(
    setFlowStartingPoints({ nodeIds: [], params: { flows: [{ nodeId: "4:0", name: "x" }] } })
  ).rejects.toThrow("4:0 is a RECTANGLE; flows start on frames");
  await expect(
    setFlowStartingPoints({
      nodeIds: [],
      params: {
        flows: [
          { nodeId: "1:1", name: "a" },
          { nodeId: "1:1", name: "b" },
        ],
      },
    })
  ).rejects.toThrow("1:1 is listed more than once");
  expect(page.flowStartingPoints).toEqual([{ nodeId: "1:1", name: "Old flow" }]);
});

test("is not available in FigJam", async () => {
  Object.assign(globalThis, { figma: { editorType: "figjam" } });
  await expect(setFlowStartingPoints({ nodeIds: [], params: { flows: [] } })).rejects.toThrow(
    "set_flow_starting_points is not available in FigJam"
  );
});
