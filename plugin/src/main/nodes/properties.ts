import { getSceneNodeById, isSceneNode } from "../figma/lookup";
import { positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";

export const setNodeVisibility = async ({ params }: OperationInput<"set_node_visibility">) => {
  const results: Array<
    | { nodeId: string; previousVisible: boolean; visible: boolean }
    | { nodeId: string; error: string }
  > = [];
  for (const { nodeId, visible } of params.items) {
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

export const setNodeProperties = async ({
  nodeIds,
  params,
}: OperationInput<"set_node_properties">) => {
  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for set_node_properties");
  }

  // Resolve every node before mutating so a missing id cannot leave a
  // partial batch applied.
  const nodes = await Promise.all(nodeIds.map((id) => getSceneNodeById(id)));

  const applyUpdates = (node: SceneNode): Record<string, unknown> => {
    const applied: Record<string, unknown> = {};

    // Capture the id before the `in` narrowing below: when a property
    // exists on every SceneNode the else-branch narrows to `never`.
    const id = node.id;

    if (params.name !== undefined) {
      node.name = params.name;
      applied.name = node.name;
    }

    if (params.visible !== undefined) {
      node.visible = params.visible;
      applied.visible = node.visible;
    }

    if (params.x !== undefined || params.y !== undefined) {
      if (!("x" in node) || !("y" in node)) {
        throw new Error(`Node does not support x/y positioning: ${id}`);
      }
      positionNode(node, params.x, params.y);
      applied.x = node.x;
      applied.y = node.y;
    }

    if (params.width !== undefined || params.height !== undefined) {
      resizeNodeIfSupported(node, params.width, params.height);
      applied.width = node.width;
      applied.height = node.height;
    }

    if (params.rotation !== undefined) {
      if (!("rotation" in node)) {
        throw new Error(`Node does not support rotation: ${id}`);
      }
      node.rotation = params.rotation;
      applied.rotation = node.rotation;
    }

    if (params.opacity !== undefined) {
      if (!("opacity" in node)) {
        throw new Error(`Node does not support opacity: ${id}`);
      }
      node.opacity = params.opacity;
      applied.opacity = node.opacity;
    }

    if (params.cornerRadius !== undefined) {
      if (!("cornerRadius" in node)) {
        throw new Error(`Node does not support cornerRadius: ${id}`);
      }
      const cornerNode = node as CornerMixin;
      cornerNode.cornerRadius = params.cornerRadius;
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
