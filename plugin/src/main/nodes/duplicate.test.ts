import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { duplicateNodes, duplicateWithOffset } from "./duplicate";

type FakeParent = {
  id: string;
  type: string;
  children: FakeNode[];
  insertChild(index: number, child: FakeNode): void;
};

type FakeNode = {
  id: string;
  type: string;
  name: string;
  parent: FakeParent;
  x: number;
  y: number;
  clone(): FakeNode;
  remove(): void;
};

let page: FakeParent;
let nodes: Map<string, FakeNode>;
let removed: string[];
let nextId: number;

const container = (id: string, type: string, rejectChildren = false): FakeParent => {
  const parent: FakeParent = {
    id,
    type,
    children: [],
    insertChild(index, child) {
      if (rejectChildren) throw new Error("Cannot move node. New parent is an instance");
      child.parent.children = child.parent.children.filter((entry) => entry !== child);
      parent.children.splice(index, 0, child);
      child.parent = parent;
    },
  };
  return parent;
};

const frame = (id: string, parent: FakeParent, x = 0, y = 0): FakeNode => {
  const node: FakeNode = {
    id,
    type: "FRAME",
    name: `Frame ${id}`,
    parent,
    x,
    y,
    // Like Figma, a clone keeps its local x/y but starts on the current page.
    clone: () => frame(`${nextId++}:0`, page, node.x, node.y),
    remove: () => {
      removed.push(node.id);
    },
  };
  parent.children.push(node);
  nodes.set(id, node);
  return node;
};

beforeEach(() => {
  page = container("0:1", "PAGE");
  nodes = new Map();
  removed = [];
  nextId = 100;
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

describe("duplicate_nodes", () => {
  test("places each duplicate right after its source in the same parent", async () => {
    const section = container("5:1", "SECTION");
    frame("1:1", section);
    frame("1:2", section);
    const result = await duplicateNodes({ nodeIds: ["1:1"], params: {} });
    expect(result).toEqual({
      duplicatedCount: 1,
      duplicates: [
        { sourceNodeId: "1:1", nodeId: "100:0", nodeName: "Frame 100:0", parentId: "5:1" },
      ],
    });
    expect(section.children.map((child) => child.id)).toEqual(["1:1", "100:0", "1:2"]);
    expect(page.children).toEqual([]);
  });

  test("removes the copy and names the source when the parent rejects it", async () => {
    frame("1:1", container("I5:1", "INSTANCE", true));
    await expect(duplicateNodes({ nodeIds: ["1:1"], params: {} })).rejects.toThrow(
      "duplicate_nodes: cannot place a copy of 1:1 next to it in I5:1 (INSTANCE)"
    );
    expect(removed).toEqual(["100:0"]);
  });

  test("keeps the copies it made and reports the nodes that failed in a batch", async () => {
    const section = container("5:1", "SECTION");
    frame("1:1", section);
    frame("1:2", container("I5:1", "INSTANCE", true));
    frame("1:3", section);
    const result = await duplicateNodes({ nodeIds: ["1:1", "1:2", "1:3"], params: {} });
    expect(result).toEqual({
      duplicatedCount: 2,
      duplicates: [
        { sourceNodeId: "1:1", nodeId: "100:0", nodeName: "Frame 100:0", parentId: "5:1" },
        { sourceNodeId: "1:3", nodeId: "102:0", nodeName: "Frame 102:0", parentId: "5:1" },
      ],
      failedCount: 1,
      errors: [
        {
          nodeId: "1:2",
          error: expect.stringContaining("duplicate_nodes: cannot place a copy of 1:2"),
        },
      ],
    });
    expect(removed).toEqual(["101:0"]);
  });
});

describe("duplicate_with_offset", () => {
  test("applies the offset in the source parent's coordinates", async () => {
    const section = container("5:1", "SECTION");
    frame("1:1", section, 200, 200);
    const result = await duplicateWithOffset({
      nodeIds: ["1:1"],
      params: { offsetX: 1640, offsetY: -50 },
    });
    expect(result.duplicates).toEqual([
      {
        sourceNodeId: "1:1",
        nodeId: "100:0",
        nodeName: "Frame 100:0",
        parentId: "5:1",
        x: 1840,
        y: 150,
      },
    ]);
  });

  test("reports a missing node in a batch without dropping the other copies", async () => {
    frame("1:1", container("5:1", "SECTION"), 0, 0);
    const result = await duplicateWithOffset({
      nodeIds: ["9:9", "1:1"],
      params: { offsetX: 10, offsetY: 0 },
    });
    expect(result).toMatchObject({
      duplicatedCount: 1,
      duplicates: [{ sourceNodeId: "1:1", x: 10 }],
      failedCount: 1,
      errors: [{ nodeId: "9:9" }],
    });
  });
});

describe("Buzz grid copies", () => {
  test("inserts after the source and keeps nested layers in their parent", async () => {
    const asset = frame("1:1", page);
    const moves: unknown[] = [];
    Object.assign(figma, {
      editorType: "buzz",
      buzz: {},
      getCanvasGrid: () => [[], [asset]],
      moveNodesToCoord: (...args: unknown[]) => moves.push(args),
    });
    const nested = container("1:1", "FRAME");
    frame("1:2", nested);
    await duplicateNodes({ nodeIds: ["1:1", "1:2"], params: {} });
    expect(moves).toEqual([[["100:0"], 1, 1]]);
    expect(nested.children.map((node) => node.id)).toEqual(["1:2", "101:0"]);
  });

  test("uses current grid positions across a batch even when the parent is a row", async () => {
    const row = container("2:1", "ROW");
    const first = frame("1:1", row);
    const second = frame("1:2", row);
    const grid = [[first, second]];
    Object.assign(figma, {
      editorType: "buzz",
      buzz: {},
      getCanvasGrid: () => grid,
      moveNodesToCoord: ([id]: string[], rowIndex: number, columnIndex: number) => {
        const copy = nodes.get(id);
        if (!copy) throw new Error("Missing clone");
        grid[rowIndex].splice(columnIndex, 0, copy);
      },
    });
    await duplicateNodes({ nodeIds: [first.id, second.id], params: {} });
    expect(grid[0].map((node) => node.id)).toEqual(["1:1", "100:0", "1:2", "101:0"]);
  });

  test("does not clone a grid asset when placement is unavailable", async () => {
    const asset = frame("1:1", page);
    Object.assign(figma, {
      editorType: "buzz",
      buzz: {},
      getCanvasGrid: () => [[asset]],
    });
    await expect(duplicateNodes({ nodeIds: [asset.id], params: {} })).rejects.toThrow(
      "requires figma.moveNodesToCoord"
    );
    expect(page.children).toEqual([asset]);
  });

  test("rejects grid offsets before cloning and cleans up a failed grid insertion", async () => {
    const asset = frame("1:1", page);
    Object.assign(figma, {
      editorType: "buzz",
      buzz: {},
      getCanvasGrid: () => [[asset]],
      moveNodesToCoord: () => {
        throw new Error("locked");
      },
    });
    await expect(
      duplicateWithOffset({ nodeIds: ["1:1"], params: { offsetX: 1, offsetY: 2 } })
    ).rejects.toThrow("Use duplicate_nodes");
    await expect(duplicateNodes({ nodeIds: ["1:1"], params: {} })).rejects.toThrow("locked");
    expect(removed).toEqual(["100:0"]);
  });
});
