import { runBatch } from "../batch";
import { requireFigmaDesign } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import { appendToParentIfProvided, positionNode } from "../figma/placement";
import type { OperationInput } from "../registry";
import { resolvePropertyKey } from "./properties";
import { serializeComponentProperties } from "./serialize";
import { variantAxes } from "./variants";

type PropertyValues = Record<string, string | boolean>;

type VariantAxes = ReturnType<typeof variantAxes>;

/** The variant axes of the set `component` belongs to, or none for a standalone component. */
const variantAxesOf = (component: ComponentNode | null): VariantAxes =>
  component?.parent?.type === "COMPONENT_SET" ? variantAxes(component.parent) : {};

const describeOptions = (axes: VariantAxes) =>
  Object.entries(axes)
    .map(([axis, values]) => `${axis}: ${values.join(" | ")}`)
    .join("; ");

/** Picks the variant of `set` matching every `axis: value` pair. */
const pickVariant = (set: ComponentSetNode, variant: Record<string, string>, toolName: string) => {
  const axes = variantAxes(set);
  for (const [axis, value] of Object.entries(variant)) {
    if (!axes[axis]?.some((option) => option === value)) {
      throw new Error(
        `${toolName}: "${set.name}" has no variant ${axis}=${value}. Variants: ${describeOptions(axes)}`
      );
    }
  }
  const match = set.children.find(
    (child): child is ComponentNode =>
      child.type === "COMPONENT" &&
      Object.entries(variant).every(([axis, value]) => child.variantProperties?.[axis] === value)
  );
  if (!match) {
    throw new Error(
      `${toolName}: no variant of "${set.name}" matches ${JSON.stringify(variant)}. Variants: ${set.children.map((child) => child.name).join(", ")}`
    );
  }
  return match;
};

const resolveComponent = async (
  nodeIds: string[],
  variant: Record<string, string> | undefined,
  toolName: string
) => {
  const componentId = nodeIds[0];
  if (!componentId) {
    throw new Error(`componentId is required for ${toolName}`);
  }
  const node = await getSceneNodeById(componentId);
  if (node.type === "COMPONENT_SET") {
    return variant === undefined ? node.defaultVariant : pickVariant(node, variant, toolName);
  }
  if (node.type !== "COMPONENT") {
    throw new Error(
      `${toolName}: ${componentId} is a ${node.type}; pass a COMPONENT or COMPONENT_SET id (create one with create_component_from_node)`
    );
  }
  if (variant !== undefined) {
    throw new Error(
      `${toolName}: variant only applies to component sets; ${componentId} is a single component`
    );
  }
  return node;
};

/**
 * Maps display names to full property keys and checks each value against the property's
 * type, so `setProperties` only sees values Figma will accept.
 */
const resolvePropertyValues = async (
  instance: InstanceNode,
  input: PropertyValues,
  toolName: string
): Promise<PropertyValues> => {
  const current = instance.componentProperties;
  const axes = variantAxesOf(await instance.getMainComponentAsync());
  // A Map, so keys such as "toString" never collide with Object.prototype.
  const resolved = new Map<string, string | boolean>();
  for (const [ref, value] of Object.entries(input)) {
    const key = resolvePropertyKey(Object.keys(current), ref, toolName, `instance ${instance.id}`);
    const earlier = resolved.get(key);
    if (earlier !== undefined && earlier !== value) {
      throw new Error(
        `${toolName}: property "${key}" on ${instance.id} is set twice with different values (${JSON.stringify(earlier)} and ${JSON.stringify(value)}); pass it once`
      );
    }
    const { type } = current[key];
    const where = `${toolName}: property "${key}" on ${instance.id}`;
    switch (type) {
      case "BOOLEAN":
        if (typeof value !== "boolean") throw new Error(`${where} needs a boolean`);
        break;
      case "TEXT":
        if (typeof value !== "string") throw new Error(`${where} needs a string`);
        break;
      case "VARIANT": {
        const options = axes[key] ?? [];
        if (typeof value !== "string" || !options.includes(value)) {
          throw new Error(`${where} must be one of ${options.join(", ")}`);
        }
        break;
      }
      case "INSTANCE_SWAP": {
        const component = typeof value === "string" ? await figma.getNodeByIdAsync(value) : null;
        if (component?.type !== "COMPONENT") {
          throw new Error(`${where} needs a COMPONENT id to swap to`);
        }
        break;
      }
      default:
        throw new Error(`${where} has type ${type}, which this tool cannot set`);
    }
    resolved.set(key, value);
  }
  return Object.fromEntries(resolved);
};

const applyProperties = (instance: InstanceNode, values: PropertyValues, toolName: string) => {
  instance.setProperties(values);
  const applied = instance.componentProperties;
  const mismatched = Object.entries(values).filter(([key, value]) => applied[key]?.value !== value);
  if (mismatched.length > 0) {
    throw new Error(
      `${toolName}: Figma did not confirm ${mismatched.map(([key]) => key).join(", ")} on ${instance.id}`
    );
  }
};

export const createInstance = async ({ nodeIds, params }: OperationInput<"create_instance">) => {
  const toolName = "create_instance";
  requireFigmaDesign(toolName);
  const component = await resolveComponent(nodeIds, params.variant, toolName);
  const { properties } = params;

  const instance = component.createInstance();
  let mainComponent = component;
  try {
    await appendToParentIfProvided(instance, params.parentId);
    positionNode(instance, params.x, params.y);
    if (params.name !== undefined) instance.name = params.name;
    if (properties) {
      applyProperties(
        instance,
        await resolvePropertyValues(instance, properties, toolName),
        toolName
      );
      // A variant property can switch the instance to another variant of the set.
      mainComponent = (await instance.getMainComponentAsync()) ?? component;
    }
  } catch (error) {
    instance.remove();
    throw error;
  }

  return {
    nodeId: instance.id,
    nodeName: instance.name,
    mainComponentId: mainComponent.id,
    mainComponentName: mainComponent.name,
    parentId: instance.parent?.id,
    x: instance.x,
    y: instance.y,
    width: instance.width,
    height: instance.height,
    componentProperties: serializeComponentProperties(instance.componentProperties),
  };
};

export const setInstanceProperties = async ({
  nodeIds,
  params,
}: OperationInput<"set_instance_properties">) => {
  const toolName = "set_instance_properties";
  requireFigmaDesign(toolName);
  const input = params.properties;

  return runBatch(toolName, nodeIds, async (nodeId) => {
    const node = await getSceneNodeById(nodeId);
    if (node.type !== "INSTANCE") {
      throw new Error(`${toolName}: ${nodeId} is a ${node.type}, not an INSTANCE`);
    }
    const values = await resolvePropertyValues(node, input, toolName);
    const previousProperties = serializeComponentProperties(node.componentProperties);
    applyProperties(node, values, toolName);
    return {
      nodeId: node.id,
      nodeName: node.name,
      previousProperties,
      componentProperties: serializeComponentProperties(node.componentProperties),
      verified: true,
    };
  });
};
