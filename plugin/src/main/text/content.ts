import type { OperationInput } from "../registry";
import { loadFontsForText } from "./fonts";
import { getTextTargetById } from "./targets";

export const setTextContent = async ({ nodeIds, params }: OperationInput) => {
  const nodeId = nodeIds[0];
  const text = params.text;
  if (!nodeId) {
    throw new Error("nodeIds is required for set_text_content");
  }
  if (typeof text !== "string") {
    throw new Error("text is required for set_text_content");
  }

  const target = await getTextTargetById(nodeId, "set_text_content");
  await loadFontsForText(target.text);

  const previousCharacters = target.text.characters;
  target.text.characters = text;

  return {
    nodeId: target.node.id,
    nodeName: target.node.name,
    previousCharacters,
    characters: target.text.characters,
  };
};
