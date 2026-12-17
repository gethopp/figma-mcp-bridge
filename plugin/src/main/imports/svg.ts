import { getParentNodeById } from "../figma/lookup";
import { positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";

export const createSvg = async ({ params }: OperationInput) => {
  if (typeof params.svgText !== "string" || params.svgText.trim().length === 0) {
    throw new Error("svgText is required for create_svg");
  }

  // Validate the destination before creating anything. createNodeFromSvg
  // immediately inserts a node on the current page, so resolving the
  // parent afterwards could leave an orphan behind when parentId is bad.
  const parent =
    typeof params.parentId === "string" ? await getParentNodeById(params.parentId) : undefined;

  const node = figma.createNodeFromSvg(params.svgText);
  try {
    if (typeof params.name === "string") {
      node.name = params.name;
    }

    resizeNodeIfSupported(node, params.width, params.height);
    parent?.appendChild(node);
    positionNode(node, params.x, params.y);
  } catch (error) {
    node.remove();
    throw error;
  }

  return {
    nodeId: node.id,
    nodeName: node.name,
    nodeType: node.type,
    parentId: node.parent?.id,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    childCount: node.children.length,
  };
};
