import { parseHexColor } from "../appearance/colors";
import { buildEffect } from "../appearance/effects";
import { gradientTransformFromAngle, readTransform, solidPaint } from "../appearance/paints";
import { requireFigmaDesign } from "../figma/editor";
import { requireConfirm } from "../params";
import type { OperationInput } from "../registry";
import { loadFontWithFallback } from "../text/fonts";
import { resolveTextStyleBindings } from "../variables/bindings";
import { createVariableResolver, isRgb, resolveDefaultValue } from "../variables/resolve";
import type { VariableResolver } from "../variables/resolve";
import {
  describeEffectStyle,
  describeGridStyle,
  describePaintStyle,
  describeTextStyle,
} from "./localStyles";
import { createStyleResolver, loadLocalStyles, STYLE_LABELS } from "./resolve";
import type { LocalStyle, LocalStyleType } from "./resolve";

type UpdateStyleParams = OperationInput<"update_style">["params"];
type PaintFields = Pick<UpdateStyleParams, "solid" | "gradient">;
type SolidInput = NonNullable<PaintFields["solid"]>;
type GradientInput = NonNullable<PaintFields["gradient"]>;
type TextStyleFields = Pick<
  UpdateStyleParams,
  | "fontFamily"
  | "fontStyle"
  | "fontSize"
  | "lineHeightPx"
  | "lineHeightPercent"
  | "letterSpacingPx"
  | "letterSpacingPercent"
  | "textCase"
  | "textDecoration"
  | "paragraphSpacing"
  | "bindings"
>;

const VALUE_FIELDS: Record<LocalStyleType, readonly (keyof UpdateStyleParams)[]> = {
  PAINT: ["solid", "gradient"],
  TEXT: [
    "fontFamily",
    "fontStyle",
    "fontSize",
    "lineHeightPx",
    "lineHeightPercent",
    "letterSpacingPx",
    "letterSpacingPercent",
    "textCase",
    "textDecoration",
    "paragraphSpacing",
    "bindings",
  ],
  EFFECT: ["effects"],
  GRID: [],
};

const IDENTITY_TRANSFORM: Transform = [
  [1, 0, 0],
  [0, 1, 0],
];

/** A `{ unit, value }` measurement from a pair of mutually exclusive px/percent fields. */
const readMeasure = (
  px: number | undefined,
  percent: number | undefined
): { unit: "PIXELS" | "PERCENT"; value: number } | undefined => {
  if (px !== undefined) return { unit: "PIXELS", value: px };
  if (percent !== undefined) return { unit: "PERCENT", value: percent };
  return undefined;
};

/** A COLOR variable and its default-mode color, which Figma needs beside the binding. */
const variableColor = async (
  ref: string,
  where: string,
  toolName: string,
  resolver: VariableResolver
) => {
  const variable = await resolver.variable(ref);
  if (variable.resolvedType !== "COLOR") {
    throw new Error(
      `${toolName}: ${where}.variable "${variable.name}" is a ${variable.resolvedType} variable; paints need a COLOR variable`
    );
  }
  const value = await resolveDefaultValue(variable, resolver);
  if (!isRgb(value)) {
    throw new Error(`${toolName}: variable "${variable.name}" has no color in its default mode`);
  }
  return { variable, color: { r: value.r, g: value.g, b: value.b, a: "a" in value ? value.a : 1 } };
};

const buildSolid = async (
  input: SolidInput,
  toolName: string,
  resolver: VariableResolver
): Promise<SolidPaint> => {
  const { opacity } = input;
  if (input.variable !== undefined) {
    const { variable, color } = await variableColor(input.variable, "solid", toolName, resolver);
    const paint: SolidPaint = {
      type: "SOLID",
      color: { r: color.r, g: color.g, b: color.b },
      opacity: opacity ?? color.a,
    };
    return figma.variables.setBoundVariableForPaint(paint, "color", variable);
  }
  if (input.hex === undefined) {
    throw new Error(`${toolName}: solid needs a hex color or a variable`);
  }
  return solidPaint(input.hex, opacity);
};

