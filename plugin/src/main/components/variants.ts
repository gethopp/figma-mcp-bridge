import { requireFigmaDesign } from "../figma/editor";
import { getParentNodeById, getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";
import { DEFAULT_VARIANT_GAP, layoutVariants } from "./variantLayout";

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

  const layout = params.layout === "COLUMN" ? "COLUMN" : "ROW";
  const gap = typeof params.gap === "number" && params.gap >= 0 ? params.gap : DEFAULT_VARIANT_GAP;
  const { positions, width, height } = layoutVariants(set.children, layout, gap);
  set.children.forEach((variant, index) => {
    variant.x = positions[index].x;
    variant.y = positions[index].y;
  });
  set.resizeWithoutConstraints(width, height);

  return {
    componentSetId: set.id,
    nodeName: set.name,
    parentId: set.parent?.id,
    layout,
    gap,
    variants: set.children.map((variant) => ({
      nodeId: variant.id,
      nodeName: variant.name,
      x: variant.x,
      y: variant.y,
    })),
    x: set.x,
    y: set.y,
    width: set.width,
    height: set.height,
  };
};
