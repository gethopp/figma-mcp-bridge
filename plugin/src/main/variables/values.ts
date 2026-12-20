export type SerializedVariableValue =
  | { type: "VARIABLE_ALIAS"; id: string; aliasName?: string }
  | { type: "COLOR"; r: number; g: number; b: number; a: number }
  | Exclude<VariableValue, RGB | RGBA | VariableAlias>;

/** Returns a variable's name, or undefined when it is not known locally. */
export type VariableNameLookup = (id: string) => string | undefined;

export const serializeVariableValue = (
  value: VariableValue,
  nameOf: VariableNameLookup = () => undefined
): SerializedVariableValue => {
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if ("type" in value && value.type === "VARIABLE_ALIAS") {
    const aliasName = nameOf(value.id);
    return aliasName === undefined
      ? { type: "VARIABLE_ALIAS", id: value.id }
      : { type: "VARIABLE_ALIAS", id: value.id, aliasName };
  }
  if ("r" in value && "g" in value && "b" in value) {
    return { type: "COLOR", r: value.r, g: value.g, b: value.b, a: "a" in value ? value.a : 1 };
  }
  return value;
};

export const serializeValuesByMode = (
  valuesByMode: Variable["valuesByMode"],
  nameOf?: VariableNameLookup
): Record<string, SerializedVariableValue> =>
  Object.fromEntries(
    Object.entries(valuesByMode).map(([modeId, value]) => [
      modeId,
      serializeVariableValue(value, nameOf),
    ])
  );
