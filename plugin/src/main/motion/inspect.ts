import type { OperationInput } from "../registry";
import { getMotionNode, requireMotion } from "./guards";

export const getMotionStyles = () => {
  requireMotion();
  const motion = figma.motion;
  if (!motion || typeof motion.figmaAnimationStyles !== "function") {
    throw new Error("figma.motion.figmaAnimationStyles is not available in this Figma version");
  }
  return { styles: motion.figmaAnimationStyles() };
};

export const getNodeMotion = async ({ nodeIds }: OperationInput<"get_node_motion">) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for get_node_motion");
  const node = await getMotionNode(nodeId, "animations");
  return {
    animationStyles: node.animationStyles,
    animations: node.animations,
    manualKeyframeTracks: node.manualKeyframeTracks,
    timelines: node.timelines,
  };
};
