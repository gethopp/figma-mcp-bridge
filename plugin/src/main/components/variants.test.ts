import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { combineAsVariants, createVariantMatrix, variantCombinations } from "./variants";

type FakeParent = {
  id: string;
  type: string;
  name?: string;
  children: FakeComponent[];
  insertChild(index: number, child: FakeComponent): void;
};

type FakeComponent = {
  id: string;
  type: string;
  name: string;
  parent: FakeParent | { id: string; type: string; name?: string } | null;
  x: number;
  y: number;
  width: number;
  height: number;
  readonly variantProperties: Record<string, string>;
  clone(): FakeComponent;
  remove(): void;
};

const container = (id: string, type: string): FakeParent => {
  const parent: FakeParent = {
    id,
    type,
    children: [],
    insertChild(index, child) {
      parent.children.splice(index, 0, child);
      child.parent = parent;
    },
  };
  return parent;
};

let page: FakeParent;
let nodes: Map<string, { id: string; type: string }>;
let removed: string[];
let nextId: number;
let failCombine: boolean;
let combinedParents: (string | undefined)[];

const parseVariantName = (name: string) =>
  Object.fromEntries(name.split(", ").map((pair) => pair.split("=")));

const component = (
  id: string,
  name: string,
  width = 100,
  height = 40,
  parent: FakeParent = page
): FakeComponent => {
  const node: FakeComponent = {
    id,
    type: "COMPONENT",
    name,
    parent,
    x: 0,
    y: 0,
    width,
    height,
    get variantProperties() {
      return parseVariantName(node.name);
    },
    // Like Figma, a clone starts on the current page.
    clone: () => component(`${nextId++}:0`, node.name, width, height, page),
    remove: () => {
      removed.push(node.id);
    },
  };
  parent.children.push(node);
  nodes.set(id, node);
  return node;
};

const combine = (variants: FakeComponent[], parent: { id: string }) => {
  combinedParents = variants.map((variant) => variant.parent?.id);
  if (failCombine) throw new Error("in combineAsVariants: failed");
  const set = {
    id: `${nextId++}:0`,
    type: "COMPONENT_SET",
    name: "Component 1",
    parent,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    children: variants,
    get componentPropertyDefinitions() {
      const axes: Record<string, string[]> = {};
      for (const variant of variants) {
        for (const [axis, value] of Object.entries(variant.variantProperties)) {
          axes[axis] = [...new Set([...(axes[axis] ?? []), value])];
        }
      }
      return Object.fromEntries(
        Object.entries(axes).map(([axis, variantOptions]) => [
          axis,
          { type: "VARIANT", defaultValue: variantOptions[0], variantOptions },
        ])
      );
    },
    resizeWithoutConstraints(width: number, height: number) {
      set.width = width;
      set.height = height;
    },
  };
  for (const variant of variants) variant.parent = set;
  return set;
};

