import { serializeEffects } from "../appearance/effects";
import type { SerializedEffect } from "../appearance/effects";
import { serializePaints } from "../appearance/paints";
import type { SerializedPaint } from "../appearance/paints";
import {
  serializeComponentProperties,
  serializePropertyDefinitions,
} from "../components/serialize";
import type {
  SerializedComponentProperty,
  SerializedPropertyDefinition,
} from "../components/serialize";

type VariableRef = { id: string; name?: string };

/**
 * `SceneNode.boundVariables` holds one alias for plain node fields, an alias
 * per paint/effect/text range for `fills`, `strokes`, `effects` and text
 * fields, and a map of property name to alias for `componentProperties`.
 */
type SerializedBinding = VariableRef | VariableRef[] | Record<string, VariableRef>;

type SerializedVariableMode = { collection?: string; modeId: string; mode?: string };

// --- Serialized auto-layout ---
type SerializedAutoLayout = {
  direction: "HORIZONTAL" | "VERTICAL";
  gap: number;
  primaryAxisAlign: string;
  counterAxisAlign: string;
  primaryAxisSizing: string;
  counterAxisSizing: string;
  wrap?: string;
  counterAxisSpacing?: number;
};

// --- Serialized styles ---
type SerializedStyles = {
  opacity?: number;
  blendMode?: string;
  visible?: boolean;
  fills?: SerializedPaint[] | "mixed";
  fillStyleId?: string | "mixed";
  strokes?: SerializedPaint[] | "mixed";
  strokeStyleId?: string | "mixed";
  strokeWeight?: number | "mixed";
  strokeAlign?: string;
  dashPattern?: number[];
  effects?: SerializedEffect[];
  cornerRadius?: number | "mixed";
  cornerRadii?: {
    topLeft: number;
    topRight: number;
    bottomRight: number;
    bottomLeft: number;
  };
  cornerSmoothing?: number;
  autoLayout?: SerializedAutoLayout;
  padding?: { top: number; right: number; bottom: number; left: number };
  clipsContent?: boolean;
  rotation?: number;
  constraints?: { horizontal: string; vertical: string };
  textStyleId?: string | "mixed";
  effectStyleId?: string;
  gridStyleId?: string;
  boundVariables?: Record<string, SerializedBinding>;
  explicitVariableModes?: Record<string, SerializedVariableMode>;
  componentPropertyReferences?: Record<string, string>;
};

type SerializedBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type SerializedNode = {
  id: string;
  name: string;
  type: string;
  bounds?: SerializedBounds;
  characters?: string;
  styles?: SerializedStyles;
  description?: string;
  componentPropertyDefinitions?: Record<string, SerializedPropertyDefinition>;
  variantProperties?: Record<string, string>;
  mainComponentId?: string;
  componentProperties?: Record<string, SerializedComponentProperty>;
  children?: SerializedNode[];
  childCount?: number;
};

/** Variable and collection lookups, cached for one serialization request. */
export type SerializeContext = {
  variable(id: string): Promise<VariableRef>;
  collection(id: string): Promise<VariableCollection | null>;
};

const cached = <T>(load: (id: string) => Promise<T>): ((id: string) => Promise<T>) => {
  const cache = new Map<string, Promise<T>>();
  return (id) => {
    let result = cache.get(id);
    if (!result) {
      result = load(id);
      cache.set(id, result);
    }
    return result;
  };
};

export const createSerializeContext = (): SerializeContext => ({
  // Library variables that are not imported resolve to null; keep their id.
  variable: cached((id) =>
    figma.variables.getVariableByIdAsync(id).then(
      (variable): VariableRef => (variable ? { id, name: variable.name } : { id }),
      (): VariableRef => ({ id })
    )
  ),
  collection: cached((id) => figma.variables.getVariableCollectionByIdAsync(id).catch(() => null)),
});

const isVariableAlias = (value: unknown): value is VariableAlias =>
  typeof value === "object" && value !== null && "type" in value && value.type === "VARIABLE_ALIAS";

