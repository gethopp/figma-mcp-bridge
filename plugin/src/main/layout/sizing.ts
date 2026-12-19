import { runBatch } from "../batch";
import { isFigJam } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

type LayoutSizing = "FIXED" | "HUG" | "FILL";

const SIZINGS: readonly LayoutSizing[] = ["FIXED", "HUG", "FILL"];

const isLayoutSizing = (value: unknown): value is LayoutSizing =>
  SIZINGS.some((sizing) => sizing === value);

const readSizing = (value: unknown, axis: string): LayoutSizing | undefined => {
  if (value === undefined) return undefined;
  if (!isLayoutSizing(value)) {
    throw new Error(`set_layout_sizing: ${axis} must be FIXED, HUG or FILL`);
  }
  return value;
};

const isAutoLayout = (node: BaseNode | null) =>
  node !== null && "layoutMode" in node && node.layoutMode !== "NONE";

/**
 * Figma only allows HUG on auto-layout frames and text, and FILL on children of an
 * auto-layout frame that are not absolutely positioned; it otherwise throws a generic error.
 */
const requireSizing = (node: SceneNode, sizing: LayoutSizing | undefined, axis: string) => {
  if (sizing === "HUG" && node.type !== "TEXT" && !isAutoLayout(node)) {
    throw new Error(
      `${axis} HUG needs an auto-layout frame or a text node; ${node.id} is a ${node.type} without auto-layout (use set_auto_layout first)`
    );
  }
  if (sizing === "FILL") {
    if (!isAutoLayout(node.parent)) {
      throw new Error(
        `${axis} FILL needs an auto-layout parent; the parent of ${node.id} has none`
      );
    }
    if ("layoutPositioning" in node && node.layoutPositioning === "ABSOLUTE") {
      throw new Error(`${axis} FILL does not apply to absolutely positioned ${node.id}`);
    }
  }
};

export const setLayoutSizing = async ({ nodeIds, params }: OperationInput) => {
  const toolName = "set_layout_sizing";
  if (isFigJam()) {
    throw new Error(`${toolName} is not available in FigJam`);
  }
  const horizontal = readSizing(params.horizontal, "horizontal");
  const vertical = readSizing(params.vertical, "vertical");
  if (horizontal === undefined && vertical === undefined) {
    throw new Error(`${toolName}: pass horizontal, vertical or both`);
  }

  return runBatch(toolName, nodeIds, async (nodeId) => {
    const node = await getSceneNodeById(nodeId);
    if (!("layoutSizingHorizontal" in node)) {
      throw new Error(`Node does not support layout sizing: ${node.id} (${node.type})`);
    }
    requireSizing(node, horizontal, "horizontal");
    requireSizing(node, vertical, "vertical");

    const previous = {
      horizontal: node.layoutSizingHorizontal,
      vertical: node.layoutSizingVertical,
    };
    if (horizontal) node.layoutSizingHorizontal = horizontal;
    if (vertical) node.layoutSizingVertical = vertical;
    const applied = {
      horizontal: node.layoutSizingHorizontal,
      vertical: node.layoutSizingVertical,
    };
    if (
      (horizontal && applied.horizontal !== horizontal) ||
      (vertical && applied.vertical !== vertical)
    ) {
      throw new Error(`Figma did not confirm the layout sizing on ${node.id}`);
    }
    return {
      nodeId: node.id,
      nodeName: node.name,
      previous,
      applied,
      width: node.width,
      height: node.height,
      verified: true,
    };
  });
};
