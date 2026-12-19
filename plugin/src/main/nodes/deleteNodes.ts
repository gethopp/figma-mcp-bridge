import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const deleteNodes = async ({ nodeIds, params }: OperationInput<"delete_nodes">) => {
  if (params.confirm !== true) {
    throw new Error("delete_nodes requires confirm: true");
  }
  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for delete_nodes");
  }

  // Resolve every node first so a missing id deletes nothing.
  const nodes = await Promise.all(nodeIds.map((nodeId) => getSceneNodeById(nodeId)));
  const deletions = nodes.map((node) => ({
    nodeId: node.id,
    nodeName: node.name,
    parentId: node.parent?.id,
  }));

  for (const node of nodes) {
    node.remove();
  }

  return {
    deletedCount: deletions.length,
    deletions,
  };
};
