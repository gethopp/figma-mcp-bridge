import { afterEach, describe, expect, test } from "bun:test";
import { getVariableDefs, readVariableCollections } from "./collections";
import type { VariableReader, VariableSource } from "./collections";

const variablesById: Record<string, VariableSource> = {
  "VariableID:1:1": {
    id: "VariableID:1:1",
    name: "color/bg",
    resolvedType: "COLOR",
    valuesByMode: { "1:0": { r: 1, g: 1, b: 1 }, "1:1": { r: 0, g: 0, b: 0, a: 0.9 } },
  },
  "VariableID:1:2": {
    id: "VariableID:1:2",
    name: "color/surface",
    resolvedType: "COLOR",
    valuesByMode: { "1:0": { type: "VARIABLE_ALIAS", id: "VariableID:1:1" } },
  },
};

const reader: VariableReader = {
  getLocalVariableCollectionsAsync: async () => [
    {
      id: "VariableCollectionId:1:0",
      name: "Theme",
      modes: [
        { modeId: "1:0", name: "Light" },
        { modeId: "1:1", name: "Dark" },
      ],
      variableIds: ["VariableID:1:1", "VariableID:missing", "VariableID:1:2"],
    },
  ],
  getVariableByIdAsync: async (id) => variablesById[id] ?? null,
};

const failingReader: VariableReader = {
  getLocalVariableCollectionsAsync: async () => {
    throw new Error("variables unsupported");
  },
  getVariableByIdAsync: async () => null,
};

const installFigma = (editorType: string, variables: VariableReader) =>
  Object.assign(globalThis, { figma: { editorType, variables } });

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

const expectedTheme: Awaited<ReturnType<typeof readVariableCollections>>[number] = {
  id: "VariableCollectionId:1:0",
  name: "Theme",
  modes: [
    { modeId: "1:0", name: "Light" },
    { modeId: "1:1", name: "Dark" },
  ],
  variables: [
    {
      id: "VariableID:1:1",
      name: "color/bg",
      resolvedType: "COLOR",
      valuesByMode: {
        "1:0": { type: "COLOR", r: 1, g: 1, b: 1, a: 1 },
        "1:1": { type: "COLOR", r: 0, g: 0, b: 0, a: 0.9 },
      },
    },
    {
      id: "VariableID:1:2",
      name: "color/surface",
      resolvedType: "COLOR",
      valuesByMode: { "1:0": { type: "VARIABLE_ALIAS", id: "VariableID:1:1" } },
    },
  ],
};

test("readVariableCollections maps modes and values and skips missing variables", async () => {
  expect(await readVariableCollections(reader)).toEqual([expectedTheme]);
});

describe("getVariableDefs", () => {
  test("returns local collections in Figma Design", async () => {
    installFigma("figma", reader);
    expect(await getVariableDefs()).toEqual({ collections: [expectedTheme] });
  });

  test("surfaces variable API errors in Figma Design", async () => {
    installFigma("figma", failingReader);
    await expect(getVariableDefs()).rejects.toThrow("variables unsupported");
  });

  test("uses the same mapping in FigJam when variables are available", async () => {
    installFigma("figjam", reader);
    expect(await getVariableDefs()).toEqual({ collections: [expectedTheme] });
  });

  test("falls back to an empty list in FigJam when variables are unavailable", async () => {
    installFigma("figjam", failingReader);
    expect(await getVariableDefs()).toEqual({
      collections: [],
      note: "Variables are not available in FigJam",
    });
  });
});
