import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { scanPrototype, traceFlow } from "./reader";

type FakeNode = {
  id: string;
  name: string;
  type: string;
  parent?: FakeNode;
  reactions?: unknown[];
  children?: FakeNode[];
};

const onClick = { type: "ON_CLICK" };
const isDarkMode: VariableData = { type: "BOOLEAN", resolvedType: "BOOLEAN", value: true };
const navigateTo = (destinationId: string) => ({
  type: "NODE",
  destinationId,
  navigation: "NAVIGATE",
  transition: null,
});

/**
 * Home → (button "Go") → Settings. Settings' "Back" button returns to Home
 * when a condition holds, otherwise navigates to a node that no longer exists.
 */
const buildDocument = () => {
  const label: FakeNode = {
    id: "I1:2;3:1",
    name: "Label",
    type: "TEXT",
    reactions: [{ trigger: { type: "ON_HOVER" }, actions: [{ type: "BACK" }] }],
  };
  const go: FakeNode = {
    id: "1:2",
    name: "Go",
    type: "INSTANCE",
    reactions: [{ trigger: onClick, actions: [navigateTo("2:1")] }],
    children: [label],
  };
  const home: FakeNode = { id: "1:1", name: "Home", type: "FRAME", reactions: [], children: [go] };
  const back: FakeNode = {
    id: "2:2",
    name: "Back",
    type: "FRAME",
    reactions: [
      {
        trigger: onClick,
        actions: [
          {
            type: "CONDITIONAL",
            conditionalBlocks: [
              { condition: isDarkMode, actions: [navigateTo("1:1")] },
              { actions: [navigateTo("9:9")] },
            ],
          },
        ],
      },
    ],
  };
  const settings: FakeNode = {
    id: "2:1",
    name: "Settings",
    type: "FRAME",
    reactions: [],
    children: [back],
  };
  const page = {
    id: "0:1",
    name: "Flows",
    type: "PAGE",
    flowStartingPoints: [],
    children: [home, settings],
    loadAsync: async () => {},
  };

  const link = (parent: FakeNode, children: FakeNode[] = []) => {
    for (const child of children) {
      child.parent = parent;
      link(child, child.children);
    }
  };
  link(page, page.children);
  return { page, nodes: [home, go, label, settings, back] };
};

beforeEach(() => {
  const { page, nodes } = buildDocument();
  Object.assign(globalThis, {
    figma: {
      fileKey: "file-key",
      root: { name: "Prototype file" },
      currentPage: page,
      getNodeByIdAsync: async (id: string) => nodes.find((node) => node.id === id) ?? null,
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

const ref = (id: string, name: string, type: NodeType) => ({ id, name, type });
const pageRef = ref("0:1", "Flows", "PAGE");
const homeRef = ref("1:1", "Home", "FRAME");
const settingsRef = ref("2:1", "Settings", "FRAME");

describe("scanPrototype", () => {
  test("lists nodes with reactions in layer order and resolves destinations", async () => {
    const scan = await scanPrototype(figma.currentPage);
    expect(scan).toMatchObject({ root: pageRef, nodesScanned: 6, truncated: false });
    expect(
      scan.connections.map(({ id, instanceSublayer, path, screen }) => ({
        id,
        instanceSublayer,
        path,
        screen,
      }))
    ).toEqual([
      { id: "1:2", instanceSublayer: false, path: ["Home", "Go"], screen: homeRef },
      { id: "I1:2;3:1", instanceSublayer: true, path: ["Home", "Go", "Label"], screen: homeRef },
      { id: "2:2", instanceSublayer: false, path: ["Settings", "Back"], screen: settingsRef },
    ]);
    expect(scan.connections[0].reactions[0].actions[0]).toMatchObject({
      type: "NODE",
      destination: { status: "resolved", ...settingsRef, screen: settingsRef, page: pageRef },
    });
    expect(scan.connections[2].reactions[0].actions[0]).toMatchObject({
      type: "CONDITIONAL",
      conditionalBlocks: [
        { condition: isDarkMode, actions: [{ destination: { status: "resolved", id: "1:1" } }] },
        { condition: null, actions: [{ destination: { status: "missing", id: "9:9" } }] },
      ],
    });
  });

  test("stops at maxNodes and reports truncation", async () => {
    const scan = await scanPrototype(figma.currentPage, { maxNodes: 3 });
    expect(scan.nodesScanned).toBe(3);
    expect(scan.truncated).toBe(true);
    expect(scan.connections.map(({ id }) => id)).toEqual(["1:2"]);
  });

  test("includes nodes without reactions when asked", async () => {
    const scan = await scanPrototype(figma.currentPage, { includeEmpty: true });
    expect(scan.connections.map(({ id }) => id)).toEqual(["1:1", "1:2", "I1:2;3:1", "2:1", "2:2"]);
  });
});

test("traceFlow follows screen navigation breadth-first and flags revisits", async () => {
  const trace = await traceFlow(figma.currentPage.children[0]);
  expect(trace).toMatchObject({
    fileKey: "file-key",
    fileName: "Prototype file",
    page: pageRef,
    start: homeRef,
    screens: [
      { ...homeRef, depth: 0, reachedVia: null },
      { ...settingsRef, depth: 1, reachedVia: "1:2" },
    ],
    unresolved: [{ edgeIndex: 3, destinationId: "9:9" }],
    truncated: false,
    pending: [],
  });
  expect(
    trace.edges.map(({ source, kind, conditions, toScreen, revisit }) => ({
      source: source.id,
      kind,
      conditions,
      toScreen,
      revisit,
    }))
  ).toEqual([
    { source: "1:2", kind: "screen", conditions: [], toScreen: settingsRef, revisit: false },
    {
      source: "I1:2;3:1",
      kind: "back",
      conditions: [],
      toScreen: undefined,
      revisit: undefined,
    },
    {
      source: "2:2",
      kind: "screen",
      conditions: [isDarkMode],
      toScreen: homeRef,
      revisit: true,
    },
    { source: "2:2", kind: "screen", conditions: [null], toScreen: null, revisit: undefined },
  ]);
});
