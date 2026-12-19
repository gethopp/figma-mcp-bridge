import { runBatch } from "../batch";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";
import { buildGradientPaint, isGradientPaintType, serializePaints, solidPaint } from "./paints";
import type { GradientStopInput } from "./paints";

export type PaintTarget = "fill" | "stroke";

/** Replaces the node's fills or strokes. */
export const applyPaints = (node: SceneNode, paints: Paint[], target: PaintTarget): void => {
  if (target === "stroke") {
    if (!("strokes" in node)) {
      throw new Error(`Node does not support strokes: ${node.id}`);
    }
    node.strokes = paints;
    return;
  }

  if (!("fills" in node)) {
    throw new Error(`Node does not support fills: ${node.id}`);
  }
  node.fills = paints;
};

/** Replaces the node's fills or strokes with a single paint. */
export const applyPaint = (node: SceneNode, paint: Paint, target: PaintTarget): void =>
  applyPaints(node, [paint], target);

/** The node's fills or strokes; "mixed" across text ranges is reported as a symbol. */
const readPaints = (node: SceneNode, target: PaintTarget) => {
  if (target === "stroke" && "strokes" in node) return node.strokes;
  if (target === "fill" && "fills" in node) return node.fills;
  throw new Error(`Node does not support ${target}s: ${node.id} (${node.type})`);
};

export const clearPaints = async ({ nodeIds, params }: OperationInput) => {
  const toolName = "clear_paints";
  const target = params.target ?? "fill";
  if (target !== "fill" && target !== "stroke") {
    throw new Error(`${toolName}: target must be fill or stroke`);
  }
  return runBatch(toolName, nodeIds, async (nodeId) => {
    const node = await getSceneNodeById(nodeId);
    const previousPaints = serializePaints(readPaints(node, target));
    applyPaints(node, [], target);
    const remaining = readPaints(node, target);
    if (typeof remaining === "symbol" || remaining.length > 0) {
      throw new Error(`Figma did not confirm clearing the ${target}s on ${node.id}`);
    }
    return { nodeId: node.id, nodeName: node.name, target, previousPaints, verified: true };
  });
};

export const applySolidPaint = (
  node: SceneNode,
  hex: string,
  opacity?: number,
  target: PaintTarget = "fill"
): void => applyPaint(node, solidPaint(hex, opacity), target);

export const setSolidFill = async ({ nodeIds, params }: OperationInput) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_solid_fill");
  }

  const node = await getSceneNodeById(nodeId);

  if (typeof params.hex !== "string") {
    throw new Error("hex is required");
  }
  const target = params.target === "stroke" ? "stroke" : "fill";
  const opacity = typeof params.opacity === "number" ? params.opacity : undefined;

  applySolidPaint(node, params.hex, opacity, target);

  return {
    nodeId: node.id,
    nodeName: node.name,
    applied: {
      target,
      hex: params.hex,
      opacity: opacity ?? 1,
    },
  };
};

export const setGradientFill = async ({ nodeIds, params }: OperationInput) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_gradient_fill");
  }

  const node = await getSceneNodeById(nodeId);

  const target = params.target === "stroke" ? "stroke" : "fill";
  if (target === "fill" && !("fills" in node)) {
    throw new Error(`Node does not support fills: ${node.id}`);
  }
  if (target === "stroke" && !("strokes" in node)) {
    throw new Error(`Node does not support strokes: ${node.id}`);
  }

  const gradientType = typeof params.gradientType === "string" ? params.gradientType : "LINEAR";
  const paintType = `GRADIENT_${gradientType}`;
  if (!isGradientPaintType(paintType)) {
    throw new Error(`Unsupported gradient type: ${gradientType}`);
  }

  if (!Array.isArray(params.gradientStops) || params.gradientStops.length < 2) {
    throw new Error("gradientStops must have at least 2 entries");
  }
  const stops = params.gradientStops as GradientStopInput[];

  const transform =
    Array.isArray(params.gradientTransform) && params.gradientTransform.length === 2
      ? (params.gradientTransform as Transform)
      : undefined;

  const opacity = typeof params.opacity === "number" ? params.opacity : undefined;

  const paint = buildGradientPaint(paintType, stops, transform, opacity);
  applyPaint(node, paint, target);

  return {
    nodeId: node.id,
    nodeName: node.name,
    applied: {
      target,
      gradientType: paintType,
      stops: paint.gradientStops.length,
    },
  };
};
