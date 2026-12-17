import { requirePrototypes } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";
import { describeConnections, traceFlow } from "./reader";

const optionalNumber = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;

export const getPrototypeConnections = async ({ nodeIds, params }: OperationInput) => {
  requirePrototypes("get_prototype_connections");
  const nodeId = nodeIds[0];
  const root = nodeId ? await figma.getNodeByIdAsync(nodeId) : figma.currentPage;
  if (!root || root.type === "DOCUMENT") {
    throw new Error(`Node not found: ${nodeId}`);
  }
  return describeConnections(root, {
    maxNodes: optionalNumber(params.maxNodes),
    includeEmpty: params.includeEmpty === true,
  });
};

export const tracePrototypeFlow = async ({ nodeIds, params }: OperationInput) => {
  requirePrototypes("trace_prototype_flow");
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeId is required for trace_prototype_flow");
  }
  return traceFlow(await getSceneNodeById(nodeId), {
    maxScreens: optionalNumber(params.maxScreens),
    maxNodesPerScreen: optionalNumber(params.maxNodesPerScreen),
  });
};
