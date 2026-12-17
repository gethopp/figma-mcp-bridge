import { isFigJam } from "../figma/editor";

type LocalStyles = {
  paints: PaintStyle[];
  text: TextStyle[];
  effects: EffectStyle[];
  grids: GridStyle[];
};

const describeStyles = ({ paints, text, effects, grids }: LocalStyles) => ({
  paints: paints.map((style) => ({
    id: style.id,
    name: style.name,
    paints: style.paints,
  })),
  text: text.map((style) => ({
    id: style.id,
    name: style.name,
    fontSize: style.fontSize,
    fontName: style.fontName,
    textDecoration: style.textDecoration,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
  })),
  effects: effects.map((style) => ({
    id: style.id,
    name: style.name,
    effects: style.effects,
  })),
  grids: grids.map((style) => ({
    id: style.id,
    name: style.name,
    layoutGrids: style.layoutGrids,
  })),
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
