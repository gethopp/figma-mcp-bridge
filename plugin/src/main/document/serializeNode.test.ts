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
  test("serializes the visible subtree, text styles and hex paints", () => {
    installPage([card]);
    expect(serializeNode(figma.currentPage)).toEqual({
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

  test("reads FigJam sticky text from its sublayer", () => {
    installPage([sticky]);
    expect(serializeNode(figma.currentPage).children).toEqual([
      {
        id: "2:1",
        name: "Note",
        type: "STICKY",
        styles: { visible: true },
        characters: "Remember",
      },
    ]);
  });
});

describe("serializeWithDepth", () => {
  test("replaces children beyond the depth limit with a visible child count", async () => {
    installPage([card, sticky]);
    expect(await serializeWithDepth(figma.currentPage, 0)).toMatchObject({
      id: "0:1",
      children: undefined,
      childCount: 2,
    });

    const oneLevel = await serializeWithDepth(figma.currentPage, 1);
    expect(oneLevel.children).toMatchObject([
      { id: "1:2", children: undefined, childCount: 1 },
      { id: "2:1", characters: "Remember" },
    ]);
  });

  test("expands every level within the limit", async () => {
    installPage([card]);
    const full = await serializeWithDepth(figma.currentPage, 2);
    expect(full.children?.[0].children).toEqual([serializedTitle]);
  });
});
