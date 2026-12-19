import { requireFigmaDesign } from "../figma/editor";
import { getSceneNodeById } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const createComponentFromNode = async ({
  nodeIds,
  params,
}: OperationInput<"create_component_from_node">) => {
  requireFigmaDesign("create_component_from_node");
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for create_component_from_node");
  }

  const node = await getSceneNodeById(nodeId);
  // Restrictions documented on figma.createComponentFromNode, which otherwise
  // fails with a generic "Cannot create component from node".
  if (node.type === "COMPONENT" || node.type === "COMPONENT_SET") {
    throw new Error(`create_component_from_node: ${nodeId} is already a ${node.type}`);
  }
  for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
    if (
      ancestor.type === "COMPONENT" ||
      ancestor.type === "COMPONENT_SET" ||
      ancestor.type === "INSTANCE"
    ) {
      throw new Error(
        `create_component_from_node: ${nodeId} is inside a ${ancestor.type} (${ancestor.id}); move it out first`
      );
    }
  }

  const previousType = node.type;
  const component = figma.createComponentFromNode(node);
  if (params.name !== undefined) {
    component.name = params.name;
  }

  return {
    previousNodeId: nodeId,
    previousType,
    nodeId: component.id,
    nodeName: component.name,
    parentId: component.parent?.id,
    x: component.x,
    y: component.y,
    width: component.width,
    height: component.height,
  };
};
