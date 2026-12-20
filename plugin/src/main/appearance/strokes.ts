import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

const SIDE_WEIGHTS: readonly (keyof IndividualStrokesMixin)[] = [
  "strokeTopWeight",
  "strokeRightWeight",
  "strokeBottomWeight",
  "strokeLeftWeight",
];

export const setStrokeProperties = async ({
  nodeIds,
  params,
}: OperationInput<"set_stroke_properties">) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_stroke_properties");
  }

  const node = await getSceneNodeById(nodeId);
  const applied: Record<string, unknown> = {};

  if (params.strokeWeight !== undefined) {
    if (!("strokeWeight" in node)) {
      throw new Error(`Node does not support strokeWeight: ${node.id}`);
    }
    node.strokeWeight = params.strokeWeight;
    applied.strokeWeight = params.strokeWeight;
  }

  const sides = SIDE_WEIGHTS.filter((side) => params[side] !== undefined);
  if (sides.length > 0) {
    if (!("strokeTopWeight" in node)) {
      throw new Error(`Node does not support per-side stroke weights: ${node.id} (${node.type})`);
    }
    for (const side of sides) {
      const weight = params[side];
      if (weight !== undefined) node[side] = weight;
      applied[side] = node[side];
    }
  }

  if (params.strokeAlign !== undefined) {
    if (!("strokeAlign" in node)) {
      throw new Error(`Node does not support strokeAlign: ${node.id}`);
    }
    node.strokeAlign = params.strokeAlign;
    applied.strokeAlign = params.strokeAlign;
  }

  if (params.dashPattern !== undefined) {
    if (!("dashPattern" in node)) {
      throw new Error(`Node does not support dashPattern: ${node.id}`);
    }
    node.dashPattern = params.dashPattern;
    applied.dashPattern = params.dashPattern;
  }

  if (params.strokeCap !== undefined) {
    if (!("strokeCap" in node)) {
      throw new Error(`Node does not support strokeCap: ${node.id}`);
    }
    node.strokeCap = params.strokeCap;
    applied.strokeCap = params.strokeCap;
  }

  if (params.strokeJoin !== undefined) {
    if (!("strokeJoin" in node)) {
      throw new Error(`Node does not support strokeJoin: ${node.id}`);
    }
    node.strokeJoin = params.strokeJoin;
    applied.strokeJoin = params.strokeJoin;
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    applied,
  };
};