const serializeBinding = async (
  value: unknown,
  context: SerializeContext
): Promise<SerializedBinding | undefined> => {
  if (isVariableAlias(value)) return context.variable(value.id);
  if (Array.isArray(value)) {
    const aliases = value.filter(isVariableAlias);
    return aliases.length > 0
      ? Promise.all(aliases.map((alias) => context.variable(alias.id)))
      : undefined;
  }
  if (typeof value === "object" && value !== null) {
    const properties = Object.entries(value).filter((entry): entry is [string, VariableAlias] =>
      isVariableAlias(entry[1])
    );
    if (properties.length === 0) return undefined;
    return Object.fromEntries(
      await Promise.all(
        properties.map(async ([name, alias]) => [name, await context.variable(alias.id)] as const)
      )
    );
  }
  return undefined;
};

const serializeBoundVariables = async (
  node: SerializableNode,
  context: SerializeContext
): Promise<Record<string, SerializedBinding> | undefined> => {
  if (!("boundVariables" in node) || !node.boundVariables) return undefined;
  const entries = await Promise.all(
    Object.entries(node.boundVariables).map(
      async ([field, value]: [string, unknown]) =>
        [field, await serializeBinding(value, context)] as const
    )
  );
  const bound = entries.filter(
    (entry): entry is readonly [string, SerializedBinding] => entry[1] !== undefined
  );
  return bound.length > 0 ? Object.fromEntries(bound) : undefined;
};

const serializeExplicitModes = async (
  node: SerializableNode,
  context: SerializeContext
): Promise<Record<string, SerializedVariableMode> | undefined> => {
  if (!("explicitVariableModes" in node)) return undefined;
  const modes = Object.entries(node.explicitVariableModes);
  if (modes.length === 0) return undefined;
  return Object.fromEntries(
    await Promise.all(
      modes.map(async ([collectionId, modeId]) => {
        const collection = await context.collection(collectionId);
        const mode = collection?.modes.find((candidate) => candidate.modeId === modeId)?.name;
        return [collectionId, { collection: collection?.name, modeId, mode }] as const;
      })
    )
  );
};

/** Style links, variable bindings, modes and property references, emitted only when set. */
const serializeDesignSystemStyles = async (
  node: SerializableNode,
  context: SerializeContext
): Promise<SerializedStyles> => {
  const styles: SerializedStyles = {};
  if ("textStyleId" in node && node.textStyleId !== "") {
    styles.textStyleId = isMixed(node.textStyleId) ? "mixed" : node.textStyleId;
  }
  if ("effectStyleId" in node && node.effectStyleId !== "") {
    styles.effectStyleId = node.effectStyleId;
  }
  if ("gridStyleId" in node && node.gridStyleId !== "") {
    styles.gridStyleId = node.gridStyleId;
  }
  const boundVariables = await serializeBoundVariables(node, context);
  if (boundVariables) {
    styles.boundVariables = boundVariables;
  }
  const explicitVariableModes = await serializeExplicitModes(node, context);
  if (explicitVariableModes) {
    styles.explicitVariableModes = explicitVariableModes;
  }
  if ("componentPropertyReferences" in node && node.componentPropertyReferences) {
    const references = Object.entries(node.componentPropertyReferences).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    );
    if (references.length > 0) {
      styles.componentPropertyReferences = Object.fromEntries(references);
    }
  }
  return styles;
};

/**
 * Figma throws when reading `componentPropertyDefinitions` on a variant, so
 * variants only report their `variantProperties`; the set holds the definitions.
 */
const serializeComponentData = async (node: SerializableNode): Promise<Partial<SerializedNode>> => {
  switch (node.type) {
    case "COMPONENT_SET":
      return {
        description: node.description || undefined,
        componentPropertyDefinitions: serializePropertyDefinitions(
          node.componentPropertyDefinitions
        ),
      };
    case "COMPONENT": {
      const isVariant = node.parent?.type === "COMPONENT_SET";
      return {
        description: node.description || undefined,
        variantProperties: node.variantProperties ?? undefined,
        componentPropertyDefinitions: isVariant
          ? undefined
          : serializePropertyDefinitions(node.componentPropertyDefinitions),
      };
    }
    case "INSTANCE": {
      // `mainComponent` is write-only under `documentAccess: "dynamic-page"`.
      const mainComponent = await node.getMainComponentAsync();
      return {
        mainComponentId: mainComponent?.id,
        componentProperties: serializeComponentProperties(node.componentProperties),
      };
    }
    default:
      return {};
  }
};

