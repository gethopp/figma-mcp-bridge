import { applySolidPaint } from "../appearance/fills";
import { appendToParentIfProvided, positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";

export const createShape = async ({ params }: OperationInput<"create_shape">) => {
  const shapeType = params.shapeType;
  let node: SceneNode;

  if (shapeType === "ELLIPSE") {
    node = figma.createEllipse();
  } else if (shapeType === "LINE") {
    node = figma.createLine();
  } else {
    node = figma.createRectangle();
  }

  if (params.name !== undefined) {
    node.name = params.name;
  }

  resizeNodeIfSupported(node, params.width, params.height);

  if (params.rotation !== undefined && "rotation" in node) {
    node.rotation = params.rotation;
  }

  if (params.fillHex !== undefined) {
    const fillOpacity = params.fillOpacity;
    applySolidPaint(node, params.fillHex, fillOpacity);
  }

  if (params.strokeHex !== undefined) {
    // Captured before the guard: every shape created above has `strokes`,
    // so TypeScript narrows `node` to `never` inside it.
    const shapeId = node.id;
    if (!("strokes" in node)) {
      throw new Error(`Node does not support strokes: ${shapeId}`);
    }
    const strokeOpacity = params.strokeOpacity;
    applySolidPaint(node, params.strokeHex, strokeOpacity, "stroke");
  }

  if ("strokeWeight" in node && params.strokeWeight !== undefined) {
    node.strokeWeight = params.strokeWeight;
  }

  if (params.cornerRadius !== undefined && "cornerRadius" in node) {
    node.cornerRadius = params.cornerRadius;
  }

  await appendToParentIfProvided(node, params.parentId);
  positionNode(node, params.x, params.y);

  return {
    nodeId: node.id,
    nodeName: node.name,
    shapeType,
    parentId: node.parent?.id,
    x: "x" in node ? node.x : undefined,
    y: "y" in node ? node.y : undefined,
    width: "width" in node ? node.width : undefined,
    height: "height" in node ? node.height : undefined,
  };
};
