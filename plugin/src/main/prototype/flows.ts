import { requirePrototypes } from "../figma/editor";
import { isRecord } from "../params";
import type { OperationInput } from "../registry";

type Flow = { nodeId: string; name: string };

const getPage = async (pageId: unknown, toolName: string): Promise<PageNode> => {
  if (pageId === undefined) return figma.currentPage;
  if (typeof pageId !== "string") {
    throw new Error(`${toolName}: pageId must be a page id`);
  }
  const page = await figma.getNodeByIdAsync(pageId);
  if (page?.type !== "PAGE") {
    throw new Error(
      `${toolName}: ${pageId} is ${page ? `a ${page.type}` : "not found"}, not a page`
    );
  }
  return page;
};

const readFlows = (value: unknown, toolName: string): Flow[] => {
  if (!Array.isArray(value)) {
    throw new Error(`${toolName}: flows must be an array of { nodeId, name } (pass [] to clear)`);
  }
  const flows = value.map((flow: unknown, i): Flow => {
    if (!isRecord(flow) || typeof flow.nodeId !== "string" || typeof flow.name !== "string") {
      throw new Error(`${toolName}: flows[${i}] must be { nodeId, name }`);
    }
    if (!flow.name.trim()) {
      throw new Error(`${toolName}: flows[${i}].name must not be empty`);
    }
    return { nodeId: flow.nodeId, name: flow.name };
  });
  const ids = flows.map((flow) => flow.nodeId);
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated) {
    throw new Error(`${toolName}: ${repeated} is listed more than once`);
  }
  return flows;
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

export const setFlowStartingPoints = async ({ params }: OperationInput) => {
  const toolName = "set_flow_starting_points";
  requirePrototypes(toolName);
  const page = await getPage(params.pageId, toolName);
  await page.loadAsync();
  const flows = readFlows(params.flows, toolName);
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
