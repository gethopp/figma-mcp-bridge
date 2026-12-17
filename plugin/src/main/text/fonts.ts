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
