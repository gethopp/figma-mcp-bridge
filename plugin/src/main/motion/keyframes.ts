import type { OperationInput } from "../registry";
import { getMotionNode, requireMotion } from "./guards";

const FIELD_SHAPE =
  "field must be { type: 'PROPERTY', name } or { type: 'INDEXED_ITEM', collection: 'fills' | 'strokes' | 'effects', index, ... }";

// Shallow checks only: Figma validates property names, indices and keyframe values itself.
const isKeyframeField = (field: Record<string, unknown>): field is KeyframeField =>
  (field.type === "PROPERTY" && typeof field.name === "string") ||
  (field.type === "INDEXED_ITEM" &&
    typeof field.index === "number" &&
    ["fills", "strokes", "effects"].includes(String(field.collection)));

const isKeyframeTrack = (track: object): track is ManualKeyframeTrackInput =>
  "keyframes" in track && Array.isArray(track.keyframes);

const readKeyframeField = (field: Record<string, unknown>, toolName: string) => {
  if (!isKeyframeField(field)) throw new Error(`${toolName}: ${FIELD_SHAPE}`);
  return field;
};

export const applyManualKeyframeTrack = async ({
  nodeIds,
  params,
}: OperationInput<"apply_manual_keyframe_track">) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for apply_manual_keyframe_track");
  const field = readKeyframeField(params.field, "apply_manual_keyframe_track");
  const { track } = params;
  if (!isKeyframeTrack(track)) {
    throw new Error("apply_manual_keyframe_track: track.keyframes must be an array");
  }

  const node = await getMotionNode(nodeId, "applyManualKeyframeTrack");
  node.applyManualKeyframeTrack(field, track);
  return {
    nodeId: node.id,
    manualKeyframeTracks: node.manualKeyframeTracks,
  };
};

export const removeManualKeyframeTrack = async ({
  nodeIds,
  params,
}: OperationInput<"remove_manual_keyframe_track">) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for remove_manual_keyframe_track");
  const field = readKeyframeField(params.field, "remove_manual_keyframe_track");

  const node = await getMotionNode(nodeId, "removeManualKeyframeTrack");
  node.removeManualKeyframeTrack(field);
  return {
    nodeId: node.id,
    manualKeyframeTracks: node.manualKeyframeTracks,
  };
};
