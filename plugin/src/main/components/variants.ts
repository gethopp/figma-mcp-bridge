import { requireFigmaDesign } from "../figma/editor";
import { getParentNodeById, getSceneNodeById } from "../figma/lookup";
import { placeAfterSource } from "../figma/placement";
import { isRecord, readStringList } from "../params";
import type { OperationInput } from "../registry";
import { DEFAULT_VARIANT_GAP, layoutVariants } from "./variantLayout";
import type { VariantLayout } from "./variantLayout";

/** Upper bound on the combinations create_variant_matrix builds in one call. */
export const MAX_VARIANT_COMBINATIONS = 100;

type VariantAxes = Record<string, string[]>;

export const variantAxes = (set: ComponentSetNode): VariantAxes =>
  Object.fromEntries(
    Object.entries(set.componentPropertyDefinitions)
      .filter(([, definition]) => definition.type === "VARIANT")
      .map(([axis, definition]) => [axis, definition.variantOptions ?? []])
  );

const readGap = (value: unknown) =>
  typeof value === "number" && value >= 0 ? value : DEFAULT_VARIANT_GAP;

/** Spaces out the variants of `set` and sizes the set to wrap them. */
const arrangeVariants = (
  set: ComponentSetNode,
  layout: VariantLayout,
  gap: number,
  columns: number
) => {
  const { positions, width, height } = layoutVariants(set.children, layout, gap, columns);
  set.children.forEach((variant, index) => {
    variant.x = positions[index].x;
    variant.y = positions[index].y;
  });
  set.resizeWithoutConstraints(width, height);
};

const describeSet = (set: ComponentSetNode) => ({
  componentSetId: set.id,
  nodeName: set.name,
  parentId: set.parent?.id,
  x: set.x,
  y: set.y,
  width: set.width,
  height: set.height,
});

export const combineAsVariants = async ({ nodeIds, params }: OperationInput) => {
  requireFigmaDesign("combine_as_variants");
  if (nodeIds.length < 2) {
    throw new Error("combine_as_variants requires at least 2 nodeIds");
  }

  const nodes = await Promise.all(nodeIds.map((id) => getSceneNodeById(id)));
  const components = nodes.filter((node): node is ComponentNode => node.type === "COMPONENT");
  if (components.length !== nodes.length) {
    const invalid = nodes
      .filter((node) => node.type !== "COMPONENT")
      .map((node) => `${node.id} (${node.type})`);
    throw new Error(
      `combine_as_variants requires COMPONENT nodes, got ${invalid.join(", ")}. Convert them with create_component_from_node first.`
    );
  }
  const alreadyInSet = components.filter((component) => component.parent?.type === "COMPONENT_SET");
  if (alreadyInSet.length > 0) {
    throw new Error(
      `combine_as_variants: ${alreadyInSet.map((component) => component.id).join(", ")} already belong to a Component Set`
    );
  }

  const parent =
    typeof params.parentId === "string"
      ? await getParentNodeById(params.parentId)
      : (components[0].parent ?? figma.currentPage);
  const set = figma.combineAsVariants(components, parent);
  if (typeof params.name === "string") {
    set.name = params.name;
  }

  const layout = params.layout === "COLUMN" || params.layout === "GRID" ? params.layout : "ROW";
  const gap = readGap(params.gap);
  const columns =
    typeof params.columns === "number" && Number.isInteger(params.columns) && params.columns > 0
      ? params.columns
      : (Object.values(variantAxes(set))[0]?.length ?? set.children.length);
  arrangeVariants(set, layout, gap, columns);

  return {
    ...describeSet(set),
    layout,
    ...(layout === "GRID" ? { columns } : {}),
    gap,
    variants: set.children.map((variant) => ({
      nodeId: variant.id,
      nodeName: variant.name,
      x: variant.x,
      y: variant.y,
    })),
  };
};

const RESERVED_VARIANT_CHARS = /[=,]/;

