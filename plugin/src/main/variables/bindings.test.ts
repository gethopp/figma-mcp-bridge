import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { bindVariables, setVariableMode } from "./bindings";

type Alias = { type: "VARIABLE_ALIAS"; id: string };
type FakeVariable = {
  id: string;
  name: string;
  resolvedType: string;
  scopes: string[];
  resolveForConsumer?: () => { value: unknown; resolvedType: string };
};
type FakePaint = { type: string; color?: unknown; boundVariables?: { color?: Alias } };

const CORNERS = ["topLeftRadius", "topRightRadius", "bottomLeftRadius", "bottomRightRadius"];

const variables: FakeVariable[] = [
  { id: "VariableID:1:1", name: "color/primary", resolvedType: "COLOR", scopes: ["ALL_SCOPES"] },
  { id: "VariableID:1:2", name: "space/md", resolvedType: "FLOAT", scopes: ["GAP"] },
  { id: "VariableID:1:3", name: "radius/md", resolvedType: "FLOAT", scopes: ["CORNER_RADIUS"] },
  { id: "VariableID:1:4", name: "font/size/body", resolvedType: "FLOAT", scopes: ["FONT_SIZE"] },
  {
    id: "VariableID:1:5",
    name: "font/family/brand",
    resolvedType: "STRING",
    scopes: ["FONT_FAMILY"],
    resolveForConsumer: () => ({ value: "Roboto", resolvedType: "STRING" }),
  },
  {
    id: "VariableID:1:6",
    name: "font/style/strong",
    resolvedType: "STRING",
    scopes: ["FONT_STYLE"],
    resolveForConsumer: () => ({ value: "Medium", resolvedType: "STRING" }),
  },
];

const theme = {
  id: "VariableCollectionId:1:0",
  name: "Theme",
  modes: [
    { modeId: "1:0", name: "Light" },
    { modeId: "1:1", name: "Dark" },
  ],
};

const aliasOf = (variable: FakeVariable): Alias => ({ type: "VARIABLE_ALIAS", id: variable.id });

const makeNode = (id: string, type = "FRAME", extra: Record<string, unknown> = {}) => {
  const boundVariables: Record<string, Alias | Alias[]> = {};
  const explicitVariableModes: Record<string, string> = {};
  return {
    id,
    name: `Node ${id}`,
    type,
    boundVariables,
    explicitVariableModes,
    fills: [] as FakePaint[],
    strokes: [] as FakePaint[],
    layoutMode: "HORIZONTAL",
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    itemSpacing: 0,
    cornerRadius: 0,
    setBoundVariable(field: string, variable: FakeVariable | null) {
      // Figma reports a cornerRadius binding on each corner.
      const fields = field === "cornerRadius" ? CORNERS : [field];
      for (const name of fields) {
        if (!variable) delete boundVariables[name];
        else if (type === "TEXT" && name.startsWith("font"))
          boundVariables[name] = [aliasOf(variable)];
        else boundVariables[name] = aliasOf(variable);
      }
    },
    setExplicitVariableModeForCollection(collection: { id: string }, modeId: string) {
      explicitVariableModes[collection.id] = modeId;
    },
    clearExplicitVariableModeForCollection(collection: { id: string }) {
      delete explicitVariableModes[collection.id];
    },
    ...extra,
  };
};

let nodes: Map<string, ReturnType<typeof makeNode>>;
let loadedFonts: string[];
let missingFonts: Set<string>;

