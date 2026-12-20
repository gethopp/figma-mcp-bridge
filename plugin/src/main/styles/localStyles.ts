import { isFigJam } from "../figma/editor";

type LocalStyles = {
  paints: PaintStyle[];
  text: TextStyle[];
  effects: EffectStyle[];
  grids: GridStyle[];
};

const describeBase = (style: BaseStyle) => ({
  id: style.id,
  name: style.name,
  ...(style.description ? { description: style.description } : {}),
});

/** Text style bindings as field to `{ id, name }`; library variables keep only their id. */
const describeTextBindings = async (style: TextStyle) => {
  const bindings = Object.entries(style.boundVariables ?? {}).filter(
    (entry): entry is [string, VariableAlias] => entry[1] !== undefined
  );
  if (bindings.length === 0) return {};
  const described = await Promise.all(
    bindings.map(async ([field, alias]) => {
      const variable = await figma.variables.getVariableByIdAsync(alias.id).catch(() => null);
      return [field, variable ? { id: alias.id, name: variable.name } : { id: alias.id }] as const;
    })
  );
  return { boundVariables: Object.fromEntries(described) };
};

export const describePaintStyle = (style: PaintStyle) => ({
  ...describeBase(style),
  paints: style.paints,
});

export const describeTextStyle = async (style: TextStyle) => ({
  ...describeBase(style),
  fontSize: style.fontSize,
  fontName: style.fontName,
  textDecoration: style.textDecoration,
  textCase: style.textCase,
  lineHeight: style.lineHeight,
  letterSpacing: style.letterSpacing,
  paragraphSpacing: style.paragraphSpacing,
  ...(await describeTextBindings(style)),
});

export const describeEffectStyle = (style: EffectStyle) => ({
  ...describeBase(style),
  effects: style.effects,
});

export const describeGridStyle = (style: GridStyle) => ({
  ...describeBase(style),
  layoutGrids: style.layoutGrids,
});

const describeStyles = async ({ paints, text, effects, grids }: LocalStyles) => ({
  paints: paints.map(describePaintStyle),
  text: await Promise.all(text.map(describeTextStyle)),
  effects: effects.map(describeEffectStyle),
  grids: grids.map(describeGridStyle),
});

const loadOrEmpty = async <T>(load: () => Promise<T[]>): Promise<T[]> => {
  try {
    return await load();
  } catch {
    return [];
  }
};

export const getStyles = async () => {
  if (isFigJam()) {
    // FigJam has a limited style API — paint/text/effect/grid style
    // collections may not be available. Return what we can.
    return describeStyles({
      paints: await loadOrEmpty(() => figma.getLocalPaintStylesAsync()),
      text: await loadOrEmpty(() => figma.getLocalTextStylesAsync()),
      effects: await loadOrEmpty(() => figma.getLocalEffectStylesAsync()),
      grids: [],
    });
  }

  const [paints, text, effects, grids] = await Promise.all([
    figma.getLocalPaintStylesAsync(),
    figma.getLocalTextStylesAsync(),
    figma.getLocalEffectStylesAsync(),
    figma.getLocalGridStylesAsync(),
  ]);
  return describeStyles({ paints, text, effects, grids });
};
