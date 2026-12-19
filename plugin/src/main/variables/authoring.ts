import { parseHexColor } from "../appearance/colors";
import { requireFigmaDesign } from "../figma/editor";
import { isRecord, readStringList, requireConfirm, requireString } from "../params";
import type { OperationInput } from "../registry";
import { describeCollection, describeVariable } from "./collections";
import { createVariableResolver, resolveMode } from "./resolve";

export const MAX_VARIABLE_BATCH = 200;

/** Motion variable types (EASING, TIMING) are not authored by these tools. */
type TokenType = Extract<VariableResolvedDataType, "COLOR" | "FLOAT" | "STRING" | "BOOLEAN">;

const TOKEN_TYPES: readonly TokenType[] = ["COLOR", "FLOAT", "STRING", "BOOLEAN"];

const VARIABLE_SCOPES: readonly VariableScope[] = [
  "ALL_SCOPES",
  "TEXT_CONTENT",
  "CORNER_RADIUS",
  "WIDTH_HEIGHT",
  "GAP",
  "ALL_FILLS",
  "FRAME_FILL",
  "SHAPE_FILL",
  "TEXT_FILL",
  "STROKE_COLOR",
  "STROKE_FLOAT",
  "EFFECT_FLOAT",
  "EFFECT_COLOR",
  "OPACITY",
  "COLOR_OPACITY",
  "FONT_FAMILY",
  "FONT_STYLE",
  "FONT_WEIGHT",
  "FONT_SIZE",
  "LINE_HEIGHT",
  "LETTER_SPACING",
  "PARAGRAPH_SPACING",
  "PARAGRAPH_INDENT",
];

const isTokenType = (value: unknown): value is TokenType =>
  TOKEN_TYPES.some((type) => type === value);

const isScope = (value: unknown): value is VariableScope =>
  VARIABLE_SCOPES.some((scope) => scope === value);

const readScopes = (value: unknown, where: string, toolName: string) => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw new Error(`${toolName}: ${where}.scopes must be a list of variable scopes`);
  }
  return value.map((scope) => {
    if (!isScope(scope)) {
      throw new Error(`${toolName}: ${where}.scopes has an unknown scope: ${String(scope)}`);
    }
    return scope;
  });
};

/** Figma's mode limit depends on the file's plan; its own error does not say so. */
const addModeWithHint = (
  collection: VariableCollection,
  name: string,
  toolName: string
): string => {
  try {
    return collection.addMode(name);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${toolName}: Figma refused to add mode "${name}" to "${collection.name}": ${message}. The number of modes per collection is limited by the file's Figma plan.`
    );
  }
};

// --- Collections ---

export const createVariableCollection = async ({ params }: OperationInput) => {
  const toolName = "create_variable_collection";
  requireFigmaDesign(toolName);
  const name = requireString(params.name, "name", toolName);
  const modes = readStringList(params.modes, "modes", toolName);
  if (modes.length === 0) {
    throw new Error(`${toolName}: modes must list at least one mode name`);
  }
  if (new Set(modes).size !== modes.length) {
    throw new Error(`${toolName}: mode names must be unique`);
  }
  const existing = (await figma.variables.getLocalVariableCollectionsAsync()).find(
    (collection) => collection.name === name
  );
  if (existing) {
    throw new Error(
      `${toolName}: a collection named "${name}" already exists (${existing.id}); use update_variable_collection or pick another name`
    );
  }

  const collection = figma.variables.createVariableCollection(name);
  try {
    // A new collection starts with one default mode; it becomes modes[0].
    collection.renameMode(collection.defaultModeId, modes[0]);
    for (const mode of modes.slice(1)) {
      addModeWithHint(collection, mode, toolName);
    }
  } catch (error) {
    collection.remove();
    throw error;
  }
  return { collectionId: collection.id, ...describeCollection(collection) };
};

