import { parseHexColor, toHex } from "./colors";

export const solidPaint = (hex: string, opacity?: number): SolidPaint => ({
  type: "SOLID",
  color: parseHexColor(hex),
  opacity: opacity ?? 1,
});

export type GradientStopInput = { position: number; hex: string; opacity?: number };
export type GradientPaintType = GradientPaint["type"];

const GRADIENT_PAINT_TYPES: readonly GradientPaintType[] = [
  "GRADIENT_LINEAR",
  "GRADIENT_RADIAL",
  "GRADIENT_ANGULAR",
  "GRADIENT_DIAMOND",
];

export const isGradientPaintType = (value: string): value is GradientPaintType =>
  GRADIENT_PAINT_TYPES.some((type) => type === value);

const isTransformRow = (row: number[] | undefined): row is [number, number, number] =>
  row?.length === 3;

/** The schema checks the 2x3 shape; this narrows `number[][]` to Figma's tuple type. */
export const readTransform = (rows: number[][] | undefined): Transform | undefined => {
  const [first, second] = rows ?? [];
  return isTransformRow(first) && isTransformRow(second) ? [first, second] : undefined;
};

export const buildGradientPaint = (
  paintType: GradientPaintType,
  stops: GradientStopInput[],
  transform: Transform | undefined,
  opacity: number | undefined
): GradientPaint => {
  const colorStops = stops.map((stop) => {
    const rgb = parseHexColor(stop.hex);
    return {
      position: stop.position,
      color: { r: rgb.r, g: rgb.g, b: rgb.b, a: stop.opacity ?? 1 },
    };
  });
  // Identity transform: [[1,0,0],[0,1,0]] (Figma-default, horizontal L→R).
  const gradientTransform: Transform = transform ?? [
    [1, 0, 0],
    [0, 1, 0],
  ];
  return {
    type: paintType,
    gradientStops: colorStops,
    gradientTransform,
    opacity: opacity ?? 1,
  };
};

/**
 * A linear gradient transform for a CSS angle in degrees: 0 points up, 90 left to right,
 * 135 top-left to bottom-right. Figma's gradient runs along x of the transformed unit
 * square, so the first row projects onto the CSS gradient line, scaled so the corners land
 * on 0 and 1 (https://www.w3.org/TR/css-images-3/#linear-gradient-syntax). Measured in the
 * node's unit square, so the angle stretches with the node's aspect ratio.
 */
export const gradientTransformFromAngle = (degrees: number): Transform => {
  const radians = (degrees * Math.PI) / 180;
  const dx = Math.sin(radians);
  const dy = -Math.cos(radians);
  const length = Math.abs(dx) + Math.abs(dy);
  return [
    [dx / length, dy / length, 0.5 - (0.5 * (dx + dy)) / length],
    [-dy, dx, 0.5 + 0.5 * dy - 0.5 * dx],
  ];
};

/** Present only on hidden paints, which only restore snapshots include. */
type PaintVisibility = { visible?: false };

type SerializedSolidPaint = PaintVisibility & {
  type: "SOLID";
  color: string;
  opacity?: number;
};

type SerializedGradientPaint = PaintVisibility & {
  type: GradientPaintType;
  gradientStops: { color: string; opacity: number; position: number }[];
  gradientTransform: Transform;
  opacity?: number;
};

type SerializedImagePaint = PaintVisibility & {
  type: "IMAGE";
  scaleMode: string;
  imageHash?: string | null;
  imageTransform?: Transform;
  opacity?: number;
};

export type SerializedPaint = SerializedSolidPaint | SerializedGradientPaint | SerializedImagePaint;

const serializeGradientStops = (
  stops: readonly ColorStop[]
): { color: string; opacity: number; position: number }[] =>
  stops.map((stop) => ({
    color: toHex(stop.color),
    opacity: stop.color.a,
    position: stop.position,
  }));

/**
 * Visible solid, gradient and image paints, with colors as hex. `includeHidden` keeps hidden
 * paints too, marked `visible: false`, for snapshots that must restore every paint.
 */
export const serializePaints = (
  paints: readonly Paint[] | symbol | undefined,
  { includeHidden = false }: { includeHidden?: boolean } = {}
): SerializedPaint[] | "mixed" => {
  if (typeof paints === "symbol") return "mixed";
  if (!paints || !Array.isArray(paints)) return [];

  return paints
    .filter((paint) => includeHidden || paint.visible !== false)
    .flatMap((paint): SerializedPaint[] => {
      const visibility: PaintVisibility = paint.visible === false ? { visible: false } : {};
      switch (paint.type) {
        case "SOLID":
          return [
            {
              type: "SOLID",
              color: toHex(paint.color),
              opacity: paint.opacity,
              ...visibility,
            },
          ];
        case "GRADIENT_LINEAR":
        case "GRADIENT_RADIAL":
        case "GRADIENT_ANGULAR":
        case "GRADIENT_DIAMOND":
          return [
            {
              type: paint.type,
              gradientStops: serializeGradientStops(paint.gradientStops),
              gradientTransform: paint.gradientTransform,
              opacity: paint.opacity,
              ...visibility,
            },
          ];
        case "IMAGE":
          return [
            {
              type: "IMAGE",
              scaleMode: paint.scaleMode,
              imageHash: paint.imageHash,
              imageTransform: paint.imageTransform,
              opacity: paint.opacity,
              ...visibility,
            },
          ];
        default:
          return [];
      }
    });
};
