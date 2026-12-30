export const isBuzz = (): boolean => figma.editorType === "buzz";

export const requireBuzz = (toolName: string, ...methods: (keyof BuzzAPI)[]): void => {
  if (!isBuzz()) {
    throw new Error(`${toolName} is only available in Figma Buzz`);
  }
  if (!figma.buzz || typeof figma.getCanvasGrid !== "function") {
    throw new Error(
      `${toolName} requires the Buzz API. Update Figma Desktop and reload the plugin.`
    );
  }
  for (const method of methods) {
    if (typeof figma.buzz[method] !== "function") {
      throw new Error(
        `${toolName} requires figma.buzz.${method}. Update Figma Desktop and reload the plugin.`
      );
    }
  }
};

export const isFigJam = (): boolean => figma.editorType === "figjam";

/**
 * Guards the FigJam-only `figma.create*` helpers. Returns a clear error when the
 * plugin is running outside FigJam or when the installed typings expose the API
 * but the loaded plugin build does not (e.g. a manifest whose `editorType` omits
 * "figjam"), which otherwise surfaces as an opaque "not a function".
 */
export const requireFigJamApi = (toolName: string, apiName: string, api: unknown): void => {
  if (!isFigJam()) {
    throw new Error(`${toolName} is only available in FigJam`);
  }
  if (typeof api !== "function") {
    throw new Error(
      `${toolName} unavailable: figma.${apiName} is missing. Run the plugin in FigJam with "figjam" in the manifest editorType.`
    );
  }
};

export const requireWritableEditor = (toolName: string): void => {
  // Dev Mode is read-only — every figma.create*/setter throws at runtime there,
  // and the resulting errors are confusing. Reject up front with a clear hint.
  if (figma.editorType === "dev") {
    throw new Error(
      `${toolName} requires the plugin to be opened in Figma's design editor (Dev Mode is read-only). Switch to the design editor and re-run.`
    );
  }
};

export const requireFigmaDesign = (toolName: string): void => {
  if (figma.editorType !== "figma") {
    throw new Error(`${toolName} is only available in Figma Design`);
  }
};

export const requirePrototypes = (toolName: string): void => {
  if (isBuzz()) {
    throw new Error(`${toolName} is not available in Figma Buzz`);
  }
  if (isFigJam()) {
    throw new Error(`${toolName} is not available in FigJam (FigJam files have no prototypes)`);
  }
};
