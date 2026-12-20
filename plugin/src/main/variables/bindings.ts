import { runBatch } from "../batch";
import { requireFigmaDesign } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";
import { fontsInUse } from "../text/fonts";
import { createVariableResolver, resolveMode } from "./resolve";
import type { VariableResolver } from "./resolve";

type BindableType = Exclude<VariableResolvedDataType, "EASING" | "TIMING">;
type FieldSpec = { type: BindableType; scopes: readonly VariableScope[] };

const FLOAT = (...scopes: VariableScope[]): FieldSpec => ({ type: "FLOAT", scopes });

/** Every field `setBoundVariable` accepts on a node, with the variable type it needs. */
const NODE_FIELDS: Record<VariableBindableNodeField, FieldSpec> = {
  width: FLOAT("WIDTH_HEIGHT"),
  height: FLOAT("WIDTH_HEIGHT"),
  minWidth: FLOAT("WIDTH_HEIGHT"),
  maxWidth: FLOAT("WIDTH_HEIGHT"),
  minHeight: FLOAT("WIDTH_HEIGHT"),
  maxHeight: FLOAT("WIDTH_HEIGHT"),
  itemSpacing: FLOAT("GAP"),
  counterAxisSpacing: FLOAT("GAP"),
  gridRowGap: FLOAT("GAP"),
  gridColumnGap: FLOAT("GAP"),
  paddingTop: FLOAT("GAP"),
  paddingRight: FLOAT("GAP"),
  paddingBottom: FLOAT("GAP"),
  paddingLeft: FLOAT("GAP"),
  cornerRadius: FLOAT("CORNER_RADIUS"),
  topLeftRadius: FLOAT("CORNER_RADIUS"),
  topRightRadius: FLOAT("CORNER_RADIUS"),
  bottomLeftRadius: FLOAT("CORNER_RADIUS"),
  bottomRightRadius: FLOAT("CORNER_RADIUS"),
  strokeWeight: FLOAT("STROKE_FLOAT"),
  strokeTopWeight: FLOAT("STROKE_FLOAT"),
  strokeRightWeight: FLOAT("STROKE_FLOAT"),
  strokeBottomWeight: FLOAT("STROKE_FLOAT"),
  strokeLeftWeight: FLOAT("STROKE_FLOAT"),
  opacity: FLOAT("OPACITY"),
  visible: { type: "BOOLEAN", scopes: [] },
  characters: { type: "STRING", scopes: ["TEXT_CONTENT"] },
};

/** Typography fields, bound on whole TEXT nodes. */
const TEXT_FIELDS: Record<VariableBindableTextField, FieldSpec> = {
  fontFamily: { type: "STRING", scopes: ["FONT_FAMILY"] },
  fontStyle: { type: "STRING", scopes: ["FONT_STYLE"] },
  fontWeight: FLOAT("FONT_WEIGHT"),
  fontSize: FLOAT("FONT_SIZE"),
  lineHeight: FLOAT("LINE_HEIGHT"),
  letterSpacing: FLOAT("LETTER_SPACING"),
  paragraphSpacing: FLOAT("PARAGRAPH_SPACING"),
  paragraphIndent: FLOAT("PARAGRAPH_INDENT"),
};

const PAINT_FIELDS = {
  fills: { type: "COLOR", scopes: ["ALL_FILLS", "FRAME_FILL", "SHAPE_FILL", "TEXT_FILL"] },
  strokes: { type: "COLOR", scopes: ["STROKE_COLOR"] },
} satisfies Record<string, FieldSpec>;

type PaintField = keyof typeof PAINT_FIELDS;

const SHORTHANDS: Record<string, VariableBindableNodeField[]> = {
  padding: ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"],
  paddingX: ["paddingLeft", "paddingRight"],
  paddingY: ["paddingTop", "paddingBottom"],
};

type Field =
  | { kind: "node"; name: VariableBindableNodeField }
  | { kind: "text"; name: VariableBindableTextField }
  | { kind: "paint"; name: PaintField };

const isKeyOf = <T extends object>(table: T, key: string): key is Extract<keyof T, string> =>
  Object.prototype.hasOwnProperty.call(table, key);

export const BINDABLE_FIELDS = [
  ...Object.keys(NODE_FIELDS),
  ...Object.keys(TEXT_FIELDS),
  ...Object.keys(PAINT_FIELDS),
  ...Object.keys(SHORTHANDS),
];