const readAxes = (value: unknown, toolName: string): [string, string[]][] => {
  if (!isRecord(value) || Object.keys(value).length === 0) {
    throw new Error(`${toolName}: axes must map each variant property to its values`);
  }
  return Object.entries(value).map(([axis, raw]) => {
    if (!axis.trim() || RESERVED_VARIANT_CHARS.test(axis)) {
      throw new Error(`${toolName}: axis "${axis}" must be non-empty without "=" or ","`);
    }
    const values = readStringList(raw, `axes.${axis}`, toolName);
    if (values.length === 0) {
      throw new Error(`${toolName}: axes.${axis} needs at least one value`);
    }
    if (new Set(values).size !== values.length) {
      throw new Error(`${toolName}: axes.${axis} lists a value more than once`);
    }
    const reserved = values.find((entry) => RESERVED_VARIANT_CHARS.test(entry));
    if (reserved !== undefined) {
      throw new Error(`${toolName}: axes.${axis} value "${reserved}" cannot contain "=" or ","`);
    }
    return [axis, values];
  });
};

/** Every combination of axis values, with the first axis varying fastest. */
export const variantCombinations = (axes: [string, string[]][]): Record<string, string>[] => {
  const total = axes.reduce((count, [, values]) => count * values.length, 1);
  return Array.from({ length: total }, (_, index) => {
    let rest = index;
    return Object.fromEntries(
      axes.map(([axis, values]) => {
        const value = values[rest % values.length];
        rest = Math.floor(rest / values.length);
        return [axis, value];
      })
    );
  });
};

const variantName = (combination: Record<string, string>) =>
  Object.entries(combination)
    .map(([axis, value]) => `${axis}=${value}`)
    .join(", ");

export const createVariantMatrix = async ({ nodeIds, params }: OperationInput) => {
  const toolName = "create_variant_matrix";
  requireFigmaDesign(toolName);
  const baseId = nodeIds[0];
  if (!baseId) {
    throw new Error(`componentId is required for ${toolName}`);
  }
  const base = await getSceneNodeById(baseId);
  if (base.type !== "COMPONENT") {
    throw new Error(
      `${toolName}: ${baseId} is a ${base.type}; convert it with create_component_from_node first`
    );
  }
  if (base.parent?.type === "COMPONENT_SET") {
    throw new Error(`${toolName}: ${baseId} is already a variant of "${base.parent.name}"`);
  }
  const axes = readAxes(params.axes, toolName);
  const combinations = variantCombinations(axes);
  if (combinations.length > MAX_VARIANT_COMBINATIONS) {
    throw new Error(
      `${toolName}: ${combinations.length} combinations exceed the limit of ${MAX_VARIANT_COMBINATIONS}; split the axes across several sets`
    );
  }

  const baseName = base.name;
  const parent = base.parent ?? figma.currentPage;
  // The base becomes the first variant; every other combination starts as a copy of it,
  // kept beside the base so Figma sizes the set from one coordinate space.
  const variants = combinations.map((_, index) => {
    if (index === 0) return base;
    const copy = base.clone();
    placeAfterSource(base, copy, toolName);
    return copy;
  });
  variants.forEach((variant, index) => {
    variant.name = variantName(combinations[index]);
  });
  let set: ComponentSetNode;
  try {
    set = figma.combineAsVariants(variants, parent);
  } catch (error) {
    variants.slice(1).forEach((variant) => variant.remove());
    base.name = baseName;
    throw error;
  }
  set.name = typeof params.name === "string" ? params.name : baseName;

  const gap = readGap(params.gap);
  const columns = axes[0][1].length;
  arrangeVariants(set, "GRID", gap, columns);

  return {
    ...describeSet(set),
    axes: Object.fromEntries(axes),
    columns,
    gap,
    variants: set.children.map((variant) => ({
      nodeId: variant.id,
      nodeName: variant.name,
      ...(variant.type === "COMPONENT" ? { variantProperties: variant.variantProperties } : {}),
      x: variant.x,
      y: variant.y,
    })),
  };
};
