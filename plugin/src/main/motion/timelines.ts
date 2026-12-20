import type { OperationInput } from "../registry";
import { getMotionNode, requireMotion } from "./guards";

export const setTimelineDuration = async ({
  nodeIds,
  params,
}: OperationInput<"set_timeline_duration">) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for set_timeline_duration");

  const node = await getMotionNode(nodeId, "setTimelineDuration");
  node.setTimelineDuration(params.timelineId, params.duration);
  return {
    nodeId: node.id,
    timelines: node.timelines,
  };
};
