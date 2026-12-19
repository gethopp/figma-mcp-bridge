import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";
import { parseHexColor, toHex } from "./colors";

export const buildEffect = (raw: Record<string, unknown>, i: number): Effect => {
  const type = raw.type;
  if (type === "DROP_SHADOW" || type === "INNER_SHADOW") {
    if (typeof raw.color !== "string") {
      throw new Error(`effects[${i}].color must be a hex string`);
    }
    const offset = raw.offset as { x?: unknown; y?: unknown } | undefined;
    if (!offset || typeof offset.x !== "number" || typeof offset.y !== "number") {
      throw new Error(`effects[${i}].offset must be {x,y} numbers`);
    }
    if (typeof raw.radius !== "number") {
      throw new Error(`effects[${i}].radius must be a number`);
    }
    const rgb = parseHexColor(raw.color);
    const alpha = typeof raw.opacity === "number" ? raw.opacity : 1;
    return {
      type,
      color: { r: rgb.r, g: rgb.g, b: rgb.b, a: alpha },
      offset: { x: offset.x, y: offset.y },
      radius: raw.radius,
      spread: typeof raw.spread === "number" ? raw.spread : 0,
      visible: raw.visible === undefined ? true : Boolean(raw.visible),
      blendMode: typeof raw.blendMode === "string" ? (raw.blendMode as BlendMode) : "NORMAL",
    };
  }
  if (type === "LAYER_BLUR" || type === "BACKGROUND_BLUR") {
    if (typeof raw.radius !== "number") {
      throw new Error(`effects[${i}].radius must be a number`);
    }
    return {
      type,
      radius: raw.radius,
      visible: raw.visible === undefined ? true : Boolean(raw.visible),
    } as Effect;
  }
  throw new Error(`Unsupported effect type at effects[${i}]: ${String(type)}`);
};

export const setEffects = async ({ nodeIds, params }: OperationInput) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for set_effects");
  }

  const node = await getSceneNodeById(nodeId);
  if (!("effects" in node)) {
    throw new Error(`Node does not support effects: ${node.id}`);
  }

  if (!Array.isArray(params.effects)) {
    throw new Error("effects must be an array (pass [] to clear)");
  }

  const built = (params.effects as Array<Record<string, unknown>>).map(buildEffect);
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
