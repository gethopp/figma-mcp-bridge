import { isFigJam } from "../figma/editor";
import { serializeValuesByMode } from "./values";
import type { VariableNameLookup } from "./values";

export type CollectionSource = Pick<
  VariableCollection,
  "id" | "name" | "modes" | "variableIds" | "defaultModeId" | "hiddenFromPublishing"
>;
export type VariableSource = Pick<
  Variable,
  | "id"
  | "name"
  | "resolvedType"
  | "valuesByMode"
  | "scopes"
  | "description"
  | "hiddenFromPublishing"
  | "codeSyntax"
>;

/** The part of `figma.variables` needed to read local definitions. */
export type VariableReader = {
  getLocalVariableCollectionsAsync(): Promise<CollectionSource[]>;
  getVariableByIdAsync(id: string): Promise<VariableSource | null>;
};

const isAllScopes = (scopes: readonly VariableScope[]) =>
  scopes.length === 1 && scopes[0] === "ALL_SCOPES";

/** A variable as get_variable_defs reports it; optional metadata appears only when set. */
export const describeVariable = (variable: VariableSource, nameOf?: VariableNameLookup) => ({
  id: variable.id,
  name: variable.name,
  resolvedType: variable.resolvedType,
  valuesByMode: serializeValuesByMode(variable.valuesByMode, nameOf),
  ...(isAllScopes(variable.scopes) ? {} : { scopes: [...variable.scopes] }),
  ...(variable.description ? { description: variable.description } : {}),
  ...(variable.hiddenFromPublishing ? { hiddenFromPublishing: true } : {}),
  ...(Object.keys(variable.codeSyntax).length > 0
    ? { codeSyntax: { ...variable.codeSyntax } }
    : {}),
});

export const describeCollection = (collection: CollectionSource) => ({
  id: collection.id,
  name: collection.name,
  defaultModeId: collection.defaultModeId,
  modes: collection.modes.map(({ modeId, name }) => ({ modeId, name })),
  ...(collection.hiddenFromPublishing ? { hiddenFromPublishing: true } : {}),
});

export const readVariableCollections = async (variables: VariableReader) => {
  const collections = await variables.getLocalVariableCollectionsAsync();
  const loaded = await Promise.all(
    collections.map(async (collection) => ({
      collection,
      variables: (
        await Promise.all(collection.variableIds.map((id) => variables.getVariableByIdAsync(id)))
      ).filter((variable): variable is VariableSource => variable !== null),
    }))
  );
  // Aliases may point into another local collection, so names come from all of them.
  const names = new Map(
    loaded.flatMap(({ variables: found }) => found.map((variable) => [variable.id, variable.name]))
  );
  const nameOf = (id: string) => names.get(id);
  return loaded.map(({ collection, variables: found }) => ({
    ...describeCollection(collection),
    variables: found.map((variable) => describeVariable(variable, nameOf)),
  }));
};

export const getVariableDefs = async () => {
  if (!isFigJam()) {
    return { collections: await readVariableCollections(figma.variables) };
  }
  // FigJam may not support the full variables API.
  try {
    return { collections: await readVariableCollections(figma.variables) };
  } catch {
    return { collections: [], note: "Variables are not available in FigJam" };
  }
};
