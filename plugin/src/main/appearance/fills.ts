import { runBatch } from "../batch";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";
import { buildGradientPaint, readTransform, serializePaints, solidPaint } from "./paints";
import type { GradientPaintType } from "./paints";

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

export const clearPaints = async ({ nodeIds, params }: OperationInput<"clear_paints">) => {
  const toolName = "clear_paints";
  const target = params.target ?? "fill";
  return runBatch(toolName, nodeIds, async (nodeId) => {
    const node = await getSceneNodeById(nodeId);
    const previousPaints = serializePaints(readPaints(node, target), { includeHidden: true });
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

export const setSolidFill = async ({ nodeIds, params }: OperationInput<"set_solid_fill">) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_solid_fill");
  }

  const node = await getSceneNodeById(nodeId);

  const target = params.target ?? "fill";
  const { opacity } = params;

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

export const setGradientFill = async ({ nodeIds, params }: OperationInput<"set_gradient_fill">) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_gradient_fill");
  }

  const node = await getSceneNodeById(nodeId);

  const target = params.target ?? "fill";
  if (target === "fill" && !("fills" in node)) {
    throw new Error(`Node does not support fills: ${node.id}`);
  }
  if (target === "stroke" && !("strokes" in node)) {
    throw new Error(`Node does not support strokes: ${node.id}`);
  }

  const gradientType = params.gradientType ?? "LINEAR";
  const paintType: GradientPaintType = `GRADIENT_${gradientType}`;
  const paint = buildGradientPaint(
    paintType,
    params.gradientStops,
    readTransform(params.gradientTransform),
    params.opacity
  );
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
