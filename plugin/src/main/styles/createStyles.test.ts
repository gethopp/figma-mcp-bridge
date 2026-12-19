import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { gradientTransformFromAngle } from "../appearance/paints";
import {
  createEffectStyle,
  createPaintStyle,
  createTextStyle,
  deleteStyles,
  updateStyle,
} from "./createStyles";

type FakeStyle = {
  id: string;
  type: string;
  name: string;
  description: string;
  removed: boolean;
  remove(): void;
  [field: string]: unknown;
};

const theme = { id: "VariableCollectionId:1:0", name: "Theme", defaultModeId: "1:0" };
const accent = {
  id: "VariableID:1:1",
  name: "color/accent/primary",
  resolvedType: "COLOR",
  variableCollectionId: theme.id,
  valuesByMode: { "1:0": { r: 0.31, g: 0.27, b: 0.9, a: 1 } },
};
const focus = {
  id: "VariableID:1:2",
  name: "color/focus-ring",
  resolvedType: "COLOR",
  variableCollectionId: theme.id,
  valuesByMode: { "1:0": { type: "VARIABLE_ALIAS", id: accent.id } },
};
const bodySize = {
  id: "VariableID:1:3",
  name: "font/size/body",
  resolvedType: "FLOAT",
  variableCollectionId: theme.id,
  valuesByMode: { "1:0": 14 },
};
/** Fake text styles refuse to bind this one, to exercise rollback. */
const broken = { ...bodySize, id: "VariableID:1:4", name: "font/size/broken" };
const variables = [accent, focus, bodySize, broken];

const availableFonts = [
  { family: "Inter", style: "Regular" },
  { family: "Inter", style: "Semi Bold" },
  { family: "Inter", style: "Bold" },
];

let styles: FakeStyle[];
let nextId: number;

const createStyle = (type: string, fields: Record<string, unknown>): FakeStyle => {
  const style: FakeStyle = {
    id: `S:${nextId++},1:1`,
    type,
    name: "",
    description: "",
    removed: false,
    remove() {
      style.removed = true;
      styles = styles.filter((candidate) => candidate !== style);
    },
    ...fields,
  };
  styles.push(style);
  return style;
};

const createTextStyleFake = () => {
  const boundVariables: Record<string, unknown> = {};
  return createStyle("TEXT", {
    fontName: { family: "Inter", style: "Regular" },
    fontSize: 12,
    textDecoration: "NONE",
    textCase: "ORIGINAL",
    lineHeight: { unit: "AUTO" },
    letterSpacing: { unit: "PERCENT", value: 0 },
    paragraphSpacing: 0,
    boundVariables,
    setBoundVariable(field: string, variable: { id: string } | null) {
      if (variable?.id === broken.id) throw new Error("in setBoundVariable: unsupported");
      boundVariables[field] = variable && { type: "VARIABLE_ALIAS", id: variable.id };
    },
  });
};

const ofType = (type: string) => async () => styles.filter((style) => style.type === type);

