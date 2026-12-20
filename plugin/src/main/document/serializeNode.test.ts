import { afterEach, describe, expect, test } from "bun:test";
import { serializeNode, serializeWithDepth } from "./serializeNode";

const title = {
  id: "1:3",
  name: "Title",
  type: "TEXT",
  visible: true,
  x: 16,
  y: 16,
  width: 200,
  height: 24,
  fills: [{ type: "SOLID", color: { r: 0, g: 0, b: 0 }, opacity: 1 }],
  characters: "Hello",
  fontName: { family: "Inter", style: "Bold" },
  fontSize: Symbol("mixed"),
  fontWeight: 700,
  textDecoration: "NONE",
  lineHeight: { unit: "AUTO" },
  letterSpacing: { unit: "PERCENT", value: 0 },
  textAlignHorizontal: "LEFT",
  textAlignVertical: "TOP",
  textAutoResize: "WIDTH_AND_HEIGHT",
};

const hidden = { id: "1:4", name: "Hidden", type: "RECTANGLE", visible: false };

const card = {
  id: "1:2",
  name: "Card",
  type: "FRAME",
  visible: true,
  x: 0,
  y: 0,
  width: 320,
  height: 200,
  layoutMode: "NONE",
  children: [title, hidden],
};

const sticky = {
  id: "2:1",
  name: "Note",
  type: "STICKY",
  visible: true,
  text: { characters: "Remember" },
};

const nodes = [card, title, hidden, sticky];

const installPage = (children: object[]) =>
  Object.assign(globalThis, {
    figma: {
      currentPage: { id: "0:1", name: "Page 1", type: "PAGE", children },
      getNodeByIdAsync: async (id: string) => nodes.find((node) => node.id === id) ?? null,
    },
  });

const variableNames: Record<string, string> = {
  "VariableID:1:1": "color/accent/primary",
  "VariableID:1:2": "radius/md",
};

/** Serializes `node` as the only child of the current page, with variable lookups installed. */
const serializeOnPage = async (node: object) => {
  Object.assign(globalThis, {
    figma: {
      currentPage: { id: "0:1", name: "Page 1", type: "PAGE", children: [node] },
      variables: {
        getVariableByIdAsync: async (id: string) =>
          variableNames[id] ? { id, name: variableNames[id] } : null,
        getVariableCollectionByIdAsync: async (id: string) =>
          id === "VariableCollectionId:1:0"
            ? {
                id,
                name: "Theme",
                modes: [
                  { modeId: "1:0", name: "Light" },
                  { modeId: "1:1", name: "Dark" },
                ],
              }
            : null,
      },
    },
  });
  const page = await serializeNode(figma.currentPage);
  return page.children?.[0];
};

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

const serializedTitle = {
  id: "1:3",
  name: "Title",
  type: "TEXT",
  bounds: { x: 16, y: 16, width: 200, height: 24 },
  characters: "Hello",
  styles: {
    visible: true,
    fills: [{ type: "SOLID" as const, color: "#000000", opacity: 1 }],
    fontSize: "mixed",
    fontFamily: "Inter",
    fontStyle: "Bold",
    fontWeight: 700,
    textDecoration: "NONE",
    lineHeight: { unit: "AUTO" },
    letterSpacing: { value: 0, unit: "PERCENT" },
    textAlignHorizontal: "LEFT",
    textAlignVertical: "TOP",
    textAutoResize: "WIDTH_AND_HEIGHT",
  },
};