beforeEach(() => {
  page = container("0:1", "PAGE");
  nodes = new Map();
  removed = [];
  nextId = 100;
  failCombine = false;
  combinedParents = [];
  Object.assign(globalThis, {
    figma: {
      editorType: "figma",
      currentPage: page,
      getNodeByIdAsync: async (id: string) => nodes.get(id) ?? null,
      combineAsVariants: combine,
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("variantCombinations varies the first axis fastest", () => {
  expect(
    variantCombinations([
      ["Type", ["Primary", "Ghost"]],
      ["State", ["Default", "Hover"]],
    ])
  ).toEqual([
    { Type: "Primary", State: "Default" },
    { Type: "Ghost", State: "Default" },
    { Type: "Primary", State: "Hover" },
    { Type: "Ghost", State: "Hover" },
  ]);
});

describe("create_variant_matrix", () => {
  test("turns the base into the first variant and lays the rest out in a grid", async () => {
    component("1:1", "Button");
    const result = await createVariantMatrix({
      nodeIds: ["1:1"],
      params: { axes: { Type: ["Primary", "Ghost"], State: ["Default", "Hover"] }, gap: 10 },
    });
    expect(result).toMatchObject({
      nodeName: "Button",
      axes: { Type: ["Primary", "Ghost"], State: ["Default", "Hover"] },
      columns: 2,
      gap: 10,
      width: 250,
      height: 130,
      variants: [
        { nodeId: "1:1", nodeName: "Type=Primary, State=Default", x: 20, y: 20 },
        { nodeName: "Type=Ghost, State=Default", x: 130, y: 20 },
        {
          nodeName: "Type=Primary, State=Hover",
          variantProperties: { State: "Hover" },
          x: 20,
          y: 70,
        },
        { nodeName: "Type=Ghost, State=Hover", x: 130, y: 70 },
      ],
    });
  });

  test("keeps the copies beside a base that lives in a section", async () => {
    const section = container("5:1", "SECTION");
    component("1:1", "Button", 100, 40, section);
    const result = await createVariantMatrix({
      nodeIds: ["1:1"],
      params: { axes: { Type: ["Primary", "Secondary", "Ghost"] } },
    });
    expect(combinedParents).toEqual(["5:1", "5:1", "5:1"]);
    expect(result).toMatchObject({ parentId: "5:1" });
  });

  test("validates axes and the combination limit", async () => {
    component("1:1", "Button");
    await expect(
      createVariantMatrix({ nodeIds: ["1:1"], params: { axes: { "Size=": ["S"] } } })
    ).rejects.toThrow('axis "Size=" must be non-empty without "=" or ","');
    await expect(
      createVariantMatrix({ nodeIds: ["1:1"], params: { axes: { Size: ["S", "S"] } } })
    ).rejects.toThrow("axes.Size lists a value more than once");
    const many = Array.from({ length: 11 }, (_, i) => `v${i}`);
    await expect(
      createVariantMatrix({ nodeIds: ["1:1"], params: { axes: { A: many, B: many } } })
    ).rejects.toThrow("axes make more than 100 combinations");
  });

  test("rejects an oversized matrix before cloning anything", async () => {
    component("1:1", "Button");
    const values = Array.from({ length: 100 }, (_, i) => `v${i}`);
    await expect(
      createVariantMatrix({ nodeIds: ["1:1"], params: { axes: { A: values, B: values } } })
    ).rejects.toThrow("axes make more than 100 combinations");
    expect(nextId).toBe(100);
  });

  test("accepts exactly 100 combinations", async () => {
    component("1:1", "Button");
    const values = Array.from({ length: 10 }, (_, i) => `v${i}`);
    const result = await createVariantMatrix({
      nodeIds: ["1:1"],
      params: { axes: { A: values, B: values } },
    });
    expect(result.variants).toHaveLength(100);
  });

  test("removes placed copies and restores the base name when a later placement fails", async () => {
    const section = container("5:1", "SECTION");
    let placements = 0;
    section.insertChild = (index, child) => {
      placements += 1;
      if (placements === 3) throw new Error("Cannot move node");
      section.children.splice(index, 0, child);
      child.parent = section;
    };
    const base = component("1:1", "Button", 100, 40, section);
    await expect(
      createVariantMatrix({ nodeIds: ["1:1"], params: { axes: { Type: ["A", "B", "C", "D"] } } })
    ).rejects.toThrow("create_variant_matrix: cannot place a copy of 1:1");
    // 102:0 is removed by placeAfterSource; the catch removes the two placed copies.
    expect(removed.sort()).toEqual(["100:0", "101:0", "102:0"]);
    expect(base.name).toBe("Button");
  });

  test("removes the copies and restores the base name when combining fails", async () => {
    const base = component("1:1", "Button");
    failCombine = true;
    await expect(
      createVariantMatrix({ nodeIds: ["1:1"], params: { axes: { Type: ["A", "B", "C"] } } })
    ).rejects.toThrow("in combineAsVariants: failed");
    expect(removed).toEqual(["100:0", "101:0"]);
    expect(base.name).toBe("Button");
  });

  test("requires a standalone component", async () => {
    nodes.set("2:1", { id: "2:1", type: "FRAME" });
    await expect(
      createVariantMatrix({ nodeIds: ["2:1"], params: { axes: { Type: ["A"] } } })
    ).rejects.toThrow(
      "create_variant_matrix: 2:1 is a FRAME; convert it with create_component_from_node first"
    );
  });
});

test("combine_as_variants GRID defaults to one column per value of the first axis", async () => {
  component("1:1", "Size=S, Tone=Light");
  component("1:2", "Size=M, Tone=Light");
  component("1:3", "Size=S, Tone=Dark");
  component("1:4", "Size=M, Tone=Dark");
  const result = await combineAsVariants({
    nodeIds: ["1:1", "1:2", "1:3", "1:4"],
    params: { layout: "GRID", gap: 0 },
  });
  expect(result).toMatchObject({
    layout: "GRID",
    columns: 2,
    variants: [
      { x: 20, y: 20 },
      { x: 120, y: 20 },
      { x: 20, y: 60 },
      { x: 120, y: 60 },
    ],
  });
});
