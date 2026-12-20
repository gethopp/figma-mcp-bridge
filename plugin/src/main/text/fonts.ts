/** The parts of a TEXT node or FigJam text sublayer that determine its fonts. */
export type FontSource = {
  id?: string;
  characters: string;
  fontName: FontName | symbol;
  getRangeAllFontNames(start: number, end: number): FontName[];
};

/** Every distinct font in the text. Figma requires all of them loaded before an edit. */
export const fontsInUse = (text: FontSource): FontName[] => {
  if (text.characters.length > 0) {
    const fonts = new Map<string, FontName>();
    for (const font of text.getRangeAllFontNames(0, text.characters.length)) {
      fonts.set(`${font.family}::${font.style}`, font);
    }
    return [...fonts.values()];
  }
  if (typeof text.fontName !== "symbol") {
    return [text.fontName];
  }
  throw new Error(
    `Cannot determine font for empty mixed-font text node: ${"id" in text ? text.id : "text sublayer"}`
  );
};

export const loadFontsForText = async (text: FontSource): Promise<void> => {
  await Promise.all(fontsInUse(text).map((font) => figma.loadFontAsync(font)));
};

export const ensureFont = async (family: string, style: string): Promise<FontName> => {
  const font: FontName = { family, style };
  await figma.loadFontAsync(font);
  return font;
};

const normalizeStyle = (style: string) => style.replace(/[\s_-]/g, "").toLowerCase();

/**
 * Loads `family style`, falling back to the same family's style that differs only in
 * spacing or case ("Semibold" and "Semi Bold" both exist in the wild). `substituted` is
 * true when the loaded font is not the one requested.
 */
export const loadFontWithFallback = async (
  family: string,
  style: string
): Promise<{ font: FontName; substituted: boolean }> => {
  try {
    return { font: await ensureFont(family, style), substituted: false };
  } catch {
    const styles = (await figma.listAvailableFontsAsync())
      .map(({ fontName }) => fontName)
      .filter((font) => font.family === family);
    const match = styles.find((font) => normalizeStyle(font.style) === normalizeStyle(style));
    if (!match) {
      throw new Error(
        styles.length === 0
          ? `Font family "${family}" is not available in this file. Choose another family.`
          : `Font "${family} ${style}" is not available. ${family} styles: ${styles.map((font) => font.style).join(", ")}`
      );
    }
    return { font: await ensureFont(match.family, match.style), substituted: true };
  }
};
