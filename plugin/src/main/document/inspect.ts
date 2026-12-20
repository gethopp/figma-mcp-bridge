import { requirePrototypes } from "../figma/editor";
import { scanPrototype } from "../prototype/reader";
import type { OperationInput } from "../registry";
import { createSerializeContext, serializeNode, serializeWithDepth } from "./serializeNode";

export const getDocument = () => serializeNode(figma.currentPage);

export const getNode = async ({ nodeIds, params }: OperationInput<"get_node">) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for get_node");
  }
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node || node.type === "DOCUMENT") {
    throw new Error(`Node not found: ${nodeId}`);
  }
  const data = await serializeNode(node);
  if (!params.includePrototype) {
    return data;
  }
  requirePrototypes("get_node includePrototype");
  return { ...data, prototype: await scanPrototype(node) };
};

export const getDesignContext = async ({ params }: OperationInput<"get_design_context">) => {
  const depth = params.depth ?? 2;
  const selection = figma.currentPage.selection;
  const context = createSerializeContext();
  const contextNodes =
    selection.length > 0
      ? await Promise.all(selection.map((node) => serializeWithDepth(node, depth, context)))
      : [await serializeWithDepth(figma.currentPage, depth, context)];

  return {
    fileName: figma.root.name,
    currentPage: {
      id: figma.currentPage.id,
      name: figma.currentPage.name,
    },
    selectionCount: selection.length,
    context: contextNodes,
  };
};
