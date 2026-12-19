import { parseHexColor } from "../appearance/colors";
import { buildEffect } from "../appearance/effects";
import { gradientTransformFromAngle, isGradientPaintType, solidPaint } from "../appearance/paints";
import { requireFigmaDesign } from "../figma/editor";
import { isRecord, readStringList, requireConfirm, requireString } from "../params";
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

const VALUE_FIELDS: Record<LocalStyleType, readonly string[]> = {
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

const TEXT_CASES: readonly TextCase[] = [
  "ORIGINAL",
  "UPPER",
  "LOWER",
  "TITLE",
  "SMALL_CAPS",
  "SMALL_CAPS_FORCED",
];
const TEXT_DECORATIONS: readonly TextDecoration[] = ["NONE", "UNDERLINE", "STRIKETHROUGH"];

const IDENTITY_TRANSFORM: Transform = [
  [1, 0, 0],
  [0, 1, 0],
];

const readNumber = (value: unknown, field: string, toolName: string, min?: number) => {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || (min !== undefined && value < min)) {
    const bound = min === undefined ? "" : ` >= ${min}`;
    throw new Error(`${toolName}: ${field} must be a number${bound}`);
  }
  return value;
};

const readEnum = <T extends string>(
  value: unknown,
  options: readonly T[],
  field: string,
  toolName: string
): T | undefined => {
  if (value === undefined) return undefined;
  const match = options.find((option) => option === value);
  if (!match) {
    throw new Error(`${toolName}: ${field} must be one of ${options.join(", ")}`);
  }
  return match;
};

/** A `{ unit, value }` measurement from a pair of mutually exclusive px/percent fields. */
const readMeasure = (
  params: Record<string, unknown>,
  name: "lineHeight" | "letterSpacing",
  toolName: string
): { unit: "PIXELS" | "PERCENT"; value: number } | undefined => {
  const px = readNumber(params[`${name}Px`], `${name}Px`, toolName);
  const percent = readNumber(params[`${name}Percent`], `${name}Percent`, toolName);
  if (px !== undefined && percent !== undefined) {
    throw new Error(`${toolName}: pass ${name}Px or ${name}Percent, not both`);
  }
  if (px !== undefined) return { unit: "PIXELS", value: px };
  if (percent !== undefined) return { unit: "PERCENT", value: percent };
  return undefined;
};

const isTransformRow = (row: unknown): row is [number, number, number] =>
  Array.isArray(row) && row.length === 3 && row.every((entry) => typeof entry === "number");

const readTransform = (value: unknown, toolName: string): Transform | undefined => {
  if (value === undefined) return undefined;
  if (Array.isArray(value) && value.length === 2) {
    const [first, second] = value;
    if (isTransformRow(first) && isTransformRow(second)) return [first, second];
  }
  throw new Error(`${toolName}: gradient.gradientTransform must be [[a,b,tx],[c,d,ty]]`);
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
  input: unknown,
  toolName: string,
  resolver: VariableResolver
): Promise<SolidPaint> => {
  if (!isRecord(input)) {
    throw new Error(`${toolName}: solid must be { hex, opacity? } or { variable, opacity? }`);
  }
  const opacity = readNumber(input.opacity, "solid.opacity", toolName, 0);
  if (typeof input.variable === "string") {
    const { variable, color } = await variableColor(input.variable, "solid", toolName, resolver);
    const paint: SolidPaint = {
      type: "SOLID",
      color: { r: color.r, g: color.g, b: color.b },
      opacity: opacity ?? color.a,
    };
    return figma.variables.setBoundVariableForPaint(paint, "color", variable);
  }
  if (typeof input.hex !== "string") {
    throw new Error(`${toolName}: solid needs a hex color or a variable`);
  }
  return solidPaint(input.hex, opacity);
};