const buildGradient = async (
  input: GradientInput,
  toolName: string,
  resolver: VariableResolver
): Promise<GradientPaint> => {
  const gradientStops = await Promise.all(
    input.stops.map(async (stop, i): Promise<ColorStop> => {
      const where = `gradient.stops[${i}]`;
      const { position, opacity } = stop;
      if (stop.variable !== undefined) {
        const { variable, color } = await variableColor(stop.variable, where, toolName, resolver);
        return {
          position,
          color: { ...color, a: opacity ?? color.a },
          boundVariables: { color: figma.variables.createVariableAlias(variable) },
        };
      }
      if (stop.hex === undefined) {
        throw new Error(`${toolName}: ${where} needs a hex color or a variable`);
      }
      return { position, color: { ...parseHexColor(stop.hex), a: opacity ?? 1 } };
    })
  );

  return {
    type: input.type ?? "GRADIENT_LINEAR",
    gradientStops,
    gradientTransform:
      input.angle === undefined
        ? (readTransform(input.gradientTransform) ?? IDENTITY_TRANSFORM)
        : gradientTransformFromAngle(input.angle),
    opacity: input.opacity ?? 1,
  };
};

const buildPaints = async (
  params: PaintFields,
  toolName: string,
  resolver: VariableResolver
): Promise<Paint[] | undefined> => {
  if (params.solid !== undefined) return [await buildSolid(params.solid, toolName, resolver)];
  if (params.gradient !== undefined) {
    return [await buildGradient(params.gradient, toolName, resolver)];
  }
  return undefined;
};

/**
 * Loads the font before anything is written, so a failed lookup leaves the file
 * untouched. `current` is the font of the style being updated.
 */
const planTextStyle = async (
  params: TextStyleFields,
  toolName: string,
  resolver: VariableResolver,
  current?: FontName
) => {
  const family = params.fontFamily ?? current?.family;
  const fontStyle = params.fontStyle ?? current?.style;
  if (!family || !fontStyle) {
    throw new Error(`fontFamily and fontStyle are required for ${toolName}`);
  }
  const { fontSize, textCase, textDecoration, paragraphSpacing } = params;
  const lineHeight = readMeasure(params.lineHeightPx, params.lineHeightPercent);
  const letterSpacing = readMeasure(params.letterSpacingPx, params.letterSpacingPercent);
  const bindings =
    params.bindings === undefined
      ? []
      : await resolveTextStyleBindings(toolName, params.bindings, resolver);

  const fontChanged = family !== current?.family || fontStyle !== current?.style;
  const loaded = fontChanged ? await loadFontWithFallback(family, fontStyle) : undefined;

  return {
    fontFallback: loaded?.substituted
      ? { requested: `${family} ${fontStyle}`, used: `${loaded.font.family} ${loaded.font.style}` }
      : undefined,
    apply: (style: TextStyle) => {
      if (loaded) style.fontName = loaded.font;
      if (fontSize !== undefined) style.fontSize = fontSize;
      if (lineHeight) style.lineHeight = lineHeight;
      if (letterSpacing) style.letterSpacing = letterSpacing;
      if (textCase) style.textCase = textCase;
      if (textDecoration) style.textDecoration = textDecoration;
      if (paragraphSpacing !== undefined) style.paragraphSpacing = paragraphSpacing;
      for (const { field, variable } of bindings) style.setBoundVariable(field, variable);
    },
  };
};

const describeStyle = async (style: LocalStyle) => {
  switch (style.type) {
    case "PAINT":
      return describePaintStyle(style);
    case "TEXT":
      return describeTextStyle(style);
    case "EFFECT":
      return describeEffectStyle(style);
    case "GRID":
      return describeGridStyle(style);
  }
};

const requireUniqueName = async (name: string, type: LocalStyleType, toolName: string) => {
  const clash = (await loadLocalStyles()).find(
    (style) => style.type === type && style.name === name
  );
  if (clash) {
    throw new Error(
      `${toolName}: a local ${STYLE_LABELS[type]} named "${name}" already exists (${clash.id}); use update_style to change it`
    );
  }
};