describe("serializeNode", () => {
  test("serializes the visible subtree, text styles and hex paints", async () => {
    installPage([card]);
    expect(await serializeNode(figma.currentPage)).toEqual({
      id: "0:1",
      name: "Page 1",
      type: "PAGE",
      styles: {},
      children: [
        {
          id: "1:2",
          name: "Card",
          type: "FRAME",
          bounds: { x: 0, y: 0, width: 320, height: 200 },
          styles: { visible: true },
          children: [serializedTitle],
        },
      ],
    });
  });

  test("reads FigJam sticky text from its sublayer", async () => {
    installPage([sticky]);
    expect((await serializeNode(figma.currentPage)).children).toEqual([
      {
        id: "2:1",
        name: "Note",
        type: "STICKY",
        styles: { visible: true },
        characters: "Remember",
      },
    ]);
  });

  test("reports bound variables, style links, explicit modes and property references", async () => {
    const swatch = {
      id: "3:1",
      name: "Swatch",
      type: "RECTANGLE",
      visible: true,
      fillStyleId: "",
      effectStyleId: "S:elevation",
      boundVariables: {
        topLeftRadius: { type: "VARIABLE_ALIAS", id: "VariableID:1:2" },
        fills: [{ type: "VARIABLE_ALIAS", id: "VariableID:1:1" }],
        strokes: [],
        componentProperties: { "Show#1:0": { type: "VARIABLE_ALIAS", id: "VariableID:9:9" } },
      },
      explicitVariableModes: { "VariableCollectionId:1:0": "1:1" },
      componentPropertyReferences: { visible: "Show icon#1:2", characters: undefined },
    };
    expect((await serializeOnPage(swatch))?.styles).toEqual({
      visible: true,
      fillStyleId: "",
      effectStyleId: "S:elevation",
      boundVariables: {
        topLeftRadius: { id: "VariableID:1:2", name: "radius/md" },
        fills: [{ id: "VariableID:1:1", name: "color/accent/primary" }],
        componentProperties: { "Show#1:0": { id: "VariableID:9:9" } },
      },
      explicitVariableModes: {
        "VariableCollectionId:1:0": { collection: "Theme", modeId: "1:1", mode: "Dark" },
      },
      componentPropertyReferences: { visible: "Show icon#1:2" },
    });
  });

  test("reads property definitions from sets and standalone components, not variants", async () => {
    const set: Record<string, unknown> = {
      id: "4:1",
      name: "Button",
      type: "COMPONENT_SET",
      visible: true,
      description: "Primary action",
      componentPropertyDefinitions: {
        Type: { type: "VARIANT", defaultValue: "Primary", variantOptions: ["Primary", "Ghost"] },
        "Label#4:2": { type: "TEXT", defaultValue: "Button", boundVariables: {} },
      },
    };
    const variant = {
      id: "4:3",
      name: "Type=Primary",
      type: "COMPONENT",
      visible: true,
      description: "",
      parent: set,
      variantProperties: { Type: "Primary" },
      get componentPropertyDefinitions(): never {
        throw new Error("Can only get component property definitions of a component set");
      },
    };
    set.children = [variant];
    const serialized = await serializeOnPage(set);
    expect(serialized).toMatchObject({
      description: "Primary action",
      componentPropertyDefinitions: {
        Type: { type: "VARIANT", defaultValue: "Primary", variantOptions: ["Primary", "Ghost"] },
        "Label#4:2": { type: "TEXT", defaultValue: "Button" },
      },
      children: [{ id: "4:3", variantProperties: { Type: "Primary" } }],
    });
    expect(serialized?.children?.[0].componentPropertyDefinitions).toBeUndefined();
    expect(serialized?.children?.[0].description).toBeUndefined();
  });

  test("resolves an instance's main component asynchronously", async () => {
    const instance = {
      id: "5:1",
      name: "Button",
      type: "INSTANCE",
      visible: true,
      getMainComponentAsync: async () => ({ id: "4:3" }),
      componentProperties: {
        "Label#4:2": { type: "TEXT", value: "Export", boundVariables: {} },
        Type: { type: "VARIANT", value: "Primary" },
      },
      children: [],
    };
    expect(await serializeOnPage(instance)).toMatchObject({
      mainComponentId: "4:3",
      componentProperties: {
        "Label#4:2": { type: "TEXT", value: "Export" },
        Type: { type: "VARIANT", value: "Primary" },
      },
    });
  });
});

describe("serializeWithDepth", () => {
  test("replaces children beyond the depth limit with a visible child count", async () => {
    installPage([card, sticky]);
    const page = await serializeWithDepth(figma.currentPage, 0);
    expect(page).toMatchObject({ id: "0:1", childCount: 2 });
    expect(page.children).toBeUndefined();

    const oneLevel = await serializeWithDepth(figma.currentPage, 1);
    expect(oneLevel.children).toMatchObject([
      { id: "1:2", childCount: 1 },
      { id: "2:1", characters: "Remember" },
    ]);
    expect(oneLevel.children?.[0].children).toBeUndefined();
  });

  test("expands every level within the limit", async () => {
    installPage([card]);
    const full = await serializeWithDepth(figma.currentPage, 2);
    expect(full.children?.[0].children).toEqual([serializedTitle]);
  });
});
