import { requirePrototypes } from "../figma/editor";
import type { OperationInput } from "../registry";

type Flow = { nodeId: string; name: string };

const getPage = async (pageId: string | undefined, toolName: string): Promise<PageNode> => {
  if (pageId === undefined) return figma.currentPage;
  const page = await figma.getNodeByIdAsync(pageId);
  if (page?.type !== "PAGE") {
    throw new Error(
      `${toolName}: ${pageId} is ${page ? `a ${page.type}` : "not found"}, not a page`
    );
  }
  return page;
};

const requireUniqueFlows = (flows: Flow[], toolName: string) => {
  const ids = flows.map((flow) => flow.nodeId);
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated) {
    throw new Error(`${toolName}: ${repeated} is listed more than once`);
  }
};

/** Flows start on top-level frames; Figma also accepts frames nested only in sections. */
const requireFlowStart = async (nodeId: string, page: PageNode, toolName: string) => {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (node?.type !== "FRAME") {
    throw new Error(
      `${toolName}: ${nodeId} is ${node ? `a ${node.type}` : "not found"}; flows start on frames`
    );
  }
  let ancestor = node.parent;
  while (ancestor?.type === "SECTION") ancestor = ancestor.parent;
  if (ancestor?.id !== page.id) {
    throw new Error(
      `${toolName}: frame "${node.name}" (${nodeId}) must sit directly on page "${page.name}" or inside a section on it`
    );
  }
};

export const setFlowStartingPoints = async ({
  params,
}: OperationInput<"set_flow_starting_points">) => {
  const toolName = "set_flow_starting_points";
  requirePrototypes(toolName);
  const page = await getPage(params.pageId, toolName);
  await page.loadAsync();
  const { flows } = params;
  requireUniqueFlows(flows, toolName);
  for (const flow of flows) await requireFlowStart(flow.nodeId, page, toolName);

  const previousFlows = page.flowStartingPoints.map(({ nodeId, name }) => ({ nodeId, name }));
  page.flowStartingPoints = flows;
  const applied = page.flowStartingPoints.map(({ nodeId, name }) => ({ nodeId, name }));
  const confirmed =
    applied.length === flows.length &&
    flows.every((flow, i) => applied[i].nodeId === flow.nodeId && applied[i].name === flow.name);
  if (!confirmed) {
    throw new Error(`${toolName}: Figma did not confirm the flows on page "${page.name}"`);
  }
  return { pageId: page.id, pageName: page.name, previousFlows, flows: applied, verified: true };
};