/** Names and fills a freshly created style, removing it again if Figma rejects a value. */
const finishCreate = async <S extends LocalStyle>(
  toolName: string,
  style: S,
  name: string,
  description: string | undefined,
  apply: (style: S) => void
) => {
  try {
    style.name = name;
    if (description !== undefined) style.description = description;
    apply(style);
  } catch (error) {
    style.remove();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${toolName}: Figma rejected the style "${name}": ${message}`);
  }
  return { styleId: style.id, type: style.type, ...(await describeStyle(style)) };
};

export const createPaintStyle = async ({ params }: OperationInput<"create_paint_style">) => {
  const toolName = "create_paint_style";
  requireFigmaDesign(toolName);
  const { name } = params;
  const paints = await buildPaints(params, toolName, createVariableResolver(toolName));
  if (!paints) {
    throw new Error(`solid or gradient is required for ${toolName}`);
  }
  await requireUniqueName(name, "PAINT", toolName);
  return finishCreate(toolName, figma.createPaintStyle(), name, params.description, (style) => {
    style.paints = paints;
  });
};

export const createTextStyle = async ({ params }: OperationInput<"create_text_style">) => {
  const toolName = "create_text_style";
  requireFigmaDesign(toolName);
  const { name } = params;
  await requireUniqueName(name, "TEXT", toolName);
  const plan = await planTextStyle(params, toolName, createVariableResolver(toolName));
  const created = await finishCreate(
    toolName,
    figma.createTextStyle(),
    name,
    params.description,
    plan.apply
  );
  return { ...created, ...(plan.fontFallback ? { fontFallback: plan.fontFallback } : {}) };
};

export const createEffectStyle = async ({ params }: OperationInput<"create_effect_style">) => {
  const toolName = "create_effect_style";
  requireFigmaDesign(toolName);
  const { name } = params;
  const effects = params.effects.map(buildEffect);
  await requireUniqueName(name, "EFFECT", toolName);
  return finishCreate(toolName, figma.createEffectStyle(), name, params.description, (style) => {
    style.effects = effects;
  });
};

export const updateStyle = async ({ params }: OperationInput<"update_style">) => {
  const toolName = "update_style";
  requireFigmaDesign(toolName);
  const style = await createStyleResolver(toolName)(params.style);

  const misplaced = Object.values(VALUE_FIELDS)
    .flat()
    .filter((field) => params[field] !== undefined && !VALUE_FIELDS[style.type].includes(field));
  if (misplaced.length > 0) {
    throw new Error(
      `${toolName}: ${misplaced.join(", ")} cannot be set on ${STYLE_LABELS[style.type]} "${style.name}"`
    );
  }
  const { name } = params;
  if (name !== undefined && name !== style.name) {
    await requireUniqueName(name, style.type, toolName);
  }

  const previous = await describeStyle(style);
  const variables = createVariableResolver(toolName);
  let fontFallback: { requested: string; used: string } | undefined;
  switch (style.type) {
    case "PAINT": {
      const paints = await buildPaints(params, toolName, variables);
      if (paints) style.paints = paints;
      break;
    }
    case "TEXT": {
      // Figma refuses any text style edit until the style's current font is loaded.
      await figma.loadFontAsync(style.fontName);
      const plan = await planTextStyle(params, toolName, variables, style.fontName);
      plan.apply(style);
      fontFallback = plan.fontFallback;
      break;
    }
    case "EFFECT":
      if (params.effects !== undefined) style.effects = params.effects.map(buildEffect);
      break;
    case "GRID":
      break;
  }
  if (name !== undefined) style.name = name;
  if (params.description !== undefined) style.description = params.description;

  return {
    styleId: style.id,
    type: style.type,
    previous,
    ...(await describeStyle(style)),
    ...(fontFallback ? { fontFallback } : {}),
    verified: true,
  };
};

export const deleteStyles = async ({ params }: OperationInput<"delete_styles">) => {
  const toolName = "delete_styles";
  requireFigmaDesign(toolName);
  requireConfirm(params, toolName);
  const resolve = createStyleResolver(toolName);
  const resolved = await Promise.all(params.styles.map((ref) => resolve(ref)));
  const styles = [...new Map(resolved.map((style) => [style.id, style])).values()];
  const deleted = styles.map(({ id, name, type }) => ({ id, name, type }));
  for (const style of styles) style.remove();
  return { deletedCount: deleted.length, deleted };
};
