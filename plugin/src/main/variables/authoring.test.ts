import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  createVariableCollection,
  createVariables,
  deleteVariables,
  updateVariableCollection,
  updateVariables,
} from "./authoring";

type FakeVariable = {
  id: string;
  name: string;
  resolvedType: string;
  variableCollectionId: string;
  valuesByMode: Record<string, unknown>;
  scopes: string[];
  description: string;
  hiddenFromPublishing: boolean;
  codeSyntax: Record<string, string>;
  setValueForMode(modeId: string, value: unknown): void;
  remove(): void;
};

type FakeCollection = {
  id: string;
  name: string;
  defaultModeId: string;
  hiddenFromPublishing: boolean;
  modes: { modeId: string; name: string }[];
  readonly variableIds: string[];
  renameMode(modeId: string, name: string): void;
  addMode(name: string): string;
  removeMode(modeId: string): void;
  remove(): void;
};

let collections: FakeCollection[];
let variables: FakeVariable[];
let nextId: number;
let modeLimit: number;

const createCollection = (name: string): FakeCollection => {
  const id = `VariableCollectionId:${nextId++}:0`;
  const defaultModeId = `${nextId++}:0`;
  const collection: FakeCollection = {
    id,
    name,
    defaultModeId,
    hiddenFromPublishing: false,
    modes: [{ modeId: defaultModeId, name: "Mode 1" }],
    get variableIds() {
      return variables.filter((v) => v.variableCollectionId === id).map((v) => v.id);
    },
    renameMode(modeId, newName) {
      const mode = this.modes.find((m) => m.modeId === modeId);
      if (mode) mode.name = newName;
    },
    addMode(modeName) {
      if (this.modes.length >= modeLimit) {
        throw new Error(`in addMode: Limited to ${modeLimit} modes only`);
      }
      const modeId = `${nextId++}:1`;
      this.modes.push({ modeId, name: modeName });
      return modeId;
    },
    removeMode(modeId) {
      if (this.modes.length <= 1) throw new Error("in removeMode: cannot remove the last mode");
      this.modes = this.modes.filter((m) => m.modeId !== modeId);
    },
    remove() {
      collections = collections.filter((c) => c !== collection);
      variables = variables.filter((v) => v.variableCollectionId !== id);
    },
  };
  collections.push(collection);
  return collection;
};

const createVariable = (name: string, collection: FakeCollection, resolvedType: string) => {
  const variable: FakeVariable = {
    id: `VariableID:${nextId++}:0`,
    name,
    resolvedType,
    variableCollectionId: collection.id,
    valuesByMode: {},
    scopes: ["ALL_SCOPES"],
    description: "",
    hiddenFromPublishing: false,
    codeSyntax: {},
    setValueForMode(modeId, value) {
      this.valuesByMode[modeId] = value;
    },
    remove() {
      variables = variables.filter((v) => v !== variable);
    },
  };
  variables.push(variable);
  return variable;
};

const installFigma = (editorType = "figma") =>
  Object.assign(globalThis, {
    figma: {
      editorType,
      variables: {
        createVariableCollection: createCollection,
        createVariable,
        createVariableAlias: (variable: FakeVariable) => ({
          type: "VARIABLE_ALIAS",
          id: variable.id,
        }),
        getLocalVariablesAsync: async () => [...variables],
        getLocalVariableCollectionsAsync: async () => [...collections],
        getVariableByIdAsync: async (id: string) => variables.find((v) => v.id === id) ?? null,
        getVariableCollectionByIdAsync: async (id: string) =>
          collections.find((c) => c.id === id) ?? null,
      },
    },
  });

