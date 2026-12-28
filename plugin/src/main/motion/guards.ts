import { isBuzz, isFigJam } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";

export const requireMotion = (): void => {
  if (isBuzz()) {
    throw new Error("Motion/animation is not available in Figma Buzz");
  }
  if (isFigJam()) {
    throw new Error("Motion/animation is not available in FigJam");
  }
};

/** `capability` names what the node lacks in the error, e.g. "applyAnimationStyle". */
export const getMotionNode = async (
  nodeId: string,
  capability: string
): Promise<SceneNode & MotionNodeMixin> => {
  const node = await getSceneNodeById(nodeId);
  if (!("applyAnimationStyle" in node)) {
    throw new Error(`Node does not support ${capability}: ${nodeId}`);
  }
  return node;
};
