import { isRecord } from "../params";
import type { OperationInput } from "../registry";
import { getMotionNode, requireMotion } from "./guards";

const APPLY_TOOL = "apply_animation_style";
const CONFIG_SHAPE =
  "animationStyleData is { type?, duration?, timelineOffset?, props? }; preset options such as direction or distance go under props (get_motion_styles lists them)";
type AnimationStyleData = OperationInput<"apply_animation_style">["params"]["animationStyleData"];

// The schema allows any object; Figma validates easing and variable-alias objects itself.
const isPropValue = (value: unknown): value is AnimationStylePropValue =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean" ||
  isRecord(value);

const readProps = (props: Record<string, unknown>) => {
  const narrowed: Record<string, AnimationStylePropValue> = {};
  for (const [key, value] of Object.entries(props)) {
    if (isPropValue(value)) narrowed[key] = value;
  }
  return narrowed;
};

/** Narrows the validated data to Figma's configuration, dropping unset fields. */
export const readAnimationStyleData = (
  data: AnimationStyleData
): AnimationStyleConfiguration | undefined => {
  if (data === undefined) return undefined;
  const { type, duration, timelineOffset, props } = data;
  const offset = timelineOffset === undefined ? {} : { timelineOffset };
  if (type === "CUSTOM") return { type, ...offset };
  return {
    ...offset,
    ...(duration === undefined ? {} : { duration }),
    ...(props === undefined ? {} : { props: readProps(props) }),
  };
};

export const applyAnimationStyle = async ({
  nodeIds,
  params,
}: OperationInput<"apply_animation_style">) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for apply_animation_style");
  const { styleId } = params;
  const animationStyleData = readAnimationStyleData(params.animationStyleData);
  const node = await getMotionNode(nodeId, "applyAnimationStyle");
  try {
    node.applyAnimationStyle(styleId, animationStyleData);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${APPLY_TOOL} failed on ${node.id}: ${reason}. ${CONFIG_SHAPE}`);
  }
  return {
    nodeId: node.id,
    animationStyles: node.animationStyles,
  };
};

export const removeAnimationStyle = async ({
  nodeIds,
  params,
}: OperationInput<"remove_animation_style">) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for remove_animation_style");
  const node = await getMotionNode(nodeId, "removeAnimationStyle");
  const animationStyleId = params.animationStyleId;
  if (animationStyleId !== undefined) {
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