beforeEach(() => {
  nodes = new Map();
  loadedFonts = [];
  missingFonts = new Set();
  Object.assign(globalThis, {
    figma: {
      editorType: "figma",
      mixed: Symbol("mixed"),
      getNodeByIdAsync: async (id: string) => nodes.get(id) ?? null,
      loadFontAsync: async (font: { family: string; style: string }) => {
        const name = `${font.family} ${font.style}`;
        if (missingFonts.has(name)) throw new Error(`in loadFontAsync: ${name} not found`);
        loadedFonts.push(name);
      },
      variables: {
        getLocalVariablesAsync: async () => variables,
        getLocalVariableCollectionsAsync: async () => [theme],
        getVariableByIdAsync: async (id: string) => variables.find((v) => v.id === id) ?? null,
        getVariableCollectionByIdAsync: async (id: string) => (id === theme.id ? theme : null),
        setBoundVariableForPaint: (
          paint: FakePaint,
          _field: string,
          variable: FakeVariable | null
        ) => ({ ...paint, boundVariables: variable ? { color: aliasOf(variable) } : {} }),
      },
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

const addNode = (...args: Parameters<typeof makeNode>) => {
  const node = makeNode(...args);
  nodes.set(node.id, node);
  return node;
};

describe("bind_variables", () => {
  test("binds by name, expands padding shorthands and reports previous bindings", async () => {
    const node = addNode("1:1");
    node.boundVariables.itemSpacing = aliasOf(variables[2]);

    const result = await bindVariables({
      nodeIds: ["1:1"],
      params: { bindings: { paddingX: "space/md", itemSpacing: "VariableID:1:2" } },
    });

    expect(node.boundVariables.paddingLeft).toEqual(aliasOf(variables[1]));
    expect(node.boundVariables.paddingRight).toEqual(aliasOf(variables[1]));
    expect(node.boundVariables.paddingTop).toBeUndefined();
    expect(result).toMatchObject({
      nodeId: "1:1",
      verified: true,
      bindings: [
        { field: "paddingLeft", previous: null, variable: { name: "space/md" } },
        { field: "paddingRight", previous: null },
        {
          field: "itemSpacing",
          previous: { id: "VariableID:1:3", name: "radius/md" },
          variable: { id: "VariableID:1:2" },
        },
      ],
    });
  });

  test("verifies cornerRadius through the per-corner bindings", async () => {
    const node = addNode("1:1");
    const result = await bindVariables({
      nodeIds: ["1:1"],
      params: { bindings: { cornerRadius: "radius/md" } },
    });
    expect(node.boundVariables.topRightRadius).toEqual(aliasOf(variables[2]));
    expect(result).toMatchObject({ verified: true });
  });

  test("binds a solid fill at paintIndex, creating one when the slot is empty", async () => {
    const node = addNode("1:1");
    await bindVariables({ nodeIds: ["1:1"], params: { bindings: { fills: "color/primary" } } });
    expect(node.fills).toEqual([
      {
        type: "SOLID",
        color: { r: 0, g: 0, b: 0 },
        boundVariables: { color: aliasOf(variables[0]) },
      },
    ]);

    const result = await bindVariables({
      nodeIds: ["1:1"],
      params: { bindings: { fills: null } },
    });
    expect(node.fills[0].boundVariables).toEqual({});
    expect(result).toMatchObject({
      bindings: [
        { field: "fills", paintIndex: 0, previous: { id: "VariableID:1:1" }, variable: null },
      ],
    });
  });

  test("refuses to bind a gradient paint", async () => {
    const node = addNode("1:1");
    node.fills = [{ type: "GRADIENT_LINEAR" }];
    await expect(
      bindVariables({ nodeIds: ["1:1"], params: { bindings: { fills: "color/primary" } } })
    ).rejects.toThrow("fills[0] on 1:1 is a GRADIENT_LINEAR paint; only solid paints can be bound");
  });

  test("rejects a type mismatch before touching any node", async () => {
    const node = addNode("1:1");
    await expect(
      bindVariables({
        nodeIds: ["1:1"],
        params: { bindings: { paddingTop: "space/md", cornerRadius: "color/primary" } },
      })
    ).rejects.toThrow(
      'bind_variables: cannot bind COLOR variable "color/primary" to cornerRadius on 1:1; cornerRadius needs a FLOAT variable'
    );
    expect(node.boundVariables).toEqual({});
  });

  test("refuses gap and padding bindings on a node without auto layout, but allows unbinding", async () => {
    const node = addNode("1:1", "INSTANCE", { layoutMode: "NONE" });
    await expect(
      bindVariables({
        nodeIds: ["1:1"],
        params: { bindings: { cornerRadius: "radius/md", itemSpacing: "space/md" } },
      })
    ).rejects.toThrow(
      "itemSpacing only applies to auto layout, and 1:1 (INSTANCE) has none; add it with set_auto_layout first"
    );
    expect(node.boundVariables).toEqual({});

    node.boundVariables.paddingTop = aliasOf(variables[1]);
    await bindVariables({ nodeIds: ["1:1"], params: { bindings: { paddingTop: null } } });
    expect(node.boundVariables.paddingTop).toBeUndefined();
  });

  test("allows padding on grid auto layout but points itemSpacing at the grid gaps", async () => {
    const node = addNode("1:1", "FRAME", { layoutMode: "GRID" });
    await bindVariables({ nodeIds: ["1:1"], params: { bindings: { padding: "space/md" } } });
    expect(node.boundVariables.paddingTop).toEqual(aliasOf(variables[1]));
    await expect(
      bindVariables({ nodeIds: ["1:1"], params: { bindings: { itemSpacing: "space/md" } } })
    ).rejects.toThrow(
      "itemSpacing does not apply to grid auto layout on 1:1 (FRAME); bind gridRowGap or gridColumnGap instead"
    );
  });

  test("binds counterAxisSpacing only on wrapping auto layout", async () => {
    addNode("1:1", "FRAME", { layoutWrap: "NO_WRAP", counterAxisSpacing: 0 });
    const wrapping = addNode("1:2", "FRAME", { layoutWrap: "WRAP", counterAxisSpacing: 0 });
    await expect(
      bindVariables({ nodeIds: ["1:1"], params: { bindings: { counterAxisSpacing: "space/md" } } })
    ).rejects.toThrow(
      "counterAxisSpacing only applies to wrapping auto layout, and 1:1 (FRAME) does not wrap"
    );
    await bindVariables({
      nodeIds: ["1:2"],
      params: { bindings: { counterAxisSpacing: "space/md" } },
    });
    expect(wrapping.boundVariables.counterAxisSpacing).toEqual(aliasOf(variables[1]));
  });

  test("rejects unknown fields and lists the supported ones", async () => {
    addNode("1:1");
    await expect(
      bindVariables({ nodeIds: ["1:1"], params: { bindings: { gap: "space/md" } } })
    ).rejects.toThrow('bind_variables: unknown field "gap". Supported fields: width, height');
  });

  test("warns when the variable's scopes do not cover the field", async () => {
    addNode("1:1");
    const result = await bindVariables({
      nodeIds: ["1:1"],
      params: { bindings: { cornerRadius: "space/md" } },
    });
    expect(result).toMatchObject({
      warnings: [expect.stringContaining('"space/md" is scoped to GAP')],
    });
  });

  test("loads fonts before binding typography on text nodes", async () => {
    const text = addNode("2:1", "TEXT", {
      characters: "Hi",
      fontName: { family: "Inter", style: "Regular" },
      getRangeAllFontNames: () => [{ family: "Inter", style: "Regular" }],
    });
    await bindVariables({ nodeIds: ["2:1"], params: { bindings: { fontSize: "font/size/body" } } });
    expect(loadedFonts).toEqual(["Inter Regular"]);
    expect(text.boundVariables.fontSize).toEqual([aliasOf(variables[3])]);
  });

  const mixedText = (id: string) =>
    addNode(id, "TEXT", {
      characters: "Hi there",
      fontName: Symbol("mixed"),
      getRangeAllFontNames: () => [
        { family: "Inter", style: "Regular" },
        { family: "Inter", style: "Bold" },
      ],
    });

  test("loads the font a fontFamily binding resolves to for every font in the text", async () => {
    const text = mixedText("2:1");
    await bindVariables({
      nodeIds: ["2:1"],
      params: { bindings: { fontFamily: "font/family/brand" } },
    });
    expect(loadedFonts.sort()).toEqual([
      "Inter Bold",
      "Inter Regular",
      "Roboto Bold",
      "Roboto Regular",
    ]);
    expect(text.boundVariables.fontFamily).toEqual([aliasOf(variables[4])]);
  });

  test("binding family and style together needs only the final font to exist", async () => {
    mixedText("2:1");
    missingFonts = new Set(["Roboto Bold"]);
    const result = await bindVariables({
      nodeIds: ["2:1"],
      params: { bindings: { fontFamily: "font/family/brand", fontStyle: "font/style/strong" } },
    });
    expect(loadedFonts.sort()).toEqual([
      "Inter Bold",
      "Inter Regular",
      "Roboto Medium",
      "Roboto Regular",
    ]);
    expect(result).toMatchObject({ verified: true });
  });

  test("names the node and font when the bound font is not available", async () => {
    const text = mixedText("2:1");
    missingFonts = new Set(["Roboto Medium"]);
    await expect(
      bindVariables({
        nodeIds: ["2:1"],
        params: { bindings: { fontFamily: "font/family/brand", fontStyle: "font/style/strong" } },
      })
    ).rejects.toThrow('2:1 would use font "Roboto Medium", which is not available in this file');
    expect(text.boundVariables).toEqual({});
  });

  test("loads only the current fonts when unbinding a font field", async () => {
    const text = mixedText("2:1");
    text.boundVariables.fontFamily = [aliasOf(variables[4])];
    await bindVariables({ nodeIds: ["2:1"], params: { bindings: { fontFamily: null } } });
    expect(loadedFonts.sort()).toEqual(["Inter Bold", "Inter Regular"]);
    expect(text.boundVariables.fontFamily).toBeUndefined();
  });

  test("reports per-node failures in a batch", async () => {
    addNode("1:1");
    addNode("2:1", "TEXT", { characters: "", fontName: { family: "Inter", style: "Regular" } });
    const result = await bindVariables({
      nodeIds: ["1:1", "2:1"],
      params: { bindings: { fontSize: "font/size/body" } },
    });
    expect(result).toMatchObject({
      updatedCount: 1,
      failedCount: 1,
      results: [
        { nodeId: "1:1", error: "fontSize can only be bound on TEXT nodes: 1:1 (FRAME)" },
        { nodeId: "2:1", verified: true },
      ],
    });
  });

  test("is unavailable in FigJam", async () => {
    Object.assign(globalThis, { figma: { editorType: "figjam" } });
    await expect(
      bindVariables({ nodeIds: ["1:1"], params: { bindings: { fills: "color/primary" } } })
    ).rejects.toThrow("bind_variables is only available in Figma Design");
  });
});

describe("set_variable_mode", () => {
  test("sets a mode by name and reports the previous one", async () => {
    const node = addNode("1:1");
    node.explicitVariableModes[theme.id] = "1:0";
    const result = await setVariableMode({
      nodeIds: ["1:1"],
      params: { collection: "Theme", mode: "Dark" },
    });
    expect(node.explicitVariableModes[theme.id]).toBe("1:1");
    expect(result).toEqual({
      nodeId: "1:1",
      nodeName: "Node 1:1",
      collectionId: theme.id,
      collectionName: "Theme",
      previousMode: { modeId: "1:0", name: "Light" },
      mode: { modeId: "1:1", name: "Dark" },
      verified: true,
    });
  });

  test("clears the explicit mode when mode is null", async () => {
    const node = addNode("1:1");
    node.explicitVariableModes[theme.id] = "1:1";
    const result = await setVariableMode({
      nodeIds: ["1:1"],
      params: { collection: theme.id, mode: null },
    });
    expect(node.explicitVariableModes).toEqual({});
    expect(result).toMatchObject({ mode: null, previousMode: { name: "Dark" } });
  });

  test("names the available modes when the mode is unknown", async () => {
    addNode("1:1");
    await expect(
      setVariableMode({ nodeIds: ["1:1"], params: { collection: "Theme", mode: "Sepia" } })
    ).rejects.toThrow('collection "Theme" has no mode "Sepia". Modes: Light (1:0), Dark (1:1)');
  });
});