const isMixed = (value: unknown): value is symbol => typeof value === "symbol";

const serializeLineHeight = (lineHeight: LineHeight | symbol) => {
  if (isMixed(lineHeight)) return "mixed";
  if ("value" in lineHeight) {
    return { value: lineHeight.value, unit: lineHeight.unit };
  }
  return { unit: lineHeight.unit };
};

const serializeLetterSpacing = (letterSpacing: LetterSpacing | symbol) => {
  if (isMixed(letterSpacing)) return "mixed";
  return { value: letterSpacing.value, unit: letterSpacing.unit };
};

const getBounds = (node: SerializableNode): SerializedBounds | undefined => {
  if ("x" in node && "y" in node && "width" in node && "height" in node) {
    return {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    };
  }
  return undefined;
};

const serializeText = (node: TextNode, base: SerializedNode) => {
  let fontFamily: string | undefined;
  let fontStyle: string | undefined;
  if (typeof node.fontName === "symbol") {
    fontFamily = "mixed";
    fontStyle = "mixed";
  } else if (node.fontName) {
    fontFamily = node.fontName.family;
    fontStyle = node.fontName.style;
  }
  return {
    ...base,
    characters: node.characters,
    styles: {
      ...base.styles,
      fontSize: isMixed(node.fontSize) ? "mixed" : node.fontSize,
      fontFamily,
      fontStyle,
      fontWeight: isMixed(node.fontWeight) ? "mixed" : node.fontWeight,
      textDecoration: isMixed(node.textDecoration) ? "mixed" : node.textDecoration,
      lineHeight: serializeLineHeight(node.lineHeight),
      letterSpacing: serializeLetterSpacing(node.letterSpacing),
      textAlignHorizontal: isMixed(node.textAlignHorizontal) ? "mixed" : node.textAlignHorizontal,
      textAlignVertical: isMixed(node.textAlignVertical) ? "mixed" : node.textAlignVertical,
      textAutoResize: node.textAutoResize,
    },
  };
};

