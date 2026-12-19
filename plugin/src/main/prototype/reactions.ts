import { requirePrototypes } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import { isRecord } from "../params";
import type { OperationInput } from "../registry";

type NodeAction = Extract<Action, { type: "NODE" }>;

/** Fields get_prototype_connections adds to actions; Figma rejects them as unknown keys. */
const RESOLVED_FIELDS = new Set(["destination", "variable", "collectionName", "modeName"]);

const REACTION_HINT =
  "Figma rejects unknown keys and incomplete actions: a NODE action needs destinationId, navigation and transition (null, or { type, easing, duration } with duration in seconds; MOVE_IN, MOVE_OUT, PUSH, SLIDE_IN and SLIDE_OUT also need direction and matchLayers). CHANGE_TO only works from a variant, or an instance of one, to another variant of the same set.";

const stripResolvedFields = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stripResolvedFields);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !RESOLVED_FIELDS.has(key))
      .map(([key, entry]) => [key, stripResolvedFields(entry)])
  );
};

const isReaction = (value: unknown): value is Reaction =>
  isRecord(value) && "trigger" in value && Array.isArray(value.actions);

const nodeActionsOf = (actions: readonly Action[]): NodeAction[] =>
  actions.flatMap((action) => {
    if (action.type === "NODE") return [action];
    if (action.type === "CONDITIONAL") {
      return action.conditionalBlocks.flatMap((block) => nodeActionsOf(block.actions));
    }
    return [];
  });

const checkDestination = async (action: NodeAction) => {
  if (action.destinationId === null) return;
  const destination = await figma.getNodeByIdAsync(action.destinationId);
  if (!destination) {
    throw new Error(`set_reactions: destination ${action.destinationId} not found`);
  }
  if (
    action.navigation === "CHANGE_TO" &&
    (destination.type !== "COMPONENT" || destination.parent?.type !== "COMPONENT_SET")
  ) {
    throw new Error(
      `set_reactions: CHANGE_TO needs a variant as destination, but ${destination.id} is a ${destination.type}. Use NAVIGATE to open another frame.`
    );
  }
};

export const setReactions = async ({ nodeIds, params }: OperationInput) => {
  requirePrototypes("set_reactions");
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_reactions");
  }
  const input = params.reactions;
  if (!Array.isArray(input)) {
    throw new Error("reactions (array) is required for set_reactions");
  }
  const reactions = input.map(stripResolvedFields);
  if (!reactions.every(isReaction)) {
    throw new Error("set_reactions: each reaction needs a trigger and an actions array");
  }

  const node = await getSceneNodeById(nodeId);
  if (!("setReactionsAsync" in node)) {
    throw new Error(`set_reactions: node does not support reactions: ${node.id} (${node.type})`);
  }
  for (const reaction of reactions) {
    for (const action of nodeActionsOf(reaction.actions ?? [])) {
      await checkDestination(action);
    }
  }

  const previousReactions = node.reactions;
  try {
    // With documentAccess "dynamic-page" the `reactions` property is read-only;
    // setReactionsAsync is the supported way to write it.
    await node.setReactionsAsync(reactions);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`set_reactions on ${node.id}: ${message}. ${REACTION_HINT}`);
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    previousReactions,
    reactions: node.reactions,
  };
};
