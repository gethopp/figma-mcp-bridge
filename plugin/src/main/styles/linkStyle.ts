import { runBatch } from "../batch";
import { requireFigmaDesign } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";
import { loadFontsForText } from "../text/fonts";
import { createStyleResolver } from "./resolve";
import type { LocalStyle, LocalStyleType } from "./resolve";

export type LinkTarget = "fill" | "stroke" | "text" | "effect";

type StyleSlot = {
  read: () => string | PluginAPI["mixed"];
  write: (styleId: string) => Promise<void>;
};

const styleSlot = async (node: SceneNode, style: LocalStyle, target: LinkTarget) => {
  switch (target) {
    case "fill":
      if ("setFillStyleIdAsync" in node && "fillStyleId" in node) {
        return {
          read: () => node.fillStyleId,
          write: (styleId) => node.setFillStyleIdAsync(styleId),
        } satisfies StyleSlot;
      }
      break;
    case "stroke":
      if ("setStrokeStyleIdAsync" in node && "strokeStyleId" in node) {
        return {
          read: () => node.strokeStyleId,
          write: (styleId) => node.setStrokeStyleIdAsync(styleId),
        } satisfies StyleSlot;
      }
      break;
    case "effect":
      if ("setEffectStyleIdAsync" in node && "effectStyleId" in node) {
        return {
          read: () => node.effectStyleId,
          write: (styleId) => node.setEffectStyleIdAsync(styleId),
        } satisfies StyleSlot;
      }
      break;
    case "text":
      if (node.type !== "TEXT") {
        throw new Error(`Text styles can only be applied to TEXT nodes: ${node.id} (${node.type})`);
      }
      // Figma needs both the node's current fonts and the style's font loaded.
      await loadFontsForText(node);
      if (style.type === "TEXT") await figma.loadFontAsync(style.fontName);
      return {
        read: () => node.textStyleId,
        write: (styleId) => node.setTextStyleIdAsync(styleId),
      } satisfies StyleSlot;
  }
  throw new Error(`Node does not support ${target} styles: ${node.id} (${node.type})`);
};

const linkStyle = async (nodeId: string, style: LocalStyle, target: LinkTarget) => {
  const node = await getSceneNodeById(nodeId);
  const slot = await styleSlot(node, style, target);
  const read = () => {
    const styleId = slot.read();
    return typeof styleId === "symbol" ? "mixed" : styleId;
  };

  const previousStyleId = read();
  await slot.write(style.id);
  const linkedStyleId = read();
  if (linkedStyleId !== style.id) {
    throw new Error(`Figma did not confirm the ${target} style link on ${node.id}`);
  }
  return {
    nodeId: node.id,
    nodeName: node.name,
    target,
    styleId: style.id,
    styleName: style.name,
    previousStyleId,
    linkedStyleId,
    verified: true,
  };
};

/** Links one local style (by id or name) to every node, reporting per-node failures. */
export const applyLocalStyle = async <
  K extends "apply_paint_style" | "apply_text_style" | "apply_effect_style",
>(
  toolName: K,
  { nodeIds, params }: OperationInput<K>,
  type: LocalStyleType,
  target: LinkTarget
) => {
  requireFigmaDesign(toolName);
  if (nodeIds.length === 0) {
    throw new Error(`nodeIds is required for ${toolName}`);
  }
  const style = await createStyleResolver(toolName)(params.styleId, type);
  return runBatch(toolName, nodeIds, (nodeId) => linkStyle(nodeId, style, target));
};

export const applyTextStyle = (input: OperationInput<"apply_text_style">) =>
  applyLocalStyle("apply_text_style", input, "TEXT", "text");

export const applyEffectStyle = (input: OperationInput<"apply_effect_style">) =>
  applyLocalStyle("apply_effect_style", input, "EFFECT", "effect");
