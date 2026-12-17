import type { OperationInput } from "../registry";
import { getMotionNode, requireMotion } from "./guards";

export const setTimelineDuration = async ({ nodeIds, params }: OperationInput) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for set_timeline_duration");
  const { timelineId, duration } = params;
  if (typeof timelineId !== "string" || typeof duration !== "number") {
    throw new Error("timelineId and duration are required for set_timeline_duration");
  }

  const node = await getMotionNode(nodeId, "setTimelineDuration");
  node.setTimelineDuration(timelineId, duration);
  return {
    nodeId: node.id,
    timelines: node.timelines,
  };
};