const buildGradient = async (
  input: unknown,
  toolName: string,
  resolver: VariableResolver
): Promise<GradientPaint> => {
  if (!isRecord(input)) {
    throw new Error(`${toolName}: gradient must be { type?, stops, angle? | gradientTransform? }`);
  }
  const type = input.type ?? "GRADIENT_LINEAR";
  if (typeof type !== "string" || !isGradientPaintType(type)) {
    throw new Error(
      `${toolName}: gradient.type must be GRADIENT_LINEAR, GRADIENT_RADIAL, GRADIENT_ANGULAR or GRADIENT_DIAMOND`
    );
  }
  if (!Array.isArray(input.stops) || input.stops.length < 2) {
    throw new Error(`${toolName}: gradient.stops needs at least two stops`);
  }
  if (input.angle !== undefined && input.gradientTransform !== undefined) {
    throw new Error(`${toolName}: pass gradient.angle or gradient.gradientTransform, not both`);
  }
  const angle = readNumber(input.angle, "gradient.angle", toolName);

  const gradientStops = await Promise.all(
    input.stops.map(async (stop: unknown, i): Promise<ColorStop> => {
      const where = `gradient.stops[${i}]`;
      if (!isRecord(stop) || typeof stop.position !== "number") {
        throw new Error(`${toolName}: ${where} needs a position between 0 and 1`);
      }
      const opacity = readNumber(stop.opacity, `${where}.opacity`, toolName, 0);
      if (typeof stop.variable === "string") {
        const { variable, color } = await variableColor(stop.variable, where, toolName, resolver);
        return {
          position: stop.position,
          color: { ...color, a: opacity ?? color.a },
          boundVariables: { color: figma.variables.createVariableAlias(variable) },
        };
      }
      if (typeof stop.hex !== "string") {
        throw new Error(`${toolName}: ${where} needs a hex color or a variable`);
      }
      return { position: stop.position, color: { ...parseHexColor(stop.hex), a: opacity ?? 1 } };
    })
  );

  return {
    type,
    gradientStops,
    gradientTransform:
      angle === undefined
        ? (readTransform(input.gradientTransform, toolName) ?? IDENTITY_TRANSFORM)
        : gradientTransformFromAngle(angle),
    opacity: readNumber(input.opacity, "gradient.opacity", toolName, 0) ?? 1,
  };
};

const buildPaints = async (
  params: Record<string, unknown>,
  toolName: string,
  resolver: VariableResolver
): Promise<Paint[] | undefined> => {
  if (params.solid !== undefined && params.gradient !== undefined) {
    throw new Error(`${toolName}: pass solid or gradient, not both`);
  }
  if (params.solid !== undefined) return [await buildSolid(params.solid, toolName, resolver)];
  if (params.gradient !== undefined) {
    return [await buildGradient(params.gradient, toolName, resolver)];
  }
  return undefined;
};

const buildEffects = (value: unknown, toolName: string): Effect[] => {
  if (!Array.isArray(value)) {
    throw new Error(`${toolName}: effects must be an array`);
  }
  return value.map((effect: unknown, i) => {
    if (!isRecord(effect)) throw new Error(`${toolName}: effects[${i}] must be an object`);
    return buildEffect(effect, i);
  });
};

/**
 * Validates text style fields and loads the font before anything is written, so a bad
 * request leaves the file untouched. `current` is the font of the style being updated.
 */
