import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";
import { parseHexColor, toHex } from "./colors";

type EffectInput = OperationInput<"set_effects">["params"]["effects"][number];

/** The schema checks each effect's shadow or blur shape; the throws narrow its looser type. */
export const buildEffect = (effect: EffectInput, i: number): Effect => {
  const { type, radius, visible = true } = effect;
  if (radius === undefined) {
    throw new Error(`effects[${i}].radius must be a number`);
  }
  if (type === "LAYER_BLUR" || type === "BACKGROUND_BLUR") {
    return { type, blurType: "NORMAL", radius, visible };
  }
  const { color, offset } = effect;
  if (color === undefined || offset === undefined) {
    throw new Error(`effects[${i}]: shadows need color and offset`);
  }
  return {
    type,
    color: { ...parseHexColor(color), a: effect.opacity ?? 1 },
    offset,
    radius,
    spread: effect.spread ?? 0,
    visible,
    blendMode: effect.blendMode ?? "NORMAL",
  };
};

export const setEffects = async ({ nodeIds, params }: OperationInput<"set_effects">) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_effects");
  }

  const node = await getSceneNodeById(nodeId);
  if (!("effects" in node)) {
    throw new Error(`Node does not support effects: ${node.id}`);
  }

  const built = params.effects.map(buildEffect);
  node.effects = built;

  return {
    nodeId: node.id,
    nodeName: node.name,
    applied: { count: built.length },
  };
};

type SerializedShadowEffect = {
  type: "DROP_SHADOW" | "INNER_SHADOW";
  color: string;
  opacity: number;
  offset: { x: number; y: number };
  radius: number;
  spread?: number;
  blendMode: string;
};

type SerializedBlurEffect = {
  type: "LAYER_BLUR" | "BACKGROUND_BLUR";
  radius: number;
};

export type SerializedEffect = SerializedShadowEffect | SerializedBlurEffect;

/** Visible shadows and blurs, with colors as hex. */
export const serializeEffects = (effects: readonly Effect[]): SerializedEffect[] =>
  effects
    .filter((effect) => effect.visible !== false)
    .flatMap((effect): SerializedEffect[] => {
      switch (effect.type) {
        case "DROP_SHADOW":
        case "INNER_SHADOW":
          return [
            {
              type: effect.type,
              color: toHex(effect.color),
              opacity: effect.color.a,
              offset: effect.offset,
              radius: effect.radius,
              spread: effect.spread,
              blendMode: effect.blendMode,
            },
          ];
        case "LAYER_BLUR":
        case "BACKGROUND_BLUR":
          return [{ type: effect.type, radius: effect.radius }];
        default:
          return [];
      }
    });
