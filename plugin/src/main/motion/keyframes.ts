import type { OperationInput } from "../registry";
import { getMotionNode, requireMotion } from "./guards";

export const applyManualKeyframeTrack = async ({ nodeIds, params }: OperationInput) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for apply_manual_keyframe_track");
  const { field, track } = params;
  if (!field || !track)
    throw new Error("field and track are required for apply_manual_keyframe_track");

  const node = await getMotionNode(nodeId, "applyManualKeyframeTrack");
  node.applyManualKeyframeTrack(field as KeyframeField, track as ManualKeyframeTrackInput);
  return {
    nodeId: node.id,
    manualKeyframeTracks: node.manualKeyframeTracks,
  };
};

export const removeManualKeyframeTrack = async ({ nodeIds, params }: OperationInput) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for remove_manual_keyframe_track");
  const field = params.field;
  if (!field) throw new Error("field is required for remove_manual_keyframe_track");

  const node = await getMotionNode(nodeId, "removeManualKeyframeTrack");
  node.removeManualKeyframeTrack(field as KeyframeField);
  return {
    nodeId: node.id,
    manualKeyframeTracks: node.manualKeyframeTracks,
  };
};
