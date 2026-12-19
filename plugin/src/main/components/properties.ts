import { requireFigmaDesign } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import { readStringList, requireConfirm, requireString } from "../params";
import type { OperationInput } from "../registry";
import { serializePropertyDefinitions } from "./serialize";

type AuthoredPropertyType = Extract<
  ComponentPropertyType,
  "TEXT" | "BOOLEAN" | "INSTANCE_SWAP" | "VARIANT"
>;
type BindablePropertyType = Exclude<AuthoredPropertyType, "VARIANT">;
type ReferenceField = keyof NonNullable<SceneNode["componentPropertyReferences"]>;
type PropertyOwner = ComponentNode | ComponentSetNode;

const AUTHORED_TYPES: readonly AuthoredPropertyType[] = [
  "TEXT",
  "BOOLEAN",
  "INSTANCE_SWAP",
  "VARIANT",
];

/** The layer field each property type drives through `componentPropertyReferences`. */
const REFERENCE_FIELDS: Record<BindablePropertyType, ReferenceField> = {
  TEXT: "characters",
  BOOLEAN: "visible",
  INSTANCE_SWAP: "mainComponent",
};

const isAuthoredType = (value: unknown): value is AuthoredPropertyType =>
  AUTHORED_TYPES.some((type) => type === value);

/** Non-variant property keys carry a unique `#id` suffix, e.g. `Label#12:3`. */
const displayName = (key: string) => key.replace(/#\d+:\d+$/, "");

/** Finds a property key by full key or display name. */
export const resolvePropertyKey = (
  keys: readonly string[],
  ref: string,
  toolName: string,
  owner: string
) => {
  if (keys.includes(ref)) return ref;
  const matches = keys.filter((key) => displayName(key) === ref);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new Error(
      `${toolName}: property name "${ref}" is ambiguous on ${owner}; pass one of these keys instead: ${matches.join(", ")}`
    );
  }
  throw new Error(
    `${toolName}: ${owner} has no property "${ref}". Properties: ${keys.join(", ") || "none"}`
  );
};

const getPropertyOwner = async (nodeIds: string[], toolName: string): Promise<PropertyOwner> => {
  const componentId = nodeIds[0];
  if (!componentId) {
    throw new Error(`componentId is required for ${toolName}`);
  }
  const node = await getSceneNodeById(componentId);
  if (node.type === "COMPONENT_SET") return node;
  if (node.type === "COMPONENT") {
    if (node.parent?.type === "COMPONENT_SET") {
      throw new Error(
        `${toolName}: ${node.id} is a variant of "${node.parent.name}"; component properties live on the component set, so pass ${node.parent.id}`
      );
    }
    return node;
  }
  const hint =
    node.type === "INSTANCE" ? " Use set_instance_properties to change an instance." : "";
  throw new Error(
    `${toolName}: ${componentId} is a ${node.type}; pass a COMPONENT or COMPONENT_SET id.${hint}`
  );
};

const describeOwner = (owner: PropertyOwner) => `"${owner.name}" (${owner.id})`;

const requireComponentNode = async (value: unknown, field: string, toolName: string) => {
  if (typeof value !== "string") {
    throw new Error(`${toolName}: ${field} must be a component id`);
  }
  const node = await figma.getNodeByIdAsync(value);
  if (node?.type !== "COMPONENT" && node?.type !== "COMPONENT_SET") {
    throw new Error(
      `${toolName}: ${field} ${value} is ${node ? `a ${node.type}` : "not found"}; INSTANCE_SWAP needs a COMPONENT or COMPONENT_SET id`
    );
  }
  return node;
};

const readDefaultValue = async (
  type: AuthoredPropertyType,
  value: unknown,
  toolName: string
): Promise<string | boolean> => {
  switch (type) {
    case "BOOLEAN":
      if (typeof value !== "boolean") {
        throw new Error(`${toolName}: defaultValue must be a boolean for a BOOLEAN property`);
      }
      return value;
    case "TEXT":
    case "VARIANT":
      if (typeof value !== "string") {
        throw new Error(`${toolName}: defaultValue must be a string for a ${type} property`);
      }
      return value;
    case "INSTANCE_SWAP": {
      const component = await requireComponentNode(value, "defaultValue", toolName);
      if (component.type !== "COMPONENT") {
        throw new Error(
          `${toolName}: defaultValue must be a COMPONENT id; ${component.id} is a component set, so pick one of its variants`
        );
      }
      return component.id;
    }
  }
};

const readPreferredValues = async (
  value: unknown,
  toolName: string
): Promise<InstanceSwapPreferredValue[]> =>
  Promise.all(
    readStringList(value, "preferredValues", toolName).map(async (id) => {
      const node = await requireComponentNode(id, "preferredValues entry", toolName);
      return { type: node.type, key: node.key };
    })
  );

const isInside = (node: BaseNode, owner: PropertyOwner) => {
  for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor.id === owner.id) return true;
  }
  return false;
};

const resolveBindTargets = async (
  value: unknown,
  type: AuthoredPropertyType,
  owner: PropertyOwner,
  toolName: string
) => {
  const ids = readStringList(value, "bindTo", toolName);
  if (ids.length === 0) return [];
  if (type === "VARIANT") {
    throw new Error(`${toolName}: bindTo is not supported for VARIANT properties`);
  }
  const field = REFERENCE_FIELDS[type];
  return Promise.all(
    ids.map(async (id) => {
      const node = await getSceneNodeById(id);
      if (!isInside(node, owner)) {
        throw new Error(`${toolName}: bindTo ${id} is not a layer inside ${describeOwner(owner)}`);
      }
      if (type === "TEXT" && node.type !== "TEXT") {
        throw new Error(
          `${toolName}: a TEXT property drives text content, but bindTo ${id} is a ${node.type}`
        );
      }
      if (type === "INSTANCE_SWAP" && node.type !== "INSTANCE") {
        throw new Error(
          `${toolName}: an INSTANCE_SWAP property swaps an instance, but bindTo ${id} is a ${node.type}. Make the icon a component with create_component_from_node while it is outside any component, place it with create_instance, and bind that instance.`
        );
      }
      return { node, field };
    })
  );
};