beforeEach(() => {
  collections = [];
  variables = [];
  nextId = 1;
  modeLimit = 4;
  installFigma();
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

const themeWithModes = async () => {
  await createVariableCollection({
    nodeIds: [],
    params: { name: "Theme", modes: ["Light", "Dark"] },
  });
  return collections[0];
};

describe("create_variable_collection", () => {
  test("renames the default mode to the first name and adds the rest", async () => {
    const result = await createVariableCollection({
      nodeIds: [],
      params: { name: "Theme", modes: ["Light", "Dark"] },
    });
    expect(result).toMatchObject({
      name: "Theme",
      modes: [{ name: "Light" }, { name: "Dark" }],
    });
    expect(result.defaultModeId).toBe(result.modes[0].modeId);
  });

  test("removes the collection and explains the plan limit when a mode is refused", async () => {
    modeLimit = 1;
    await expect(
      createVariableCollection({ nodeIds: [], params: { name: "Theme", modes: ["Light", "Dark"] } })
    ).rejects.toThrow(
      'create_variable_collection: Figma refused to add mode "Dark" to "Theme": in addMode: Limited to 1 modes only. The number of modes per collection is limited by the file\'s Figma plan.'
    );
    expect(collections).toEqual([]);
  });

  test("rejects a duplicate collection name", async () => {
    await themeWithModes();
    await expect(
      createVariableCollection({ nodeIds: [], params: { name: "Theme", modes: ["Light"] } })
    ).rejects.toThrow('a collection named "Theme" already exists');
  });

  test("is only available in Figma Design", async () => {
    installFigma("figjam");
    await expect(
      createVariableCollection({ nodeIds: [], params: { name: "Theme", modes: ["Light"] } })
    ).rejects.toThrow("create_variable_collection is only available in Figma Design");
  });
});

describe("update_variable_collection", () => {
  test("renames, adds and removes modes by name and reports the previous state", async () => {
    await themeWithModes();
    const result = await updateVariableCollection({
      nodeIds: [],
      params: {
        collection: "Theme",
        name: "Color",
        renameModes: [{ from: "Dark", to: "Night" }],
        addModes: ["Dim"],
        removeModes: ["Light"],
        confirm: true,
      },
    });
    expect(result).toMatchObject({
      previous: { name: "Theme", modes: [{ name: "Light" }, { name: "Dark" }] },
      name: "Color",
      modes: [{ name: "Night" }, { name: "Dim" }],
      removedModes: [{ name: "Light" }],
    });
  });

  test("requires confirm: true to remove modes, but not to rename or add them", async () => {
    const theme = await themeWithModes();
    await expect(
      updateVariableCollection({
        nodeIds: [],
        params: { collection: "Theme", removeModes: ["Dark"] },
      })
    ).rejects.toThrow("update_variable_collection requires confirm: true");
    expect(theme.modes.map((mode) => mode.name)).toEqual(["Light", "Dark"]);
    const result = await updateVariableCollection({
      nodeIds: [],
      params: {
        collection: "Theme",
        renameModes: [{ from: "Dark", to: "Night" }],
        addModes: ["Dim"],
      },
    });
    expect(result.modes.map((mode) => mode.name)).toEqual(["Light", "Night", "Dim"]);
  });

  test("refuses to remove the last mode", async () => {
    await themeWithModes();
    await expect(
      updateVariableCollection({
        nodeIds: [],
        params: { collection: "Theme", removeModes: ["Light", "Dark"], confirm: true },
      })
    ).rejects.toThrow("a collection must keep at least one mode");
  });

  test("removes a mode passed by both name and id once", async () => {
    const theme = await themeWithModes();
    const dark = theme.modes[1];
    const result = await updateVariableCollection({
      nodeIds: [],
      params: { collection: "Theme", removeModes: ["Dark", dark.modeId], confirm: true },
    });
    expect(result.removedModes).toEqual([dark]);
    expect(result.modes.map((mode) => mode.name)).toEqual(["Light"]);
  });

  test("rejects renaming a mode that is also removed", async () => {
    await themeWithModes();
    await expect(
      updateVariableCollection({
        nodeIds: [],
        params: {
          collection: "Theme",
          renameModes: [{ from: "Dark", to: "Night" }],
          removeModes: ["Dark"],
          confirm: true,
        },
      })
    ).rejects.toThrow('mode "Dark" is in both renameModes and removeModes');
  });

  test("replaces a mode at the plan's mode limit", async () => {
    await themeWithModes();
    modeLimit = 2;
    const result = await updateVariableCollection({
      nodeIds: [],
      params: { collection: "Theme", addModes: ["Dim"], removeModes: ["Dark"], confirm: true },
    });
    expect(result.modes.map((mode) => mode.name)).toEqual(["Light", "Dim"]);
  });

  test("replaces every mode at the limit without dropping to zero modes", async () => {
    await themeWithModes();
    modeLimit = 2;
    const result = await updateVariableCollection({
      nodeIds: [],
      params: {
        collection: "Theme",
        addModes: ["Day", "Night"],
        removeModes: ["Light", "Dark"],
        confirm: true,
      },
    });
    expect(result.modes.map((mode) => mode.name)).toEqual(["Day", "Night"]);
    expect(result.removedModes.map((mode) => mode.name)).toEqual(["Light", "Dark"]);
  });

  test("names the removed modes when an addition fails after them", async () => {
    await themeWithModes();
    modeLimit = 2;
    await expect(
      updateVariableCollection({
        nodeIds: [],
        params: {
          collection: "Theme",
          addModes: ["Dim", "Sepia"],
          removeModes: ["Dark"],
          confirm: true,
        },
      })
    ).rejects.toThrow(
      'The collection was partly updated; removed modes and their values: "Dark". Re-read it with get_variable_defs before retrying.'
    );
  });
});

describe("create_variables", () => {
  test("creates typed variables with per-mode values, scopes and aliases in one batch", async () => {
    const theme = await themeWithModes();
    const [light, dark] = theme.modes;
    const result = await createVariables({
      nodeIds: [],
      params: {
        collection: "Theme",
        items: [
          {
            name: "color/focus-ring",
            type: "COLOR",
            value: { alias: "color/accent/primary" },
          },
          {
            name: "color/accent/primary",
            type: "COLOR",
            valuesByMode: { Light: "#4F46E5", [dark.modeId]: { hex: "#818CF8", opacity: 0.5 } },
            scopes: ["ALL_FILLS"],
          },
        ],
      },
    });
    const accent = variables.find((v) => v.name === "color/accent/primary");
    expect(result.createdCount).toBe(2);
    expect(accent?.valuesByMode[light.modeId]).toEqual({
      r: 0x4f / 255,
      g: 0x46 / 255,
      b: 0xe5 / 255,
      a: 1,
    });
    expect(accent?.valuesByMode[dark.modeId]).toMatchObject({ a: 0.5 });
    expect(result.variables[0]).toMatchObject({
      name: "color/focus-ring",
      valuesByMode: {
        [light.modeId]: {
          type: "VARIABLE_ALIAS",
          id: accent?.id,
          aliasName: "color/accent/primary",
        },
        [dark.modeId]: { type: "VARIABLE_ALIAS", id: accent?.id },
      },
    });
    expect(result.variables[1]).toMatchObject({ scopes: ["ALL_FILLS"] });
  });

  test("validates every item before writing anything", async () => {
    await themeWithModes();
    await expect(
      createVariables({
        nodeIds: [],
        params: {
          collection: "Theme",
          items: [
            { name: "space/md", type: "FLOAT", value: 16 },
            { name: "radius/md", type: "FLOAT", value: "8" },
          ],
        },
      })
    ).rejects.toThrow(
      'create_variables: items[1].value must be a number or { alias } for a FLOAT variable, got "8"'
    );
    expect(variables).toEqual([]);
  });

  test("rejects aliases to a variable of another type", async () => {
    await themeWithModes();
    await expect(
      createVariables({
        nodeIds: [],
        params: {
          collection: "Theme",
          items: [
            { name: "radius/md", type: "FLOAT", value: 8 },
            { name: "color/bad", type: "COLOR", value: { alias: "radius/md" } },
          ],
        },
      })
    ).rejects.toThrow('items[1] cannot alias FLOAT variable "radius/md" from a COLOR variable');
  });

  test("reports unknown modes and duplicate names", async () => {
    await themeWithModes();
    await expect(
      createVariables({
        nodeIds: [],
        params: {
          collection: "Theme",
          items: [{ name: "a", type: "FLOAT", valuesByMode: { Sepia: 1 } }],
        },
      })
    ).rejects.toThrow('collection "Theme" has no mode "Sepia"');
    await expect(
      createVariables({
        nodeIds: [],
        params: {
          collection: "Theme",
          items: [
            { name: "a", type: "FLOAT", value: 1 },
            { name: "a", type: "FLOAT", value: 2 },
          ],
        },
      })
    ).rejects.toThrow('variable "a" already exists in "Theme"');
  });
});

describe("update_variables", () => {
  test("edits values, names and scopes and returns the previous definition", async () => {
    const theme = await themeWithModes();
    const radius = createVariable("radius/md", theme, "FLOAT");
    radius.setValueForMode(theme.modes[0].modeId, 8);
    const result = await updateVariables({
      nodeIds: [],
      params: {
        items: [
          {
            variable: "radius/md",
            valuesByMode: { Light: 12 },
            name: "radius/medium",
            scopes: ["CORNER_RADIUS"],
          },
        ],
      },
    });
    expect(result.results[0]).toMatchObject({
      previous: { name: "radius/md", valuesByMode: { [theme.modes[0].modeId]: 8 } },
      name: "radius/medium",
      valuesByMode: { [theme.modes[0].modeId]: 12 },
      scopes: ["CORNER_RADIUS"],
    });
  });

  test("reports alias names as they are after renames in the same call", async () => {
    const theme = await themeWithModes();
    const [light] = theme.modes;
    const base = createVariable("color/base", theme, "COLOR");
    const link = createVariable("color/link", theme, "COLOR");
    link.setValueForMode(light.modeId, { type: "VARIABLE_ALIAS", id: base.id });
    const result = await updateVariables({
      nodeIds: [],
      params: {
        items: [
          { variable: "color/link", valuesByMode: { Light: { alias: "color/base" } } },
          { variable: "color/base", name: "color/primary" },
        ],
      },
    });
    expect(result.results[0]).toMatchObject({
      previous: { valuesByMode: { [light.modeId]: { aliasName: "color/base" } } },
      valuesByMode: { [light.modeId]: { id: base.id, aliasName: "color/primary" } },
    });
    expect(result.results[1]).toMatchObject({
      previous: { name: "color/base" },
      name: "color/primary",
    });
  });

  test("names the candidates when a variable name is ambiguous", async () => {
    const theme = await themeWithModes();
    const other = createCollection("Other");
    const first = createVariable("radius/md", theme, "FLOAT");
    const second = createVariable("radius/md", other, "FLOAT");
    await expect(
      updateVariables({ nodeIds: [], params: { items: [{ variable: "radius/md", value: 1 }] } })
    ).rejects.toThrow(
      `update_variables: variable name "radius/md" is ambiguous; pass one of these ids instead: ${first.id}, ${second.id}`
    );
  });
});

describe("delete_variables", () => {
  test("requires confirm: true", async () => {
    await expect(
      deleteVariables({ nodeIds: [], params: { variables: ["radius/md"], confirm: false } })
    ).rejects.toThrow("delete_variables requires confirm: true");
  });

  test("deletes named variables or a whole collection", async () => {
    const theme = await themeWithModes();
    createVariable("a", theme, "FLOAT");
    createVariable("b", theme, "FLOAT");
    expect(
      await deleteVariables({ nodeIds: [], params: { variables: ["a"], confirm: true } })
    ).toMatchObject({ deletedCount: 1, deleted: [{ name: "a" }] });
    expect(
      await deleteVariables({ nodeIds: [], params: { collection: "Theme", confirm: true } })
    ).toMatchObject({ deletedCollection: { name: "Theme" }, deletedVariableCount: 1 });
    expect(collections).toEqual([]);
    expect(variables).toEqual([]);
  });
});
