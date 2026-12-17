import type { OperationInput } from "../registry";
import { getMotionNode, requireMotion } from "./guards";

export const applyAnimationStyle = async ({ nodeIds, params }: OperationInput) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for apply_animation_style");
  const styleId = params.styleId;
  if (typeof styleId !== "string") throw new Error("styleId is required for apply_animation_style");
  const node = await getMotionNode(nodeId, "applyAnimationStyle");
  const animationStyleData = params.animationStyleData as AnimationStyleConfiguration | undefined;
  node.applyAnimationStyle(styleId, animationStyleData);
  return {
    nodeId: node.id,
    animationStyles: node.animationStyles,
  };
};

export const removeAnimationStyle = async ({ nodeIds, params }: OperationInput) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for remove_animation_style");
  const node = await getMotionNode(nodeId, "removeAnimationStyle");
  const animationStyleId = params.animationStyleId;
  if (typeof animationStyleId === "string") {
    node.removeAnimationStyle(animationStyleId);
  } else {
    const appliedStyles = node.animationStyles || [];
    for (const style of appliedStyles) {
      node.removeAnimationStyle(style.id);
    }
  }
  return {
    nodeId: node.id,
    animationStyles: node.animationStyles,
  };
};