/** Expands shorthands; throws for unknown field names. */
const parseFields = (name: string): Field[] => {
  if (isKeyOf(SHORTHANDS, name)) {
    return SHORTHANDS[name].map((field) => ({ kind: "node", name: field }));
  }
  if (isKeyOf(NODE_FIELDS, name)) return [{ kind: "node", name }];
  if (isKeyOf(TEXT_FIELDS, name)) return [{ kind: "text", name }];
  if (isKeyOf(PAINT_FIELDS, name)) return [{ kind: "paint", name }];
  throw new Error(
    `bind_variables: unknown field "${name}". Supported fields: ${BINDABLE_FIELDS.join(", ")}`
  );
};

const specOf = (field: Field): FieldSpec => {
  switch (field.kind) {
    case "node":
      return NODE_FIELDS[field.name];
    case "text":
      return TEXT_FIELDS[field.name];
    case "paint":
      return PAINT_FIELDS[field.name];
  }
};

type Binding = { field: Field; variable: Variable | null };
type VariableRef = { id: string; name?: string };

const refOf = async (alias: VariableAlias | undefined): Promise<VariableRef | null> => {
  if (!alias) return null;
  const variable = await figma.variables.getVariableByIdAsync(alias.id).catch(() => null);
  return variable ? { id: alias.id, name: variable.name } : { id: alias.id };
};

const readPaints = (node: SceneNode, field: PaintField): readonly Paint[] => {
  let paints: readonly Paint[] | PluginAPI["mixed"] | undefined;
  if (field === "fills" && "fills" in node) paints = node.fills;
  if (field === "strokes" && "strokes" in node) paints = node.strokes;
  if (paints === undefined) {
    throw new Error(`Node does not support ${field}: ${node.id} (${node.type})`);
  }
  if (typeof paints === "symbol") {
    throw new Error(`${field} are mixed across text ranges on ${node.id}; cannot bind them`);
  }
  return paints;
};

/** The alias currently bound to `field`. A cornerRadius binding is reported per corner. */
const readBinding = (node: SceneNode, field: Field, paintIndex: number) => {
  const bound = node.boundVariables ?? {};
  switch (field.kind) {
    case "node":
      return field.name === "cornerRadius"
        ? (bound.cornerRadius ?? bound.topLeftRadius)
        : bound[field.name];
    case "text":
      return bound[field.name]?.[0];
    case "paint": {
      const paint = readPaints(node, field.name)[paintIndex];
      return paint?.type === "SOLID" ? paint.boundVariables?.color : undefined;
    }
  }
};

const PADDING_FIELDS = new Set<string>([
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
]);
const GRID_FIELDS = new Set<string>(["gridRowGap", "gridColumnGap"]);

/**
 * Figma accepts gap and padding bindings on any frame-like node, but they only take effect
 * with the matching layout, so binding them elsewhere silently does nothing. itemSpacing and
 * counterAxisSpacing apply to horizontal or vertical auto layout, the latter only when it wraps:
 * https://developers.figma.com/docs/plugins/api/properties/nodes-counteraxisspacing/
 */
const requireLayoutFor = (node: SceneNode, field: Field) => {
  if (field.kind !== "node") return;
  const layoutMode = "layoutMode" in node ? node.layoutMode : "NONE";
  const target = `${node.id} (${node.type})`;
  const needsAutoLayout = () =>
    new Error(
      `${field.name} only applies to auto layout, and ${target} has none; add it with set_auto_layout first`
    );
  if (PADDING_FIELDS.has(field.name) && layoutMode === "NONE") {
    throw needsAutoLayout();
  }
  const isStack = layoutMode === "HORIZONTAL" || layoutMode === "VERTICAL";
  if ((field.name === "itemSpacing" || field.name === "counterAxisSpacing") && !isStack) {
    if (layoutMode === "NONE") throw needsAutoLayout();
    throw new Error(
      `${field.name} does not apply to grid auto layout on ${target}; bind gridRowGap or gridColumnGap instead`
    );
  }
  if (
    field.name === "counterAxisSpacing" &&
    !("layoutWrap" in node && node.layoutWrap === "WRAP")
  ) {
    throw new Error(
      `counterAxisSpacing only applies to wrapping auto layout, and ${target} does not wrap; set layoutWrap to WRAP with set_auto_layout first`
    );
  }
  if (GRID_FIELDS.has(field.name) && layoutMode !== "GRID") {
    throw new Error(
      `${field.name} only applies to grid auto layout, and ${node.id} (${node.type}) uses ${layoutMode}`
    );
  }
};

