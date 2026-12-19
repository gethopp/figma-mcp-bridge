const VARIABLE_ID_PREFIX = "VariableID:";
const COLLECTION_ID_PREFIX = "VariableCollectionId:";
const MAX_ALIAS_DEPTH = 16;

type Named = { id: string; name: string };

const pickOne = <T extends Named>(matches: T[], toolName: string, kind: string, ref: string): T => {
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    throw new Error(`${toolName}: no local ${kind} named "${ref}"`);
  }
  throw new Error(
    `${toolName}: ${kind} name "${ref}" is ambiguous; pass one of these ids instead: ${matches
      .map((match) => match.id)
      .join(", ")}`
  );
};

/**
 * Resolves variable and collection references given either as ids
 * (`VariableID:…`, `VariableCollectionId:…`) or as exact names. Local lists are
 * loaded once per resolver, so create one per request.
 */
export const createVariableResolver = (toolName: string) => {
  let localVariables: Promise<Variable[]> | undefined;
  let localCollections: Promise<VariableCollection[]> | undefined;

  const variable = async (ref: string, collectionId?: string): Promise<Variable> => {
    if (ref.startsWith(VARIABLE_ID_PREFIX)) {
      const found = await figma.variables.getVariableByIdAsync(ref);
      if (!found) throw new Error(`${toolName}: variable not found: ${ref}`);
      return found;
    }
    localVariables ??= figma.variables.getLocalVariablesAsync();
    const matches = (await localVariables).filter(
      (candidate) =>
        candidate.name === ref &&
        (collectionId === undefined || candidate.variableCollectionId === collectionId)
    );
    return pickOne(matches, toolName, "variable", ref);
  };

  const collection = async (ref: string): Promise<VariableCollection> => {
    if (ref.startsWith(COLLECTION_ID_PREFIX)) {
      const found = await figma.variables.getVariableCollectionByIdAsync(ref);
      if (!found) throw new Error(`${toolName}: variable collection not found: ${ref}`);
      return found;
    }
    localCollections ??= figma.variables.getLocalVariableCollectionsAsync();
    const matches = (await localCollections).filter((candidate) => candidate.name === ref);
    return pickOne(matches, toolName, "variable collection", ref);
  };

  const collectionOf = async (target: Variable): Promise<VariableCollection> => {
    const found = await figma.variables.getVariableCollectionByIdAsync(target.variableCollectionId);
    if (!found) {
      throw new Error(`${toolName}: collection of variable "${target.name}" not found`);
    }
    return found;
  };

  return { variable, collection, collectionOf };
};

export type VariableResolver = ReturnType<typeof createVariableResolver>;

export type Mode = { modeId: string; name: string };

/** Finds a mode of `collection` by id or exact name. */
export const resolveMode = (
  collection: Pick<VariableCollection, "name" | "modes">,
  ref: string,
  toolName: string
): Mode => {
  const mode =
    collection.modes.find((candidate) => candidate.modeId === ref) ??
    collection.modes.find((candidate) => candidate.name === ref);
  if (!mode) {
    const modes = collection.modes.map(({ modeId, name }) => `${name} (${modeId})`).join(", ");
    throw new Error(
      `${toolName}: collection "${collection.name}" has no mode "${ref}". Modes: ${modes}`
    );
  }
  return { modeId: mode.modeId, name: mode.name };
};

const isAlias = (value: VariableValue): value is VariableAlias =>
  typeof value === "object" && "type" in value && value.type === "VARIABLE_ALIAS";

/**
 * The value `variable` resolves to in its collection's default mode, following
 * aliases through each target collection's default mode. Used where Figma
 * needs a literal next to a binding, such as a bound gradient stop's color.
 */
export const resolveDefaultValue = async (
  variable: Variable,
  resolver: VariableResolver
): Promise<VariableValue> => {
  let current = variable;
  for (let depth = 0; depth < MAX_ALIAS_DEPTH; depth++) {
    const collection = await resolver.collectionOf(current);
    const value = current.valuesByMode[collection.defaultModeId];
    if (!isAlias(value)) return value;
    current = await resolver.variable(value.id);
  }
  throw new Error(`Alias chain from variable "${variable.name}" is too deep to resolve`);
};

export const isRgb = (value: VariableValue): value is RGB | RGBA =>
  typeof value === "object" && "r" in value && "g" in value && "b" in value;
