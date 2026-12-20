import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createInstance, setInstanceProperties } from "./instances";

type Property = { type: string; value: string | boolean };
type FakeNode = {
  id: string;
  type: string;
  name: string;
  parent?: FakeNode | null;
  [k: string]: unknown;
};

let nodes: Map<string, FakeNode>;
let removed: string[];
let nextId: number;

const add = <T extends FakeNode>(node: T): T => {
  nodes.set(node.id, node);
  return node;
};

const page = { id: "0:1", type: "PAGE", name: "Page", children: [] as FakeNode[] };

/** An instance whose VARIANT property switches its main component, as in Figma. */
const makeInstance = (main: ReturnType<typeof variantOf>) => {
  let current = main;
  const properties: Record<string, Property> = {
    "Label#1:0": { type: "TEXT", value: "Button" },
    "Show icon#2:0": { type: "BOOLEAN", value: true },
    "Icon#3:0": { type: "INSTANCE_SWAP", value: "30:0" },
  };
  const instance = add({
    id: `I:${nextId++}`,
    type: "INSTANCE",
    name: main.name,
    parent: page,
    x: 0,
    y: 0,
    width: 100,
    height: 40,
    get componentProperties() {
      const variants = Object.fromEntries(
        Object.entries(current.variantProperties).map(([axis, value]) => [
          axis,
          { type: "VARIANT", value },
        ])
      );
      return { ...variants, ...properties };
    },
    getMainComponentAsync: async () => current,
    setProperties(values: Record<string, string | boolean>) {
      for (const [key, value] of Object.entries(values)) {
        if (key in current.variantProperties) {
          const next = { ...current.variantProperties, [key]: value };
          current =
            buttonVariants.find((variant) =>
              Object.entries(next).every(([axis, v]) => variant.variantProperties[axis] === v)
            ) ?? current;
        } else if (key !== "Label#1:0" || value !== "ignored") {
          properties[key] = { ...properties[key], value };
        }
      }
    },
    remove() {
      removed.push(instance.id);
      nodes.delete(instance.id);
    },
  });
  return instance;
};

const variantOf = (id: string, type: string, state: string) => {
  const variantProperties: Record<string, string> = { Type: type, State: state };
  const variant = add({
    id,
    type: "COMPONENT",
    name: `Type=${type}, State=${state}`,
    parent: buttonSet,
    variantProperties,
    createInstance: () => makeInstance(variant),
  });
  return variant;
};

let buttonSet: FakeNode & { children: FakeNode[] };
let buttonVariants: ReturnType<typeof variantOf>[];

