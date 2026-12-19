import type { OperationInput } from "../registry";
import { loadFontsForText } from "./fonts";
import { getTextTargetById } from "./targets";

export const setTextContent = async ({ nodeIds, params }: OperationInput<"set_text_content">) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_text_content");
  }

  const target = await getTextTargetById(nodeId, "set_text_content");
  await loadFontsForText(target.text);

  const previousCharacters = target.text.characters;
  target.text.characters = params.text;

  return {
    nodeId: target.node.id,
    nodeName: target.node.name,
    previousCharacters,
    characters: target.text.characters,
  };
};
