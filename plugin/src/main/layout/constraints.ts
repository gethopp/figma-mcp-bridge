import { isFigJam } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

const CONSTRAINT_TYPES: readonly ConstraintType[] = ["MIN", "MAX", "CENTER", "STRETCH", "SCALE"];

const isConstraintType = (value: unknown): value is ConstraintType =>
  CONSTRAINT_TYPES.some((constraint) => constraint === value);

/** Rejects nodes whose constraints could not be set or would have no effect. */
const requireConstraintTarget = (node: SceneNode) => {
  if (!("constraints" in node)) {
    throw new Error(`Node does not support constraints: ${node.id} (${node.type})`);
  }
  // Constraints are relative to the containing frame. Group and boolean
  // operation nodes do not expose constraints themselves, but their
  // descendants can still use them.
  let containingFrame = node.parent;
  while (
    containingFrame &&
    containingFrame.type !== "FRAME" &&
    containingFrame.type !== "COMPONENT" &&
    containingFrame.type !== "INSTANCE"
  ) {
    containingFrame = containingFrame.parent;
  }
  if (!containingFrame) {
    throw new Error(`Constraints require a containing frame: ${node.id}`);
  }

  // Direct children in Auto Layout must be absolutely positioned for
  // constraints to take effect; do not implicitly change layoutPositioning.
  if (
    node.parent === containingFrame &&
    containingFrame.layoutMode !== "NONE" &&
    (!("layoutPositioning" in node) || node.layoutPositioning !== "ABSOLUTE")
  ) {
    throw new Error(
      `Constraints are not effective for auto-layout children unless layoutPositioning is ABSOLUTE: ${node.id}`
    );
  }
  return node;
};

export const setNodeConstraints = async ({ nodeIds, params }: OperationInput) => {
  if (isFigJam()) {
    throw new Error("set_node_constraints is not available in FigJam");
  }

  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for set_node_constraints");
  }

  const { horizontal, vertical } = params;
  if (horizontal === undefined && vertical === undefined) {
    throw new Error("At least one of horizontal or vertical must be provided");
  }
  if (horizontal !== undefined && !isConstraintType(horizontal)) {
    throw new Error(`Invalid horizontal constraint: ${String(horizontal)}`);
  }
  if (vertical !== undefined && !isConstraintType(vertical)) {
    throw new Error(`Invalid vertical constraint: ${String(vertical)}`);
  }

  // Preflight every node before writing to avoid partial batch updates
  // caused by incompatible parents or unsupported node types.
  const nodes = await Promise.all(nodeIds.map((id) => getSceneNodeById(id)));
  const targets = nodes.map(requireConstraintTarget);

  const previous = targets.map((node) => ({ ...node.constraints }));
  let attemptedIndex = -1;
  try {
    for (let i = 0; i < targets.length; i++) {
      attemptedIndex = i;
      // Assigning native constraints does not resize or reposition the node.
      targets[i].constraints = {
        horizontal: horizontal ?? previous[i].horizontal,
        vertical: vertical ?? previous[i].vertical,
      };
    }
  } catch (err) {
    // Roll back best-effort if Figma rejects a setter mid-batch.
    for (let i = attemptedIndex; i >= 0; i--) {
      try {
        targets[i].constraints = previous[i];
      } catch {
        // Keep the original error; some nodes may prohibit reverting.
      }
    }
    throw err;
  }

  const results = targets.map((node, index) => ({
    nodeId: node.id,
    nodeName: node.name,
    previous: previous[index],
    constraints: { ...node.constraints },
  }));
  return results.length === 1 ? results[0] : { updatedCount: results.length, results };
};
