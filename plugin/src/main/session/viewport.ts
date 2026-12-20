import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const scrollAndZoomIntoView = async ({
  nodeIds,
}: OperationInput<"scroll_and_zoom_into_view">) => {
  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for scroll_and_zoom_into_view");
  }

  const nodes = await Promise.all(nodeIds.map((nodeId) => getSceneNodeById(nodeId)));
  figma.viewport.scrollAndZoomIntoView(nodes);

  return {
    framedCount: nodes.length,
    framedIds: nodes.map((n) => n.id),
  };
};
