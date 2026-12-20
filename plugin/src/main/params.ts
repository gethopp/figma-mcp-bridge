export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** For destructive tools, which act only with an explicit `confirm: true`. */
export const requireConfirm = (params: Record<string, unknown>, toolName: string) => {
  if (params.confirm !== true) {
    throw new Error(`${toolName} requires confirm: true`);
  }
};