beforeEach(() => {
  nodes = new Map();
  removed = [];
  nextId = 1;
  buttonSet = add({
    id: "10:0",
    type: "COMPONENT_SET",
    name: "Button",
    parent: page,
    children: [],
    componentPropertyDefinitions: {
      Type: { type: "VARIANT", defaultValue: "Primary", variantOptions: ["Primary", "Ghost"] },
      State: { type: "VARIANT", defaultValue: "Default", variantOptions: ["Default", "Hover"] },
      "Label#1:0": { type: "TEXT", defaultValue: "Button" },
    },
    get defaultVariant() {
      return buttonVariants[0];
    },
  });
  buttonVariants = [
    variantOf("10:1", "Primary", "Default"),
    variantOf("10:2", "Primary", "Hover"),
    variantOf("10:3", "Ghost", "Default"),
  ];
  buttonSet.children = buttonVariants;
  add({ id: "30:0", type: "COMPONENT", name: "Icon/Star", parent: page });
  add({ id: "31:0", type: "COMPONENT", name: "Icon/Heart", parent: page });
  add({ id: "40:0", type: "FRAME", name: "Sidebar", parent: page, appendChild() {} });
  Object.assign(globalThis, {
    figma: {
      editorType: "figma",
      getNodeByIdAsync: async (id: string) => nodes.get(id) ?? null,
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

describe("create_instance", () => {
  test("uses the set's default variant and applies properties by display name", async () => {
    const result = await createInstance({
      nodeIds: ["10:0"],
      params: { properties: { Label: "Save", "Show icon": false }, x: 40, name: "Save button" },
    });
    expect(result).toMatchObject({
      nodeName: "Save button",
      mainComponentId: "10:1",
      x: 40,
      componentProperties: {
        Type: { type: "VARIANT", value: "Primary" },
        "Label#1:0": { type: "TEXT", value: "Save" },
        "Show icon#2:0": { type: "BOOLEAN", value: false },
      },
    });
  });

  test("picks the variant matching the requested axes", async () => {
    const result = await createInstance({
      nodeIds: ["10:0"],
      params: { variant: { Type: "Ghost" } },
    });
    expect(result).toMatchObject({ mainComponentId: "10:3" });
  });

  test("reports the variant a variant property switched the instance to", async () => {
    const result = await createInstance({
      nodeIds: ["10:0"],
      params: { properties: { State: "Hover" } },
    });
    expect(result).toMatchObject({
      mainComponentId: "10:2",
      mainComponentName: "Type=Primary, State=Hover",
    });
  });

  test("rejects two aliases of one property with different values", async () => {
    await expect(
      createInstance({
        nodeIds: ["10:0"],
        params: { properties: { Label: "Save", "Label#1:0": "Cancel" } },
      })
    ).rejects.toThrow(
      'create_instance: property "Label#1:0" on I:1 is set twice with different values ("Save" and "Cancel"); pass it once'
    );
    expect(removed).toEqual(["I:1"]);
    const result = await createInstance({
      nodeIds: ["10:0"],
      params: { properties: { Label: "Save", "Label#1:0": "Save" } },
    });
    expect(result).toMatchObject({ componentProperties: { "Label#1:0": { value: "Save" } } });
  });

  test("lists the variants when the requested one does not exist", async () => {
    await expect(
      createInstance({ nodeIds: ["10:0"], params: { variant: { Type: "Danger" } } })
    ).rejects.toThrow(
      'create_instance: "Button" has no variant Type=Danger. Variants: Type: Primary | Ghost; State: Default | Hover'
    );
    await expect(
      createInstance({ nodeIds: ["10:0"], params: { variant: { Type: "Ghost", State: "Hover" } } })
    ).rejects.toThrow('no variant of "Button" matches {"Type":"Ghost","State":"Hover"}');
  });

  test("removes the instance when a property cannot be set", async () => {
    await expect(
      createInstance({ nodeIds: ["10:0"], params: { properties: { Size: "Large" } } })
    ).rejects.toThrow(
      'create_instance: instance I:1 has no property "Size". Properties: Type, State, Label#1:0, Show icon#2:0, Icon#3:0'
    );
    expect(removed).toEqual(["I:1"]);
  });

  test("rejects nodes that are not components", async () => {
    await expect(createInstance({ nodeIds: ["40:0"], params: {} })).rejects.toThrow(
      "create_instance: 40:0 is a FRAME; pass a COMPONENT or COMPONENT_SET id"
    );
  });
});

describe("set_instance_properties", () => {
  test("switches variants and swaps instances, returning previous values", async () => {
    const instance = makeInstance(buttonVariants[0]);
    const result = await setInstanceProperties({
      nodeIds: [instance.id],
      params: { properties: { State: "Hover", Icon: "31:0" } },
    });
    expect(result).toMatchObject({
      previousProperties: {
        State: { value: "Default" },
        "Icon#3:0": { value: "30:0" },
      },
      componentProperties: {
        State: { value: "Hover" },
        "Icon#3:0": { value: "31:0" },
      },
      verified: true,
    });
  });

  test("checks values against the property type before writing", async () => {
    const instance = makeInstance(buttonVariants[0]);
    await expect(
      setInstanceProperties({ nodeIds: [instance.id], params: { properties: { Type: "Danger" } } })
    ).rejects.toThrow(`property "Type" on ${instance.id} must be one of Primary, Ghost`);
    await expect(
      setInstanceProperties({
        nodeIds: [instance.id],
        params: { properties: { "Show icon": "no" } },
      })
    ).rejects.toThrow(`property "Show icon#2:0" on ${instance.id} needs a boolean`);
  });

  test("reports unconfirmed values and non-instances per node", async () => {
    const instance = makeInstance(buttonVariants[0]);
    const result = await setInstanceProperties({
      nodeIds: [instance.id, "40:0"],
      params: { properties: { Label: "ignored" } },
    });
    expect(result).toMatchObject({
      updatedCount: 0,
      failedCount: 2,
      results: [
        { error: `set_instance_properties: Figma did not confirm Label#1:0 on ${instance.id}` },
        { error: "set_instance_properties: 40:0 is a FRAME, not an INSTANCE" },
      ],
    });
  });
});
