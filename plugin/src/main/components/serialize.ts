export type SerializedPropertyDefinition = Pick<
  ComponentPropertyDefinitions[string],
  "type" | "defaultValue" | "variantOptions" | "preferredValues"
>;

export type SerializedComponentProperty = Pick<ComponentProperties[string], "type" | "value">;

/** Definitions keyed by full property name (`Label#12:3`); undefined when there are none. */
export const serializePropertyDefinitions = (
  definitions: ComponentPropertyDefinitions
): Record<string, SerializedPropertyDefinition> | undefined => {
  const entries = Object.entries(definitions);
  if (entries.length === 0) return undefined;
  return Object.fromEntries(
    entries.map(([key, { type, defaultValue, variantOptions, preferredValues }]) => [
      key,
      { type, defaultValue, variantOptions, preferredValues },
    ])
  );
};

export const serializeComponentProperties = (
  properties: ComponentProperties
): Record<string, SerializedComponentProperty> =>
  Object.fromEntries(
    Object.entries(properties).map(([key, { type, value }]) => [key, { type, value }])
  );