export const updateVariableCollection = async ({ params }: OperationInput) => {
  const toolName = "update_variable_collection";
  requireFigmaDesign(toolName);
  const resolver = createVariableResolver(toolName);
  const collection = await resolver.collection(
    requireString(params.collection, "collection", toolName)
  );
  const addModes = readStringList(params.addModes, "addModes", toolName);
  const removeModes = readStringList(params.removeModes, "removeModes", toolName).map((ref) =>
    resolveMode(collection, ref, toolName)
  );
  const renameModes = (Array.isArray(params.renameModes) ? params.renameModes : []).map(
    (entry: unknown, index) => {
      if (!isRecord(entry) || typeof entry.from !== "string" || typeof entry.to !== "string") {
        throw new Error(`${toolName}: renameModes[${index}] must be { from, to }`);
      }
      return { mode: resolveMode(collection, entry.from, toolName), to: entry.to };
    }
  );
  const name = params.name === undefined ? undefined : requireString(params.name, "name", toolName);
  if (collection.modes.length + addModes.length - removeModes.length < 1) {
    throw new Error(`${toolName}: a collection must keep at least one mode`);
  }

  const previous = describeCollection(collection);
  if (name !== undefined) {
    collection.name = name;
  }
  for (const { mode, to } of renameModes) {
    collection.renameMode(mode.modeId, to);
  }
  const addedModes = addModes.map((mode) => ({
    modeId: addModeWithHint(collection, mode, toolName),
    name: mode,
  }));
  for (const mode of removeModes) {
    collection.removeMode(mode.modeId);
  }
  return {
    collectionId: collection.id,
    previous,
    ...describeCollection(collection),
    addedModes,
    removedModes: removeModes,
  };
};

// --- Variable values ---

/** A literal value, or a reference to another variable to alias. */
type PlannedValue = { kind: "literal"; value: VariableValue } | { kind: "alias"; ref: string };

const describeExpected = (type: TokenType) =>
  ({
    COLOR: "a hex string or { hex, opacity }",
    FLOAT: "a number",
    STRING: "a string",
    BOOLEAN: "a boolean",
  })[type];

const toPlannedValue = (
  input: unknown,
  type: TokenType,
  where: string,
  toolName: string
): PlannedValue => {
  if (isRecord(input) && typeof input.alias === "string") {
    return { kind: "alias", ref: input.alias };
  }
  const fail = () =>
    new Error(
      `${toolName}: ${where} must be ${describeExpected(type)} or { alias } for a ${type} variable, got ${JSON.stringify(input)}`
    );
  switch (type) {
    case "COLOR": {
      if (typeof input === "string") {
        return { kind: "literal", value: { ...parseHexColor(input), a: 1 } };
      }
      if (isRecord(input) && typeof input.hex === "string") {
        const opacity = input.opacity ?? 1;
        if (typeof opacity !== "number" || opacity < 0 || opacity > 1) throw fail();
        return { kind: "literal", value: { ...parseHexColor(input.hex), a: opacity } };
      }
      throw fail();
    }
    case "FLOAT":
      if (typeof input !== "number" || !Number.isFinite(input)) throw fail();
      return { kind: "literal", value: input };
    case "STRING":
      if (typeof input !== "string") throw fail();
      return { kind: "literal", value: input };
    case "BOOLEAN":
      if (typeof input !== "boolean") throw fail();
      return { kind: "literal", value: input };
  }
};

/** Maps `valuesByMode` (keyed by mode name or id) plus an all-modes `value` onto mode ids. */
const planValues = (
  item: Record<string, unknown>,
  type: TokenType,
  collection: Pick<VariableCollection, "name" | "modes">,
  where: string,
  toolName: string
): Map<string, PlannedValue> => {
  const planned = new Map<string, PlannedValue>();
  if (item.valuesByMode !== undefined) {
    if (!isRecord(item.valuesByMode)) {
      throw new Error(`${toolName}: ${where}.valuesByMode must be an object keyed by mode`);
    }
    for (const [modeRef, input] of Object.entries(item.valuesByMode)) {
      const mode = resolveMode(collection, modeRef, toolName);
      planned.set(
        mode.modeId,
        toPlannedValue(input, type, `${where}.valuesByMode.${mode.name}`, toolName)
      );
    }
  }
  if (item.value !== undefined) {
    for (const mode of collection.modes) {
      if (!planned.has(mode.modeId)) {
        planned.set(mode.modeId, toPlannedValue(item.value, type, `${where}.value`, toolName));
      }
    }
  }
  return planned;
};

