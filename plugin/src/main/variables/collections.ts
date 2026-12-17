import { isFigJam } from "../figma/editor";
import { serializeValuesByMode } from "./values";

export type CollectionSource = Pick<VariableCollection, "id" | "name" | "modes" | "variableIds">;
export type VariableSource = Pick<Variable, "id" | "name" | "resolvedType" | "valuesByMode">;

/** The part of `figma.variables` needed to read local definitions. */
export type VariableReader = {
  getLocalVariableCollectionsAsync(): Promise<CollectionSource[]>;
  getVariableByIdAsync(id: string): Promise<VariableSource | null>;
};

export const readVariableCollections = async (variables: VariableReader) => {
  const collections = await variables.getLocalVariableCollectionsAsync();
  return Promise.all(
    collections.map(async (collection) => {
      const found = await Promise.all(
        collection.variableIds.map((id) => variables.getVariableByIdAsync(id))
      );
      return {
        id: collection.id,
        name: collection.name,
        modes: collection.modes.map(({ modeId, name }) => ({ modeId, name })),
        variables: found
          .filter((variable): variable is VariableSource => variable !== null)
          .map((variable) => ({
            id: variable.id,
            name: variable.name,
            resolvedType: variable.resolvedType,
            valuesByMode: serializeValuesByMode(variable.valuesByMode),
          })),
      };
    })
  );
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
