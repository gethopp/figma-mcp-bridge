import { createSerializeContext, serializeNode } from "../document/serializeNode";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const getSelection = () => {
  const context = createSerializeContext();
  return Promise.all(figma.currentPage.selection.map((node) => serializeNode(node, context)));
};

export const setSelection = async ({ nodeIds }: OperationInput<"set_selection">) => {
  const nodes: SceneNode[] = [];
  for (const id of nodeIds) {
    nodes.push(await getSceneNodeById(id));
  }
  figma.currentPage.selection = nodes;

  return {
    selectedCount: nodes.length,
    selectedIds: nodes.map((n) => n.id),
  };
};