type AliasTarget = { id: string; name: string; resolvedType: VariableResolvedDataType };

/** Checks every alias before anything is written, so type errors abort the whole batch. */
const checkAliases = async (
  planned: Map<string, PlannedValue>,
  type: TokenType,
  where: string,
  toolName: string,
  findTarget: (ref: string) => Promise<AliasTarget>
) => {
  for (const value of planned.values()) {
    if (value.kind !== "alias") continue;
    const target = await findTarget(value.ref);
    if (target.resolvedType !== type) {
      throw new Error(
        `${toolName}: ${where} cannot alias ${target.resolvedType} variable "${target.name}" from a ${type} variable`
      );
    }
  }
};

const applyMetadata = (
  variable: Variable,
  item: { scopes?: VariableScope[]; description?: string; hiddenFromPublishing?: boolean }
) => {
  if (item.scopes !== undefined) variable.scopes = item.scopes;
  if (item.description !== undefined) variable.description = item.description;
  if (item.hiddenFromPublishing !== undefined) {
    variable.hiddenFromPublishing = item.hiddenFromPublishing;
  }
};

const readMetadata = (item: Record<string, unknown>, where: string, toolName: string) => {
  if (item.description !== undefined && typeof item.description !== "string") {
    throw new Error(`${toolName}: ${where}.description must be a string`);
  }
  if (item.hiddenFromPublishing !== undefined && typeof item.hiddenFromPublishing !== "boolean") {
    throw new Error(`${toolName}: ${where}.hiddenFromPublishing must be a boolean`);
  }
  return {
    scopes: readScopes(item.scopes, where, toolName),
    description: item.description,
    hiddenFromPublishing: item.hiddenFromPublishing,
  };
};

