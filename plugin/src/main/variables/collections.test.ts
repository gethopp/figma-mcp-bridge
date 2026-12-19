import { afterEach, describe, expect, test } from "bun:test";
import { getVariableDefs, readVariableCollections } from "./collections";
import type { VariableReader, VariableSource } from "./collections";

const metadata = {
  scopes: ["ALL_SCOPES"],
  description: "",
  hiddenFromPublishing: false,
  codeSyntax: {},
} satisfies Partial<VariableSource>;

const variablesById: Record<string, VariableSource> = {
  "VariableID:1:1": {
    ...metadata,
    id: "VariableID:1:1",
    name: "color/bg",
    resolvedType: "COLOR",
    valuesByMode: { "1:0": { r: 1, g: 1, b: 1 }, "1:1": { r: 0, g: 0, b: 0, a: 0.9 } },
  },
  "VariableID:1:2": {
    ...metadata,
    id: "VariableID:1:2",
    name: "color/surface",
    resolvedType: "COLOR",
    valuesByMode: { "1:0": { type: "VARIABLE_ALIAS", id: "VariableID:1:1" } },
  },
  "VariableID:2:1": {
    id: "VariableID:2:1",
    name: "radius/md",
    resolvedType: "FLOAT",
    valuesByMode: { "2:0": 8 },
    scopes: ["CORNER_RADIUS"],
    description: "Default radius",
    hiddenFromPublishing: true,
    codeSyntax: { WEB: "--radius-md" },
  },
};

const reader: VariableReader = {
  getLocalVariableCollectionsAsync: async () => [
    {
      id: "VariableCollectionId:1:0",
      name: "Theme",
      defaultModeId: "1:0",
      hiddenFromPublishing: false,
      modes: [
        { modeId: "1:0", name: "Light" },
        { modeId: "1:1", name: "Dark" },
      ],
      variableIds: ["VariableID:1:1", "VariableID:missing", "VariableID:1:2"],
    },
    {
      id: "VariableCollectionId:2:0",
      name: "Primitives",
      defaultModeId: "2:0",
      hiddenFromPublishing: true,
      modes: [{ modeId: "2:0", name: "Value" }],
      variableIds: ["VariableID:2:1"],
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

const expectedCollections: Awaited<ReturnType<typeof readVariableCollections>> = [
  {
    id: "VariableCollectionId:1:0",
    name: "Theme",
    defaultModeId: "1:0",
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
        valuesByMode: {
          "1:0": { type: "VARIABLE_ALIAS", id: "VariableID:1:1", aliasName: "color/bg" },
        },
      },
    ],
  },
  {
    id: "VariableCollectionId:2:0",
    name: "Primitives",
    defaultModeId: "2:0",
    modes: [{ modeId: "2:0", name: "Value" }],
    hiddenFromPublishing: true,
    variables: [
      {
        id: "VariableID:2:1",
        name: "radius/md",
        resolvedType: "FLOAT",
        valuesByMode: { "2:0": 8 },
        scopes: ["CORNER_RADIUS"],
        description: "Default radius",
        hiddenFromPublishing: true,
        codeSyntax: { WEB: "--radius-md" },
      },
    ],
  },
];

test("readVariableCollections maps modes, values and metadata, and skips missing variables", async () => {
  expect(await readVariableCollections(reader)).toEqual(expectedCollections);
});

describe("getVariableDefs", () => {
  test("returns local collections in Figma Design", async () => {
    installFigma("figma", reader);
    expect(await getVariableDefs()).toEqual({ collections: expectedCollections });
  });

  test("surfaces variable API errors in Figma Design", async () => {
    installFigma("figma", failingReader);
    await expect(getVariableDefs()).rejects.toThrow("variables unsupported");
  });

  test("uses the same mapping in FigJam when variables are available", async () => {
    installFigma("figjam", reader);
    expect(await getVariableDefs()).toEqual({ collections: expectedCollections });
  });

  test("falls back to an empty list in FigJam when variables are unavailable", async () => {
    installFigma("figjam", failingReader);
    expect(await getVariableDefs()).toEqual({
      collections: [],
      note: "Variables are not available in FigJam",
    });
  });
});