const requireSupport = (node: SceneNode, field: Field) => {
  if (field.kind === "text" || (field.kind === "node" && field.name === "characters")) {
    if (node.type !== "TEXT") {
      throw new Error(`${field.name} can only be bound on TEXT nodes: ${node.id} (${node.type})`);
    }
    return;
  }
  if (field.kind === "paint") {
    readPaints(node, field.name);
    return;
  }
  if (!(field.name in node)) {
    throw new Error(`Node does not support ${field.name}: ${node.id} (${node.type})`);
  }
};

const bindPaint = (
  node: SceneNode,
  field: PaintField,
  index: number,
  variable: Variable | null
) => {
  const paints = [...readPaints(node, field)];
  if (index > paints.length) {
    throw new Error(`paintIndex ${index} is past the end of ${field} on ${node.id}`);
  }
  const existing = paints[index];
  if (!existing && !variable) return;
  if (existing && existing.type !== "SOLID") {
    throw new Error(
      `${field}[${index}] on ${node.id} is a ${existing.type} paint; only solid paints can be bound (use clear_paints or set_solid_fill first)`
    );
  }
  // An empty slot gets a solid paint whose color the variable then overrides.
  const paint: SolidPaint = existing ?? { type: "SOLID", color: { r: 0, g: 0, b: 0 } };
  paints[index] = figma.variables.setBoundVariableForPaint(paint, "color", variable);
  if (field === "fills" && "fills" in node) node.fills = paints;
  if (field === "strokes" && "strokes" in node) node.strokes = paints;
};

const scopeWarning = (field: Field, variable: Variable | null): string | undefined => {
  if (!variable || variable.scopes.includes("ALL_SCOPES")) return undefined;
  const expected = specOf(field).scopes;
  if (expected.length === 0 || expected.some((scope) => variable.scopes.includes(scope))) {
    return undefined;
  }
  return `Variable "${variable.name}" is scoped to ${variable.scopes.join(", ") || "nothing"}, so Figma's picker will not offer it for ${field.name} (expected ${expected.join(" or ")}). The binding was still applied.`;
};

const fontKey = (font: FontName) => `${font.family}::${font.style}`;

const uniqueFonts = (fonts: FontName[]) => [
  ...new Map(fonts.map((font) => [fontKey(font), font])).values(),
];

/**
 * Loads the fonts the text uses now plus the fonts its fontFamily and fontStyle bindings move
 * it to, as Figma's "Binding a variable to a text node" example does before setBoundVariable:
 * https://developers.figma.com/docs/plugins/working-with-variables/ The variable's value is
 * resolved for this node, so its explicit modes and aliases count. Bindings apply one at a time,
 * so binding both fields passes through a mix such as the new family in the old style. That font
 * may not exist, so only the final fonts must load.
 */
const loadFontsForBindings = async (node: TextNode, bindings: Binding[]) => {
  const current = fontsInUse(node);
  let fonts = current;
  const passedThrough: FontName[] = [];
  for (const { field, variable } of bindings) {
    if (!variable || (field.name !== "fontFamily" && field.name !== "fontStyle")) continue;
    const { value } = variable.resolveForConsumer(node);
    if (typeof value !== "string") continue;
    fonts = fonts.map((font) =>
      field.name === "fontFamily" ? { ...font, family: value } : { ...font, style: value }
    );
    passedThrough.push(...fonts);
  }

  const currentKeys = new Set(current.map(fontKey));
  const destination = uniqueFonts(fonts).filter((font) => !currentKeys.has(fontKey(font)));
  const requiredKeys = new Set([...currentKeys, ...destination.map(fontKey)]);
  const intermediate = uniqueFonts(passedThrough).filter(
    (font) => !requiredKeys.has(fontKey(font))
  );
  await Promise.all([
    ...current.map((font) => figma.loadFontAsync(font)),
    ...destination.map((font) =>
      figma.loadFontAsync(font).catch(() => {
        throw new Error(
          `${node.id} would use font "${font.family} ${font.style}", which is not available in this file`
        );
      })
    ),
    ...intermediate.map((font) => figma.loadFontAsync(font).catch(() => undefined)),
  ]);
};

