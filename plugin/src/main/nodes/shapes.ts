import { applySolidPaint } from "../appearance/fills";
import { appendToParentIfProvided, positionNode, resizeNodeIfSupported } from "../figma/placement";
import type { OperationInput } from "../registry";

export const createShape = async ({ params }: OperationInput) => {
  const shapeType = params.shapeType;
  let node: SceneNode;

  if (shapeType === "ELLIPSE") {
    node = figma.createEllipse();
  } else if (shapeType === "LINE") {
    node = figma.createLine();
  } else {
    node = figma.createRectangle();
  }

  if (typeof params.name === "string") {
    node.name = params.name;
  }

  resizeNodeIfSupported(node, params.width, params.height);

  if (typeof params.rotation === "number" && "rotation" in node) {
    node.rotation = params.rotation;
  }

  if (shapeType === "LINE" && typeof params.fillHex === "string") {
    throw new Error("LINE shapes do not support fillHex — use strokeHex instead");
  }

  if (typeof params.fillHex === "string") {
    const fillOpacity = typeof params.fillOpacity === "number" ? params.fillOpacity : undefined;
    applySolidPaint(node, params.fillHex, fillOpacity);
  }

  if (shapeType === "LINE" && typeof params.strokeHex !== "string") {
    throw new Error(
      "LINE shapes require strokeHex (lines have no fill, so without a stroke they are invisible)"
    );
  }

  if (typeof params.strokeHex === "string") {
    // Captured before the guard: every shape created above has `strokes`,
    // so TypeScript narrows `node` to `never` inside it.
    const shapeId = node.id;
    if (!("strokes" in node)) {
      throw new Error(`Node does not support strokes: ${shapeId}`);
    }
    const strokeOpacity =
      typeof params.strokeOpacity === "number" ? params.strokeOpacity : undefined;
    applySolidPaint(node, params.strokeHex, strokeOpacity, "stroke");
  }

  if ("strokeWeight" in node && typeof params.strokeWeight === "number") {
    node.strokeWeight = params.strokeWeight;
  }

  if (typeof params.cornerRadius === "number" && "cornerRadius" in node) {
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