const serializeStyles = (node: SerializableNode): SerializedStyles => {
  const styles: SerializedStyles = {};

  if ("opacity" in node) {
    styles.opacity = node.opacity as number;
  }
  if ("blendMode" in node) {
    styles.blendMode = node.blendMode as string;
  }
  if ("visible" in node) {
    styles.visible = node.visible;
  }

  if ("fills" in node) {
    styles.fills = serializePaints(node.fills);
  }
  if ("strokes" in node) {
    styles.strokes = serializePaints(node.strokes);
  }
  if ("fillStyleId" in node) {
    styles.fillStyleId = isMixed(node.fillStyleId) ? "mixed" : node.fillStyleId;
  }
  if ("strokeStyleId" in node) {
    styles.strokeStyleId = node.strokeStyleId;
  }
  if ("strokeWeight" in node) {
    styles.strokeWeight = isMixed(node.strokeWeight) ? "mixed" : (node.strokeWeight as number);
  }
  if ("strokeAlign" in node) {
    styles.strokeAlign = node.strokeAlign as string;
  }
  if ("dashPattern" in node) {
    const pattern = node.dashPattern as readonly number[];
    if (pattern.length > 0) {
      styles.dashPattern = [...pattern];
    }
  }

  if ("effects" in node) {
    const effects = node.effects as readonly Effect[];
    if (effects.length > 0) {
      styles.effects = serializeEffects(effects);
    }
  }

  if ("cornerRadius" in node) {
    styles.cornerRadius = isMixed(node.cornerRadius) ? "mixed" : (node.cornerRadius as number);
  }
  if ("topLeftRadius" in node) {
    const tl = node.topLeftRadius as number;
    const tr = node.topRightRadius as number;
    const br = node.bottomRightRadius as number;
    const bl = node.bottomLeftRadius as number;
    if (tl !== tr || tr !== br || br !== bl) {
      styles.cornerRadii = {
        topLeft: tl,
        topRight: tr,
        bottomRight: br,
        bottomLeft: bl,
      };
    }
  }
  if ("cornerSmoothing" in node) {
    const smoothing = node.cornerSmoothing as number;
    if (smoothing > 0) {
      styles.cornerSmoothing = smoothing;
    }
  }

  if ("layoutMode" in node) {
    const mode = node.layoutMode as string;
    if (mode !== "NONE") {
      styles.autoLayout = {
        direction: mode as "HORIZONTAL" | "VERTICAL",
        gap: (node as FrameNode).itemSpacing,
        primaryAxisAlign: (node as FrameNode).primaryAxisAlignItems as string,
        counterAxisAlign: (node as FrameNode).counterAxisAlignItems as string,
        primaryAxisSizing: (node as FrameNode).primaryAxisSizingMode as string,
        counterAxisSizing: (node as FrameNode).counterAxisSizingMode as string,
        wrap: "layoutWrap" in node ? (node.layoutWrap as string) : undefined,
        counterAxisSpacing:
          "counterAxisSpacing" in node ? (node.counterAxisSpacing as number) : undefined,
      };
    }
  }

  if ("paddingLeft" in node) {
    const top = node.paddingTop as number;
    const right = node.paddingRight as number;
    const bottom = node.paddingBottom as number;
    const left = node.paddingLeft as number;
    if (top > 0 || right > 0 || bottom > 0 || left > 0) {
      styles.padding = { top, right, bottom, left };
    }
  }

  if ("clipsContent" in node) {
    styles.clipsContent = node.clipsContent as boolean;
  }
  if ("rotation" in node) {
    const rotation = node.rotation as number;
    if (rotation !== 0) {
      styles.rotation = rotation;
    }
  }
  if ("constraints" in node) {
    const c = node.constraints as Constraints;
    styles.constraints = { horizontal: c.horizontal, vertical: c.vertical };
  }

  return styles;
};

/**
 * `serializeNode` is also called with the current page (get_document,
 * get_design_context), which shares the id/name/type/children surface it reads.
 * Every property beyond that is read behind an `in` check.
 */
export type SerializableNode = SceneNode | PageNode;

const serializeTree = async (
  node: SerializableNode,
  context: SerializeContext,
  remainingDepth: number
): Promise<SerializedNode> => {
  const base: SerializedNode = {
    id: node.id,
    name: node.name,
    type: node.type,
    bounds: getBounds(node),
    styles: { ...serializeStyles(node), ...(await serializeDesignSystemStyles(node, context)) },
    ...(await serializeComponentData(node)),
  };

  // Handle Figma TEXT nodes and FigJam STICKY / SHAPE_WITH_TEXT nodes (which
  // expose their label through a `.text` sublayer).
  if (node.type === "TEXT") {
    return serializeText(node, base);
  }
  if ((node.type === "STICKY" || node.type === "SHAPE_WITH_TEXT") && "text" in node) {
    try {
      const textNode = node.text;
      return {
        ...base,
        characters: textNode.characters,
      };
    } catch {
      // text sub-node may not be accessible
    }
  }

  if ("children" in node) {
    const visibleChildren = node.children.filter((child) => child.visible !== false);
    if (remainingDepth <= 0) {
      return { ...base, childCount: visibleChildren.length };
    }
    return {
      ...base,
      children: await Promise.all(
        visibleChildren.map((child) => serializeTree(child, context, remainingDepth - 1))
      ),
    };
  }

  return base;
};

export const serializeNode = (
  node: SerializableNode,
  context: SerializeContext = createSerializeContext()
): Promise<SerializedNode> => serializeTree(node, context, Infinity);

/**
 * Like `serializeNode`, but stops `maxDepth` levels below `node`, reporting how
 * many visible children were left out.
 */
export const serializeWithDepth = (
  node: SerializableNode,
  maxDepth: number,
  context: SerializeContext = createSerializeContext()
): Promise<SerializedNode> => serializeTree(node, context, maxDepth);
