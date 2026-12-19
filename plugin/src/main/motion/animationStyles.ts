import { isRecord } from "../params";
import type { OperationInput } from "../registry";
import { getMotionNode, requireMotion } from "./guards";

const APPLY_TOOL = "apply_animation_style";
const CONFIG_SHAPE =
  "animationStyleData is { type?, duration?, timelineOffset?, props? }; preset options such as direction or distance go under props (get_motion_styles lists them)";
const CONFIG_KEYS = new Set(["type", "duration", "timelineOffset", "props"]);

const readSeconds = (value: unknown, field: string) => {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${APPLY_TOOL}: animationStyleData.${field} must be a non-negative number`);
  }
  return value;
};

// Figma validates easing and variable-alias objects itself.
const isPropValue = (value: unknown): value is AnimationStylePropValue =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean" ||
  isRecord(value);

const readProps = (value: unknown) => {
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    throw new Error(`${APPLY_TOOL}: animationStyleData.props must be an object`);
  }
  const props: Record<string, AnimationStylePropValue> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!isPropValue(entry)) {
      throw new Error(
        `${APPLY_TOOL}: animationStyleData.props.${key} must be a string, number, boolean or object`
      );
    }
    props[key] = entry;
  }
  return props;
};

export const readAnimationStyleData = (value: unknown): AnimationStyleConfiguration | undefined => {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new Error(`${APPLY_TOOL}: ${CONFIG_SHAPE}`);
  const unexpected = Object.keys(value).filter((key) => !CONFIG_KEYS.has(key));
  if (unexpected.length > 0) {
    throw new Error(
      `${APPLY_TOOL}: unexpected animationStyleData field ${unexpected.join(", ")}. ${CONFIG_SHAPE}`
    );
  }
  const timelineOffset = readSeconds(value.timelineOffset, "timelineOffset");
  const offset = timelineOffset === undefined ? {} : { timelineOffset };
  if (value.type === "CUSTOM") {
    if (value.duration !== undefined || value.props !== undefined) {
      throw new Error(`${APPLY_TOOL}: a CUSTOM animation style accepts only timelineOffset`);
    }
    return { type: "CUSTOM", ...offset };
  }
  if (value.type !== undefined && value.type !== "FIGMA") {
    throw new Error(
      `${APPLY_TOOL}: animationStyleData.type must be "FIGMA" or "CUSTOM", not ${JSON.stringify(value.type)}; choose the preset with styleId`
    );
  }
  const duration = readSeconds(value.duration, "duration");
  const props = readProps(value.props);
  return {
    ...offset,
    ...(duration === undefined ? {} : { duration }),
    ...(props === undefined ? {} : { props }),
  };
};

export const applyAnimationStyle = async ({ nodeIds, params }: OperationInput) => {
  requireMotion();
  const nodeId = nodeIds[0];
  if (!nodeId) throw new Error("nodeIds is required for apply_animation_style");
  const styleId = params.styleId;
  if (typeof styleId !== "string") throw new Error("styleId is required for apply_animation_style");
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
