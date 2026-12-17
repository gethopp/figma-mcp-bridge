import { getSceneNodeById, isSceneNode } from "../figma/lookup";
import { positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";

export const setNodeVisibility = async ({ params }: OperationInput) => {
  const rawItems = params.items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error("items is required for set_node_visibility");
  }
  const items = rawItems as Array<{ nodeId: string; visible: boolean }>;
  const results: Array<
    | { nodeId: string; previousVisible: boolean; visible: boolean }
    | { nodeId: string; error: string }
  > = [];
  for (const { nodeId, visible } of items) {
    const node = await figma.getNodeByIdAsync(nodeId);
    if (!isSceneNode(node)) {
      results.push({ nodeId, error: `Node not found: ${nodeId}` });
      continue;
    }
    const previousVisible = node.visible;
    node.visible = visible;
    results.push({ nodeId, previousVisible, visible });
  }
  return { results };
};

export const setNodeProperties = async ({ nodeIds, params }: OperationInput) => {
  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for set_node_properties");
  }

  // Transport/meta keys are not node properties.
  const { nodeIds: _batchIds, fileKey: _fileKey, ...updates } = params;
  const hasUpdates = Object.keys(updates).length > 0;

  if (!hasUpdates) {
    throw new Error("At least one property is required for set_node_properties");
  }

  // Resolve every node before mutating so a missing id cannot leave a
  // partial batch applied.
  const nodes = await Promise.all(nodeIds.map((id) => getSceneNodeById(id)));

  const applyUpdates = (node: SceneNode): Record<string, unknown> => {
    const applied: Record<string, unknown> = {};

    // Capture the id before the `in` narrowing below: when a property
    // exists on every SceneNode the else-branch narrows to `never`.
    const id = node.id;

    if (typeof updates.name === "string") {
      node.name = updates.name;
      applied.name = node.name;
    }

    if (typeof updates.visible === "boolean") {
      node.visible = updates.visible;
      applied.visible = node.visible;
    }

    if (typeof updates.x === "number" || typeof updates.y === "number") {
      if (!("x" in node) || !("y" in node)) {
        throw new Error(`Node does not support x/y positioning: ${id}`);
      }
      positionNode(node, updates.x, updates.y);
      applied.x = node.x;
      applied.y = node.y;
    }

    if (typeof updates.width === "number" || typeof updates.height === "number") {
      resizeNodeIfSupported(node, updates.width, updates.height);
      applied.width = node.width;
      applied.height = node.height;
    }

    if (typeof updates.rotation === "number") {
      if (!("rotation" in node)) {
        throw new Error(`Node does not support rotation: ${id}`);
      }
      node.rotation = updates.rotation;
      applied.rotation = node.rotation;
    }

    if (typeof updates.opacity === "number") {
      if (!("opacity" in node)) {
        throw new Error(`Node does not support opacity: ${id}`);
      }
      node.opacity = updates.opacity;
      applied.opacity = node.opacity;
    }

    if (typeof updates.cornerRadius === "number") {
      if (!("cornerRadius" in node)) {
        throw new Error(`Node does not support cornerRadius: ${id}`);
      }
      const cornerNode = node as CornerMixin;
      cornerNode.cornerRadius = updates.cornerRadius;
      applied.cornerRadius = cornerNode.cornerRadius;
    }

    return applied;
  };

  if (nodes.length === 1) {
    const node = nodes[0];
    const applied = applyUpdates(node);
    return {
      nodeId: node.id,
      nodeName: node.name,
      applied,
    };
  }

  const results = nodes.map((node) => ({
    nodeId: node.id,
    nodeName: node.name,
    applied: applyUpdates(node),
  }));
  return {
    updatedCount: results.length,
    results,
  };
};