const planTextStyle = async (
  params: Record<string, unknown>,
  toolName: string,
  resolver: VariableResolver,
  current?: FontName
) => {
  const family =
    params.fontFamily === undefined
      ? current?.family
      : requireString(params.fontFamily, "fontFamily", toolName);
  const fontStyle =
    params.fontStyle === undefined
      ? current?.style
      : requireString(params.fontStyle, "fontStyle", toolName);
  if (!family || !fontStyle) {
    throw new Error(`fontFamily and fontStyle are required for ${toolName}`);
  }
  const fontSize = readNumber(params.fontSize, "fontSize", toolName, 1);
  const lineHeight = readMeasure(params, "lineHeight", toolName);
  const letterSpacing = readMeasure(params, "letterSpacing", toolName);
  const textCase = readEnum(params.textCase, TEXT_CASES, "textCase", toolName);
  const textDecoration = readEnum(
    params.textDecoration,
    TEXT_DECORATIONS,
    "textDecoration",
    toolName
  );
  const paragraphSpacing = readNumber(params.paragraphSpacing, "paragraphSpacing", toolName, 0);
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
  description: unknown,
  apply: (style: S) => void
) => {
  try {
    style.name = name;
    if (typeof description === "string") style.description = description;
    apply(style);
  } catch (error) {
    style.remove();
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${toolName}: Figma rejected the style "${name}": ${message}`);
  }
  return { styleId: style.id, type: style.type, ...(await describeStyle(style)) };
};

export const createPaintStyle = async ({ params }: OperationInput) => {
  const toolName = "create_paint_style";
  requireFigmaDesign(toolName);
  const name = requireString(params.name, "name", toolName);
  const paints = await buildPaints(params, toolName, createVariableResolver(toolName));
  if (!paints) {
    throw new Error(`solid or gradient is required for ${toolName}`);
  }
  await requireUniqueName(name, "PAINT", toolName);
  return finishCreate(toolName, figma.createPaintStyle(), name, params.description, (style) => {
    style.paints = paints;
  });
};

export const createTextStyle = async ({ params }: OperationInput) => {
  const toolName = "create_text_style";
  requireFigmaDesign(toolName);
  const name = requireString(params.name, "name", toolName);
  if (params.fontSize === undefined) {
    throw new Error(`fontSize is required for ${toolName}`);
  }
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

export const createEffectStyle = async ({ params }: OperationInput) => {
  const toolName = "create_effect_style";
  requireFigmaDesign(toolName);
  const name = requireString(params.name, "name", toolName);
  const effects = buildEffects(params.effects, toolName);
  if (effects.length === 0) {
    throw new Error(`${toolName}: effects needs at least one effect`);
  }
  await requireUniqueName(name, "EFFECT", toolName);
  return finishCreate(toolName, figma.createEffectStyle(), name, params.description, (style) => {
    style.effects = effects;
  });
};

export const updateStyle = async ({ params }: OperationInput) => {
  const toolName = "update_style";
  requireFigmaDesign(toolName);
  const style = await createStyleResolver(toolName)(requireString(params.style, "style", toolName));

  const misplaced = Object.values(VALUE_FIELDS)
    .flat()
    .filter((field) => params[field] !== undefined && !VALUE_FIELDS[style.type].includes(field));
  if (misplaced.length > 0) {
    throw new Error(
      `${toolName}: ${misplaced.join(", ")} cannot be set on ${STYLE_LABELS[style.type]} "${style.name}"`
    );
  }
  const name = params.name === undefined ? undefined : requireString(params.name, "name", toolName);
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
      if (params.effects !== undefined) style.effects = buildEffects(params.effects, toolName);
      break;
    case "GRID":
      break;
  }
  if (name !== undefined) style.name = name;
  if (typeof params.description === "string") style.description = params.description;

  return {
    styleId: style.id,
    type: style.type,
    previous,
    ...(await describeStyle(style)),
    ...(fontFallback ? { fontFallback } : {}),
    verified: true,
  };
};

export const deleteStyles = async ({ params }: OperationInput) => {
  const toolName = "delete_styles";
  requireFigmaDesign(toolName);
  requireConfirm(params, toolName);
  const refs = readStringList(params.styles, "styles", toolName);
  if (refs.length === 0) {
    throw new Error(`styles is required for ${toolName}`);
  }
  const resolve = createStyleResolver(toolName);
  const resolved = await Promise.all(refs.map((ref) => resolve(ref)));
  const styles = [...new Map(resolved.map((style) => [style.id, style])).values()];
  const deleted = styles.map(({ id, name, type }) => ({ id, name, type }));
  for (const style of styles) style.remove();
  return { deletedCount: deleted.length, deleted };
};
