import { requirePrototypes } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";
import { describeConnections, traceFlow } from "./reader";

export const getPrototypeConnections = async ({
  nodeIds,
  params,
}: OperationInput<"get_prototype_connections">) => {
  requirePrototypes("get_prototype_connections");
  const nodeId = nodeIds[0];
  const root = nodeId ? await figma.getNodeByIdAsync(nodeId) : figma.currentPage;
  if (!root || root.type === "DOCUMENT") {
    throw new Error(`Node not found: ${nodeId}`);
  }
  return describeConnections(root, {
    maxNodes: params.maxNodes,
    includeEmpty: params.includeEmpty === true,
  });
};

export const tracePrototypeFlow = async ({
  nodeIds,
  params,
}: OperationInput<"trace_prototype_flow">) => {
  requirePrototypes("trace_prototype_flow");
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeId is required for trace_prototype_flow");
  }
  return traceFlow(await getSceneNodeById(nodeId), {
    maxScreens: params.maxScreens,
    maxNodesPerScreen: params.maxNodesPerScreen,
  });
};
