import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

const SIDE_WEIGHTS: readonly (keyof IndividualStrokesMixin)[] = [
  "strokeTopWeight",
  "strokeRightWeight",
  "strokeBottomWeight",
  "strokeLeftWeight",
];

export const setStrokeProperties = async ({ nodeIds, params }: OperationInput) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_stroke_properties");
  }

  const node = await getSceneNodeById(nodeId);
  const applied: Record<string, unknown> = {};

  if (typeof params.strokeWeight === "number") {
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
      if (typeof weight !== "number" || weight < 0) {
        throw new Error(`${side} must be a non-negative number`);
      }
      node[side] = weight;
      applied[side] = node[side];
    }
  }

  if (
    params.strokeAlign === "INSIDE" ||
    params.strokeAlign === "OUTSIDE" ||
    params.strokeAlign === "CENTER"
  ) {
    if (!("strokeAlign" in node)) {
      throw new Error(`Node does not support strokeAlign: ${node.id}`);
    }
    node.strokeAlign = params.strokeAlign;
    applied.strokeAlign = params.strokeAlign;
  }

  if (Array.isArray(params.dashPattern)) {
    if (!("dashPattern" in node)) {
      throw new Error(`Node does not support dashPattern: ${node.id}`);
    }
    const pattern = params.dashPattern.map((n: unknown, i) => {
      if (typeof n !== "number" || n < 0) {
        throw new Error(`dashPattern[${i}] must be a non-negative number`);
      }
      return n;
    });
    node.dashPattern = pattern;
    applied.dashPattern = pattern;
  }

  if (typeof params.strokeCap === "string") {
    if (!("strokeCap" in node)) {
      throw new Error(`Node does not support strokeCap: ${node.id}`);
    }
    node.strokeCap = params.strokeCap as StrokeCap;
    applied.strokeCap = params.strokeCap;
  }

  if (typeof params.strokeJoin === "string") {
    if (!("strokeJoin" in node)) {
      throw new Error(`Node does not support strokeJoin: ${node.id}`);
    }
    node.strokeJoin = params.strokeJoin as StrokeJoin;
    applied.strokeJoin = params.strokeJoin;
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    applied,
  };
};
