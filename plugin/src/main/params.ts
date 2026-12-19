export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const requireString = (value: unknown, field: string, toolName: string): string => {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required for ${toolName}`);
  }
  return value;
};

export const readStringList = (value: unknown, field: string, toolName: string): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || !entry.trim())) {
    throw new Error(`${toolName}: ${field} must be a list of non-empty strings`);
  }
  return value;
};

/** For destructive tools, which act only with an explicit `confirm: true`. */
export const requireConfirm = (params: Record<string, unknown>, toolName: string) => {
  if (params.confirm !== true) {
    throw new Error(`${toolName} requires confirm: true`);
  }
};