const bindOnNode = async (nodeId: string, bindings: Binding[], paintIndex: number) => {
  const node = await getSceneNodeById(nodeId);
  for (const { field, variable } of bindings) {
    requireSupport(node, field);
    if (variable) requireLayoutFor(node, field);
  }

  if (
    node.type === "TEXT" &&
    bindings.some(({ field }) => field.kind === "text" || field.name === "characters")
  ) {
    await loadFontsForBindings(node, bindings);
  }

  const results = [];
  for (const { field, variable } of bindings) {
    const previous = await refOf(readBinding(node, field, paintIndex));
    if (field.kind === "paint") {
      bindPaint(node, field.name, paintIndex, variable);
    } else {
      node.setBoundVariable(field.name, variable);
    }
    const bound = readBinding(node, field, paintIndex);
    if ((bound?.id ?? null) !== (variable?.id ?? null)) {
      throw new Error(`Figma did not confirm the ${field.name} binding on ${node.id}`);
    }
    results.push({
      field: field.name,
      ...(field.kind === "paint" ? { paintIndex } : {}),
      previous,
      variable: variable && { id: variable.id, name: variable.name },
    });
  }
  const warnings = bindings
    .map(({ field, variable }) => scopeWarning(field, variable))
    .filter((warning): warning is string => warning !== undefined);
  return {
    nodeId: node.id,
    nodeName: node.name,
    bindings: results,
    ...(warnings.length > 0 ? { warnings } : {}),
    verified: true,
  };
};

const resolveBindingRef = async (
  ref: string | null,
  resolver: VariableResolver
): Promise<Variable | null> => (ref === null ? null : resolver.variable(ref));

const requireVariableType = (
  toolName: string,
  variable: Variable | null,
  field: string,
  expected: BindableType,
  target: string
) => {
  if (variable && variable.resolvedType !== expected) {
    throw new Error(
      `${toolName}: cannot bind ${variable.resolvedType} variable "${variable.name}" to ${field} on ${target}; ${field} needs a ${expected} variable`
    );
  }
};

/** Resolves and type-checks `{ [typography field]: variable | null }` for a text style. */
export const resolveTextStyleBindings = async (
  toolName: string,
  bindings: Record<string, string | null>,
  resolver: VariableResolver
) => {
  const resolved: { field: VariableBindableTextField; variable: Variable | null }[] = [];
  for (const [name, ref] of Object.entries(bindings)) {
    if (!isKeyOf(TEXT_FIELDS, name)) {
      throw new Error(
        `${toolName}: text styles cannot bind "${name}". Supported fields: ${Object.keys(TEXT_FIELDS).join(", ")}`
      );
    }
    const variable = await resolveBindingRef(ref, resolver);
    requireVariableType(toolName, variable, name, TEXT_FIELDS[name].type, "a text style");
    resolved.push({ field: name, variable });
  }
  return resolved;
};

export const bindVariables = async ({ nodeIds, params }: OperationInput<"bind_variables">) => {
  const toolName = "bind_variables";
  requireFigmaDesign(toolName);
  const paintIndex = params.paintIndex ?? 0;

  // Resolve and type-check every binding before any node changes.
  const resolver = createVariableResolver(toolName);
  const resolved: Binding[] = [];
  for (const [name, ref] of Object.entries(params.bindings)) {
    const variable = await resolveBindingRef(ref, resolver);
    for (const field of parseFields(name)) {
      requireVariableType(toolName, variable, field.name, specOf(field).type, nodeIds.join(", "));
      resolved.push({ field, variable });
    }
  }

  return runBatch(toolName, nodeIds, (nodeId) => bindOnNode(nodeId, resolved, paintIndex));
};

export const setVariableMode = async ({ nodeIds, params }: OperationInput<"set_variable_mode">) => {
  const toolName = "set_variable_mode";
  requireFigmaDesign(toolName);
  const collection = await createVariableResolver(toolName).collection(params.collection);
  const mode = params.mode === null ? null : resolveMode(collection, params.mode, toolName);
  const modeName = (modeId: string | undefined) =>
    modeId === undefined
      ? null
      : {
          modeId,
          name: collection.modes.find((candidate) => candidate.modeId === modeId)?.name,
        };

  return runBatch(toolName, nodeIds, async (nodeId) => {
    const node = await figma.getNodeByIdAsync(nodeId);
    if (!node) throw new Error(`Node not found: ${nodeId}`);
    if (!("setExplicitVariableModeForCollection" in node)) {
      throw new Error(`Node does not support variable modes: ${node.id} (${node.type})`);
    }
    const previous = modeName(node.explicitVariableModes[collection.id]);
    if (mode) {
      node.setExplicitVariableModeForCollection(collection, mode.modeId);
    } else {
      node.clearExplicitVariableModeForCollection(collection);
    }
    const applied = node.explicitVariableModes[collection.id];
    if (applied !== mode?.modeId) {
      throw new Error(`Figma did not confirm the ${collection.name} mode on ${node.id}`);
    }
    return {
      nodeId: node.id,
      nodeName: node.name,
      collectionId: collection.id,
      collectionName: collection.name,
      previousMode: previous,
      mode,
      verified: true,
    };
  });
};