beforeEach(() => {
  styles = [];
  nextId = 1;
  Object.assign(globalThis, {
    figma: {
      editorType: "figma",
      createPaintStyle: () => createStyle("PAINT", { paints: [] }),
      createTextStyle: createTextStyleFake,
      createEffectStyle: () => createStyle("EFFECT", { effects: [] }),
      getLocalPaintStylesAsync: ofType("PAINT"),
      getLocalTextStylesAsync: ofType("TEXT"),
      getLocalEffectStylesAsync: ofType("EFFECT"),
      getLocalGridStylesAsync: ofType("GRID"),
      getStyleByIdAsync: async () => null,
      loadFontAsync: async (font: FontName) => {
        if (!availableFonts.some((f) => f.family === font.family && f.style === font.style)) {
          throw new Error(`The font "${font.family} ${font.style}" could not be loaded`);
        }
      },
      listAvailableFontsAsync: async () => availableFonts.map((fontName) => ({ fontName })),
      variables: {
        getLocalVariablesAsync: async () => variables,
        getVariableByIdAsync: async (id: string) => variables.find((v) => v.id === id) ?? null,
        getVariableCollectionByIdAsync: async (id: string) => (id === theme.id ? theme : null),
        createVariableAlias: (variable: { id: string }) => ({
          type: "VARIABLE_ALIAS",
          id: variable.id,
        }),
        setBoundVariableForPaint: (paint: object, _field: string, variable: { id: string }) => ({
          ...paint,
          boundVariables: { color: { type: "VARIABLE_ALIAS", id: variable.id } },
        }),
      },
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

describe("create_paint_style", () => {
  test("creates an angled gradient whose stop is bound to a variable", async () => {
    const result = await createPaintStyle({
      nodeIds: [],
      params: {
        name: "Brand/Gradient",
        gradient: {
          stops: [
            { position: 0, variable: "color/accent/primary" },
            { position: 1, hex: "#EC4899" },
          ],
          angle: 135,
        },
      },
    });
    expect(result).toMatchObject({
      styleId: "S:1,1:1",
      type: "PAINT",
      name: "Brand/Gradient",
      paints: [
        {
          type: "GRADIENT_LINEAR",
          gradientTransform: gradientTransformFromAngle(135),
          gradientStops: [
            {
              position: 0,
              color: { r: 0.31, g: 0.27, b: 0.9, a: 1 },
              boundVariables: { color: { type: "VARIABLE_ALIAS", id: accent.id } },
            },
            { position: 1, color: { r: 236 / 255, g: 72 / 255, b: 153 / 255, a: 1 } },
          ],
        },
      ],
    });
  });

  test("binds a solid to an alias variable using the alias target's color", async () => {
    const result = await createPaintStyle({
      nodeIds: [],
      params: { name: "Focus", solid: { variable: focus.id }, description: "Focus ring" },
    });
    expect(result).toMatchObject({
      description: "Focus ring",
      paints: [
        {
          type: "SOLID",
          color: { r: 0.31, g: 0.27, b: 0.9 },
          boundVariables: { color: { id: focus.id } },
        },
      ],
    });
  });

  test("rejects non-color variables and duplicate names", async () => {
    await expect(
      createPaintStyle({ nodeIds: [], params: { name: "X", solid: { variable: bodySize.id } } })
    ).rejects.toThrow(
      'create_paint_style: solid.variable "font/size/body" is a FLOAT variable; paints need a COLOR variable'
    );

    await createPaintStyle({ nodeIds: [], params: { name: "Brand", solid: { hex: "#fff" } } });
    await expect(
      createPaintStyle({ nodeIds: [], params: { name: "Brand", solid: { hex: "#000" } } })
    ).rejects.toThrow('a local paint style named "Brand" already exists (S:1,1:1)');
  });
});

describe("create_text_style", () => {
  test("creates a text style, reporting a font style fallback and binding variables", async () => {
    const result = await createTextStyle({
      nodeIds: [],
      params: {
        name: "Heading/H2",
        fontFamily: "Inter",
        fontStyle: "Semibold",
        fontSize: 20,
        lineHeightPx: 28,
        textCase: "UPPER",
        bindings: { fontSize: "font/size/body" },
      },
    });
    expect(result).toMatchObject({
      type: "TEXT",
      name: "Heading/H2",
      fontName: { family: "Inter", style: "Semi Bold" },
      fontSize: 20,
      lineHeight: { unit: "PIXELS", value: 28 },
      textCase: "UPPER",
      boundVariables: { fontSize: { id: bodySize.id, name: "font/size/body" } },
      fontFallback: { requested: "Inter Semibold", used: "Inter Semi Bold" },
    });
  });

  test("validates before creating anything", async () => {
    await expect(
      createTextStyle({
        nodeIds: [],
        params: { name: "X", fontFamily: "Inter", fontStyle: "Black", fontSize: 12 },
      })
    ).rejects.toThrow(
      'Font "Inter Black" is not available. Inter styles: Regular, Semi Bold, Bold'
    );
    await expect(
      createTextStyle({
        nodeIds: [],
        params: {
          name: "X",
          fontFamily: "Inter",
          fontStyle: "Bold",
          fontSize: 12,
          bindings: { fontSize: "color/accent/primary" },
        },
      })
    ).rejects.toThrow(
      'create_text_style: cannot bind COLOR variable "color/accent/primary" to fontSize on a text style'
    );
    expect(styles).toEqual([]);
  });

  test("removes the style again when Figma rejects a value", async () => {
    await expect(
      createTextStyle({
        nodeIds: [],
        params: {
          name: "Broken",
          fontFamily: "Inter",
          fontStyle: "Bold",
          fontSize: 12,
          bindings: { fontSize: broken.id },
        },
      })
    ).rejects.toThrow('create_text_style: Figma rejected the style "Broken"');
    expect(styles).toEqual([]);
  });
});

test("create_effect_style converts each effect", async () => {
  const result = await createEffectStyle({
    nodeIds: [],
    params: {
      name: "Elevation/1",
      effects: [
        { type: "DROP_SHADOW", color: "#000000", opacity: 0.1, offset: { x: 0, y: 1 }, radius: 3 },
        { type: "DROP_SHADOW", color: "#000000", opacity: 0.06, offset: { x: 0, y: 1 }, radius: 2 },
      ],
    },
  });
  expect(result).toMatchObject({
    type: "EFFECT",
    effects: [
      { type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 0.1 }, radius: 3 },
      { type: "DROP_SHADOW", color: { r: 0, g: 0, b: 0, a: 0.06 }, radius: 2 },
    ],
  });
});

describe("update_style", () => {
  test("updates a text style found by name and returns the previous values", async () => {
    await createTextStyle({
      nodeIds: [],
      params: { name: "Body", fontFamily: "Inter", fontStyle: "Regular", fontSize: 14 },
    });
    const result = await updateStyle({
      nodeIds: [],
      params: { style: "Body", name: "Body/Regular", fontSize: 15, fontStyle: "Bold" },
    });
    expect(result).toMatchObject({
      name: "Body/Regular",
      fontSize: 15,
      fontName: { family: "Inter", style: "Bold" },
      previous: { name: "Body", fontSize: 14, fontName: { style: "Regular" } },
      verified: true,
    });
  });

  test("rejects fields that do not belong to the style's type", async () => {
    await createEffectStyle({
      nodeIds: [],
      params: { name: "Blur", effects: [{ type: "LAYER_BLUR", radius: 4 }] },
    });
    await expect(
      updateStyle({ nodeIds: [], params: { style: "Blur", fontSize: 12, solid: { hex: "#fff" } } })
    ).rejects.toThrow('update_style: solid, fontSize cannot be set on effect style "Blur"');
  });

  test("names the actual type when the reference is ambiguous or missing", async () => {
    await createPaintStyle({ nodeIds: [], params: { name: "Dup", solid: { hex: "#fff" } } });
    await createEffectStyle({
      nodeIds: [],
      params: { name: "Dup", effects: [{ type: "LAYER_BLUR", radius: 4 }] },
    });
    await expect(updateStyle({ nodeIds: [], params: { style: "Dup" } })).rejects.toThrow(
      'update_style: style name "Dup" is ambiguous; pass one of these ids instead: S:1,1:1, S:2,1:1'
    );
    await expect(updateStyle({ nodeIds: [], params: { style: "Nope" } })).rejects.toThrow(
      'update_style: no local style with id or name "Nope"'
    );
  });
});

describe("delete_styles", () => {
  test("requires confirm: true", async () => {
    await expect(
      deleteStyles({ nodeIds: [], params: { styles: ["Brand"], confirm: false } })
    ).rejects.toThrow("delete_styles requires confirm: true");
  });

  test("deletes styles by id or name, once each", async () => {
    const created = await createPaintStyle({
      nodeIds: [],
      params: { name: "Brand", solid: { hex: "#fff" } },
    });
    const result = await deleteStyles({
      nodeIds: [],
      params: { styles: ["Brand", created.styleId], confirm: true },
    });
    expect(result).toEqual({
      deletedCount: 1,
      deleted: [{ id: created.styleId, name: "Brand", type: "PAINT" }],
    });
    expect(styles).toEqual([]);
  });

  test("is only available in Figma Design", async () => {
    Object.assign(globalThis, { figma: { editorType: "figjam" } });
    await expect(
      deleteStyles({ nodeIds: [], params: { styles: ["Brand"], confirm: true } })
    ).rejects.toThrow("delete_styles is only available in Figma Design");
  });
});
