export type LocalStyle = PaintStyle | TextStyle | EffectStyle | GridStyle;
export type LocalStyleType = LocalStyle["type"];

export const STYLE_LABELS: Record<LocalStyleType, string> = {
  PAINT: "paint style",
  TEXT: "text style",
  EFFECT: "effect style",
  GRID: "grid style",
};

export const loadLocalStyles = async (): Promise<LocalStyle[]> => {
  const [paints, text, effects, grids] = await Promise.all([
    figma.getLocalPaintStylesAsync(),
    figma.getLocalTextStylesAsync(),
    figma.getLocalEffectStylesAsync(),
    figma.getLocalGridStylesAsync(),
  ]);
  return [...paints, ...text, ...effects, ...grids];
};

/**
 * Resolves local styles by id or exact name, optionally limited to one type. Local styles
 * are loaded once per resolver, so create one per request.
 */
export const createStyleResolver = (toolName: string) => {
  let localStyles: Promise<LocalStyle[]> | undefined;

  return async (ref: string, type?: LocalStyleType): Promise<LocalStyle> => {
    localStyles ??= loadLocalStyles();
    const local = await localStyles;
    const label = type ? STYLE_LABELS[type] : "style";
    const candidates = local.filter((style) => type === undefined || style.type === type);

    const byId = candidates.find((style) => style.id === ref);
    if (byId) return byId;
    const byName = candidates.filter((style) => style.name === ref);
    if (byName.length === 1) return byName[0];
    if (byName.length > 1) {
      throw new Error(
        `${toolName}: ${label} name "${ref}" is ambiguous; pass one of these ids instead: ${byName.map((style) => style.id).join(", ")}`
      );
    }

    const other = local.find((style) => style.id === ref || style.name === ref);
    if (other && type) {
      throw new Error(
        `${toolName}: style "${other.name}" has type ${other.type}; expected ${type}`
      );
    }
    const remote = await figma.getStyleByIdAsync(ref).catch(() => null);
    if (remote) {
      throw new Error(
        `${toolName}: style "${remote.name}" (${ref}) is not local to this file; only local styles are supported`
      );
    }
    throw new Error(`${toolName}: no local ${label} with id or name "${ref}"`);
  };
};

export type StyleResolver = ReturnType<typeof createStyleResolver>;