const bindLayer = (node: SceneNode, field: ReferenceField, key: string) => {
  const references = { ...node.componentPropertyReferences };
  references[field] = key;
  node.componentPropertyReferences = references;
  if (node.componentPropertyReferences?.[field] !== key) {
    throw new Error(`Figma did not confirm the ${field} reference on ${node.id}`);
  }
  return { nodeId: node.id, nodeName: node.name, field };
};

const definitionOf = (owner: PropertyOwner, key: string) =>
  serializePropertyDefinitions(owner.componentPropertyDefinitions)?.[key];

export const addComponentProperty = async ({ nodeIds, params }: OperationInput) => {
  const toolName = "add_component_property";
  requireFigmaDesign(toolName);
  const owner = await getPropertyOwner(nodeIds, toolName);
  const name = requireString(params.name, "name", toolName);
  const type = params.type;
  if (!isAuthoredType(type)) {
    throw new Error(`${toolName}: type must be one of ${AUTHORED_TYPES.join(", ")}`);
  }
  if (type === "VARIANT" && owner.type !== "COMPONENT_SET") {
    throw new Error(
      `${toolName}: VARIANT properties need a component set. Use create_variant_matrix or combine_as_variants to turn ${describeOwner(owner)} into one.`
    );
  }
  const defaultValue = await readDefaultValue(type, params.defaultValue, toolName);
  if (params.preferredValues !== undefined && type !== "INSTANCE_SWAP") {
    throw new Error(`${toolName}: preferredValues is only supported for INSTANCE_SWAP properties`);
  }
  const preferredValues =
    params.preferredValues === undefined
      ? undefined
      : await readPreferredValues(params.preferredValues, toolName);
  const targets = await resolveBindTargets(params.bindTo, type, owner, toolName);

  const key = owner.addComponentProperty(
    name,
    type,
    defaultValue,
    preferredValues ? { preferredValues } : undefined
  );
  try {
    return {
      componentId: owner.id,
      componentName: owner.name,
      propertyKey: key,
      name,
      type,
      definition: definitionOf(owner, key),
      boundLayers: targets.map(({ node, field }) => bindLayer(node, field, key)),
    };
  } catch (error) {
    if (type !== "VARIANT") owner.deleteComponentProperty(key);
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${toolName}: could not bind "${name}", so it was removed again: ${message}`);
  }
};

export const editComponentProperty = async ({ nodeIds, params }: OperationInput) => {
  const toolName = "edit_component_property";
  requireFigmaDesign(toolName);
  const owner = await getPropertyOwner(nodeIds, toolName);
  const definitions = owner.componentPropertyDefinitions;
  const ref = requireString(params.property, "property", toolName);
  const key = resolvePropertyKey(Object.keys(definitions), ref, toolName, describeOwner(owner));
  const { type } = definitions[key];
  if (!isAuthoredType(type)) {
    throw new Error(`${toolName}: ${type} properties are not supported`);
  }

  const update: {
    name?: string;
    defaultValue?: string | boolean;
    preferredValues?: InstanceSwapPreferredValue[];
  } = {};
  if (params.name !== undefined) update.name = requireString(params.name, "name", toolName);
  if (params.defaultValue !== undefined) {
    if (type === "VARIANT") {
      throw new Error(
        `${toolName}: Figma cannot change the default of a VARIANT property; it comes from the set's top-left variant`
      );
    }
    update.defaultValue = await readDefaultValue(type, params.defaultValue, toolName);
  }
  if (params.preferredValues !== undefined) {
    if (type !== "INSTANCE_SWAP") {
      throw new Error(
        `${toolName}: preferredValues is only supported for INSTANCE_SWAP properties`
      );
    }
    update.preferredValues = await readPreferredValues(params.preferredValues, toolName);
  }
  if (Object.keys(update).length === 0) {
    throw new Error(`${toolName}: pass name, defaultValue or preferredValues`);
  }

  const previous = definitionOf(owner, key);
  const newKey = owner.editComponentProperty(key, update);
  return {
    componentId: owner.id,
    componentName: owner.name,
    previousKey: key,
    propertyKey: newKey,
    previous,
    definition: definitionOf(owner, newKey),
  };
};

export const deleteComponentProperty = async ({ nodeIds, params }: OperationInput) => {
  const toolName = "delete_component_property";
  requireFigmaDesign(toolName);
  requireConfirm(params, toolName);
  const owner = await getPropertyOwner(nodeIds, toolName);
  const definitions = owner.componentPropertyDefinitions;
  const ref = requireString(params.property, "property", toolName);
  const key = resolvePropertyKey(Object.keys(definitions), ref, toolName, describeOwner(owner));
  const { type } = definitions[key];
  if (type === "VARIANT") {
    throw new Error(
      `${toolName}: Figma cannot delete VARIANT properties; rename or delete the variants that use "${key}" instead`
    );
  }
  owner.deleteComponentProperty(key);
  return { componentId: owner.id, componentName: owner.name, deletedKey: key, type };
};