const readItems = (value: unknown, toolName: string): Record<string, unknown>[] => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${toolName}: items must list at least one variable`);
  }
  if (value.length > MAX_VARIABLE_BATCH) {
    throw new Error(`${toolName}: at most ${MAX_VARIABLE_BATCH} items per call`);
  }
  return value.map((item, index) => {
    if (!isRecord(item)) throw new Error(`${toolName}: items[${index}] must be an object`);
    return item;
  });
};

const nameLookup = (variables: Iterable<Pick<Variable, "id" | "name">>) => {
  const names = new Map([...variables].map((variable) => [variable.id, variable.name]));
  return (id: string) => names.get(id);
};

// --- Variables ---

export const createVariables = async ({ params }: OperationInput) => {
  const toolName = "create_variables";
  requireFigmaDesign(toolName);
  const resolver = createVariableResolver(toolName);
  const collection = await resolver.collection(
    requireString(params.collection, "collection", toolName)
  );
  const items = readItems(params.items, toolName);

  const existingNames = new Set(
    (await figma.variables.getLocalVariablesAsync())
      .filter((variable) => variable.variableCollectionId === collection.id)
      .map((variable) => variable.name)
  );
  const batchTypes = new Map<string, TokenType>();
  const planned = items.map((item, index) => {
    const where = `items[${index}]`;
    const name = requireString(item.name, `${where}.name`, toolName);
    if (!isTokenType(item.type)) {
      throw new Error(`${toolName}: ${where}.type must be COLOR, FLOAT, STRING or BOOLEAN`);
    }
    if (existingNames.has(name) || batchTypes.has(name)) {
      throw new Error(`${toolName}: variable "${name}" already exists in "${collection.name}"`);
    }
    batchTypes.set(name, item.type);
    return {
      name,
      type: item.type,
      where,
      values: planValues(item, item.type, collection, where, toolName),
      ...readMetadata(item, where, toolName),
    };
  });

  const aliasTargets = new Map<string, Variable>();
  const findTarget = async (ref: string): Promise<AliasTarget> => {
    const batchType = batchTypes.get(ref);
    if (batchType) return { id: ref, name: ref, resolvedType: batchType };
    const target = await resolver.variable(ref);
    aliasTargets.set(ref, target);
    return target;
  };
  for (const item of planned) {
    await checkAliases(item.values, item.type, item.where, toolName, findTarget);
  }

  const created = new Map<string, Variable>();
  try {
    for (const item of planned) {
      const variable = figma.variables.createVariable(item.name, collection, item.type);
      created.set(item.name, variable);
      applyMetadata(variable, item);
      for (const [modeId, value] of item.values) {
        if (value.kind === "literal") variable.setValueForMode(modeId, value.value);
      }
    }
    // Second pass: aliases may point at variables created earlier in this batch.
    for (const item of planned) {
      const variable = created.get(item.name);
      for (const [modeId, value] of item.values) {
        if (!variable || value.kind !== "alias") continue;
        const target = created.get(value.ref) ?? aliasTargets.get(value.ref);
        if (!target) throw new Error(`${toolName}: alias target "${value.ref}" not found`);
        variable.setValueForMode(modeId, figma.variables.createVariableAlias(target));
      }
    }
  } catch (error) {
    for (const variable of created.values()) variable.remove();
    throw error;
  }

  const nameOf = nameLookup([...created.values(), ...aliasTargets.values()]);
  return {
    collectionId: collection.id,
    collectionName: collection.name,
    createdCount: created.size,
    variables: [...created.values()].map((variable) => describeVariable(variable, nameOf)),
  };
};

export const updateVariables = async ({ params }: OperationInput) => {
  const toolName = "update_variables";
  requireFigmaDesign(toolName);
  const resolver = createVariableResolver(toolName);
  const items = readItems(params.items, toolName);

  const planned = await Promise.all(
    items.map(async (item, index) => {
      const where = `items[${index}]`;
      const variable = await resolver.variable(
        requireString(item.variable, `${where}.variable`, toolName)
      );
      const type = variable.resolvedType;
      if (!isTokenType(type)) {
        throw new Error(`${toolName}: ${where} is a ${type} variable, which this tool cannot edit`);
      }
      const collection = await resolver.collectionOf(variable);
      const name =
        item.name === undefined ? undefined : requireString(item.name, `${where}.name`, toolName);
      return {
        variable,
        type,
        where,
        name,
        values: planValues(item, type, collection, where, toolName),
        ...readMetadata(item, where, toolName),
      };
    })
  );

  const aliasTargets = new Map<string, Variable>();
  const findTarget = async (ref: string) => {
    const target = await resolver.variable(ref);
    aliasTargets.set(ref, target);
    return target;
  };
  for (const item of planned) {
    await checkAliases(item.values, item.type, item.where, toolName, findTarget);
  }

  const nameOf = nameLookup([...planned.map(({ variable }) => variable), ...aliasTargets.values()]);
  const results = planned.map((item) => {
    const { variable } = item;
    const previous = describeVariable(variable, nameOf);
    if (item.name !== undefined) variable.name = item.name;
    applyMetadata(variable, item);
    for (const [modeId, value] of item.values) {
      if (value.kind === "literal") {
        variable.setValueForMode(modeId, value.value);
        continue;
      }
      const target = aliasTargets.get(value.ref);
      if (!target) throw new Error(`${toolName}: alias target "${value.ref}" not found`);
      variable.setValueForMode(modeId, figma.variables.createVariableAlias(target));
    }
    return { previous, ...describeVariable(variable, nameOf) };
  });
  return { updatedCount: results.length, results };
};

export const deleteVariables = async ({ params }: OperationInput) => {
  const toolName = "delete_variables";
  requireFigmaDesign(toolName);
  requireConfirm(params, toolName);
  const resolver = createVariableResolver(toolName);
  const refs = readStringList(params.variables, "variables", toolName);
  const collectionRef = params.collection;
  if (refs.length > 0 === (collectionRef !== undefined)) {
    throw new Error(`${toolName}: pass either variables or collection, not both`);
  }

  if (typeof collectionRef === "string") {
    const collection = await resolver.collection(collectionRef);
    const deleted = { id: collection.id, name: collection.name };
    const variableCount = collection.variableIds.length;
    collection.remove();
    return { deletedCollection: deleted, deletedVariableCount: variableCount };
  }

  const resolved = await Promise.all(refs.map((ref) => resolver.variable(ref)));
  const variables = [...new Map(resolved.map((variable) => [variable.id, variable])).values()];
  const deleted = variables.map(({ id, name }) => ({ id, name }));
  for (const variable of variables) variable.remove();
  return { deletedCount: deleted.length, deleted };
};
