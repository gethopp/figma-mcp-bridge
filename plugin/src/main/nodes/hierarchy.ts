import { getParentNodeById, getSceneNodeById, supportsChildren } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const reparentNodes = async ({ nodeIds, params }: OperationInput) => {
  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for reparent_nodes");
  }
  const parentId = params.parentId;
  if (typeof parentId !== "string") {
    throw new Error("parentId is required for reparent_nodes");
  }

  const parent = await getParentNodeById(parentId);
  const moved = [];

  for (const nodeId of nodeIds) {
    const node = await getSceneNodeById(nodeId);
    parent.appendChild(node);
    moved.push({
      nodeId: node.id,
      nodeName: node.name,
      parentId: node.parent?.id,
    });
  }

  return {
    movedCount: moved.length,
    moved,
  };
};

export const groupNodes = async ({ nodeIds, params }: OperationInput) => {
  if (nodeIds.length === 0) {
    throw new Error("nodeIds is required for group_nodes");
  }

  const nodes = await Promise.all(nodeIds.map((nodeId) => getSceneNodeById(nodeId)));

  let parent: BaseNode & ChildrenMixin;
  if (typeof params.parentId === "string") {
    parent = await getParentNodeById(params.parentId);
  } else {
    const parents = new Set(nodes.map((n) => n.parent?.id));
    if (parents.size !== 1 || parents.has(undefined)) {
      throw new Error(
        "group_nodes requires all nodes to share a parent, or pass parentId explicitly"
      );
    }
    const sharedParent = nodes[0].parent;
    if (!sharedParent || !supportsChildren(sharedParent)) {
      throw new Error("Shared parent does not support children");
    }
    parent = sharedParent;
  }

  const group = figma.group(nodes, parent);
  if (typeof params.name === "string") {
    group.name = params.name;
  }

  return {
    nodeId: group.id,
    nodeName: group.name,
    parentId: group.parent?.id,
    childIds: group.children.map((c) => c.id),
  };
};

export const ungroupNode = async ({ nodeIds }: OperationInput) => {
  const nodeId = nodeIds[0];
  if (!nodeId) {
    throw new Error("nodeIds is required for ungroup_node");
  }

  const node = await getSceneNodeById(nodeId);
  if (node.type !== "GROUP" && node.type !== "FRAME") {
    throw new Error(`ungroup_node only works on GROUP or FRAME nodes, got ${node.type}`);
  }

  const parentId = node.parent?.id;
  const orphans = figma.ungroup(node);

  return {
    parentId,
    orphanIds: orphans.map((o) => o.id),
  };
};
