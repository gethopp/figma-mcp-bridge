import { requirePrototypes } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const setReactions = async ({ nodeIds, params }: OperationInput) => {
  requirePrototypes("set_reactions");
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_reactions");
  }
  const reactions = params.reactions;
  if (!Array.isArray(reactions)) {
    throw new Error("reactions (array) is required for set_reactions");
  }

  const node = await getSceneNodeById(nodeId);
  if (!("setReactionsAsync" in node)) {
    throw new Error(`set_reactions: node does not support reactions: ${node.id} (${node.type})`);
  }
  const previousReactions = node.reactions;
  // With documentAccess "dynamic-page" the `reactions` property is read-only;
  // setReactionsAsync is the supported way to write it.
  await node.setReactionsAsync(reactions);

  return {
    nodeId: node.id,
    nodeName: node.name,
    previousReactions,
    reactions: node.reactions,
  };
};
