export type SerializedVariableValue =
  | { type: "VARIABLE_ALIAS"; id: string }
  | { type: "COLOR"; r: number; g: number; b: number; a: number }
  | Exclude<VariableValue, RGB | RGBA | VariableAlias>;

export const serializeVariableValue = (value: VariableValue): SerializedVariableValue => {
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if ("type" in value && value.type === "VARIABLE_ALIAS") {
    return { type: "VARIABLE_ALIAS", id: value.id };
  }
  if ("r" in value && "g" in value && "b" in value) {
    return { type: "COLOR", r: value.r, g: value.g, b: value.b, a: "a" in value ? value.a : 1 };
  }
  return value;
};

export const serializeValuesByMode = (
  valuesByMode: Variable["valuesByMode"]
): Record<string, SerializedVariableValue> =>
  Object.fromEntries(
    Object.entries(valuesByMode).map(([modeId, value]) => [modeId, serializeVariableValue(value)])
  );
