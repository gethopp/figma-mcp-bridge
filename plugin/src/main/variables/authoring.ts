import { parseHexColor } from "../appearance/colors";
import { requireFigmaDesign } from "../figma/editor";
import { isRecord, requireConfirm } from "../params";
import type { OperationInput } from "../registry";
import { describeCollection, describeVariable } from "./collections";
import { createVariableResolver, resolveMode } from "./resolve";
import type { Mode } from "./resolve";

/** Motion variable types (EASING, TIMING) are not authored by these tools. */
type TokenType = Extract<VariableResolvedDataType, "COLOR" | "FLOAT" | "STRING" | "BOOLEAN">;
type ValueFields = Pick<
  OperationInput<"update_variables">["params"]["items"][number],
  "valuesByMode" | "value"
>;

const TOKEN_TYPES: readonly TokenType[] = ["COLOR", "FLOAT", "STRING", "BOOLEAN"];

const isTokenType = (value: unknown): value is TokenType =>
  TOKEN_TYPES.some((type) => type === value);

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

export const createVariableCollection = async ({
  params,
}: OperationInput<"create_variable_collection">) => {
  const toolName = "create_variable_collection";
  requireFigmaDesign(toolName);
  const { name, modes } = params;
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

export const updateVariableCollection = async ({
  params,
}: OperationInput<"update_variable_collection">) => {
  const toolName = "update_variable_collection";
  requireFigmaDesign(toolName);
  if ((params.removeModes?.length ?? 0) > 0) {
    requireConfirm(params, toolName);
  }
  const resolver = createVariableResolver(toolName);
  const collection = await resolver.collection(params.collection);
  const addModes = params.addModes ?? [];
  // A mode passed by both name and id is removed once.
  const removeModes = [
    ...new Map(
      (params.removeModes ?? []).map((ref) => {
        const mode = resolveMode(collection, ref, toolName);
        return [mode.modeId, mode];
      })
    ).values(),
  ];
  const removeIds = new Set(removeModes.map(({ modeId }) => modeId));
  const renameModes = (params.renameModes ?? []).map(({ from, to }) => ({
    mode: resolveMode(collection, from, toolName),
    to,
  }));
  const renamedAndRemoved = renameModes.find(({ mode }) => removeIds.has(mode.modeId));
  if (renamedAndRemoved) {
    throw new Error(
      `${toolName}: mode "${renamedAndRemoved.mode.name}" is in both renameModes and removeModes`
    );
  }
  const { name } = params;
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

  const removedModes: Mode[] = [];
  const removeMode = (mode: Mode) => {
    collection.removeMode(mode.modeId);
    removedModes.push(mode);
  };
  const addedModes: Mode[] = [];
  const addMode = (modeName: string) => {
    try {
      addedModes.push({ modeId: addModeWithHint(collection, modeName, toolName), name: modeName });
    } catch (error) {
      if (removedModes.length === 0) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const removed = removedModes.map((mode) => `"${mode.name}"`).join(", ");
      throw new Error(
        `${message} The collection was partly updated; removed modes and their values: ${removed}. Re-read it with get_variable_defs before retrying.`
      );
    }
  };

  // Removing first lets a caller replace a mode at the plan's mode limit. A collection
  // cannot drop to zero modes, so when every existing mode goes, the last one is removed
  // only after the first new mode exists (the keep-one check above guarantees there is one).
  const lastExisting =
    removeModes.length === collection.modes.length
      ? removeModes[removeModes.length - 1]
      : undefined;
  removeModes.filter((mode) => mode !== lastExisting).forEach(removeMode);
  if (lastExisting) {
    addMode(addModes[0]);
    removeMode(lastExisting);
    addModes.slice(1).forEach(addMode);
  } else {
    addModes.forEach(addMode);
  }
  return {
    collectionId: collection.id,
    previous,
    ...describeCollection(collection),
    addedModes,
    removedModes,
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
  item: ValueFields,
  type: TokenType,
  collection: Pick<VariableCollection, "name" | "modes">,
  where: string,
  toolName: string
): Map<string, PlannedValue> => {
  const planned = new Map<string, PlannedValue>();
  if (item.valuesByMode !== undefined) {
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

const nameLookup = (variables: Iterable<Pick<Variable, "id" | "name">>) => {
  const names = new Map([...variables].map((variable) => [variable.id, variable.name]));
  return (id: string) => names.get(id);
};

// --- Variables ---

export const createVariables = async ({ params }: OperationInput<"create_variables">) => {
  const toolName = "create_variables";
  requireFigmaDesign(toolName);
  const resolver = createVariableResolver(toolName);
  const collection = await resolver.collection(params.collection);

  const existingNames = new Set(
    (await figma.variables.getLocalVariablesAsync())
      .filter((variable) => variable.variableCollectionId === collection.id)
      .map((variable) => variable.name)
  );
  const batchTypes = new Map<string, TokenType>();
  const planned = params.items.map((item, index) => {
    const where = `items[${index}]`;
    const { name, scopes, description, hiddenFromPublishing } = item;
    if (existingNames.has(name) || batchTypes.has(name)) {
      throw new Error(`${toolName}: variable "${name}" already exists in "${collection.name}"`);
    }
    batchTypes.set(name, item.type);
    return {
      name,
      type: item.type,
      where,
      values: planValues(item, item.type, collection, where, toolName),
      scopes,
      description,
      hiddenFromPublishing,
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

export const updateVariables = async ({ params }: OperationInput<"update_variables">) => {
  const toolName = "update_variables";
  requireFigmaDesign(toolName);
  const resolver = createVariableResolver(toolName);
  const planned = await Promise.all(
    params.items.map(async (item, index) => {
      const where = `items[${index}]`;
      const { name, scopes, description, hiddenFromPublishing } = item;
      const variable = await resolver.variable(item.variable);
      const type = variable.resolvedType;
      if (!isTokenType(type)) {
        throw new Error(`${toolName}: ${where} is a ${type} variable, which this tool cannot edit`);
      }
      const collection = await resolver.collectionOf(variable);
      return {
        variable,
        type,
        where,
        name,
        values: planValues(item, type, collection, where, toolName),
        scopes,
        description,
        hiddenFromPublishing,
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

  const involved = [...planned.map(({ variable }) => variable), ...aliasTargets.values()];
  const previousNameOf = nameLookup(involved);
  const previous = planned.map(({ variable }) => describeVariable(variable, previousNameOf));
  for (const item of planned) {
    const { variable } = item;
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
  }
  // Read names again: a rename above changes the aliasName other variables report.
  const nameOf = nameLookup(involved);
  const results = planned.map(({ variable }, index) => ({
    previous: previous[index],
    ...describeVariable(variable, nameOf),
  }));
  return { updatedCount: results.length, results };
};

export const deleteVariables = async ({ params }: OperationInput<"delete_variables">) => {
  const toolName = "delete_variables";
  requireFigmaDesign(toolName);
  requireConfirm(params, toolName);
  const resolver = createVariableResolver(toolName);
  const { variables: refs = [], collection: collectionRef } = params;
  if (collectionRef !== undefined) {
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
