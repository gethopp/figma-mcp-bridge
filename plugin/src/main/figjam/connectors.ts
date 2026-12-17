import { applySolidPaint } from "../appearance/fills";
import { requireFigJamApi } from "../figma/editor";
import { appendToParentIfProvided } from "../figma/placement";
import type { OperationInput } from "../registry";

const anchorMagnet = (
  anchor: unknown
): "NONE" | "AUTO" | "TOP" | "LEFT" | "BOTTOM" | "RIGHT" | "CENTER" => {
  if (anchor === "top") return "TOP";
  if (anchor === "bottom") return "BOTTOM";
  if (anchor === "left") return "LEFT";
  if (anchor === "right") return "RIGHT";
  return "AUTO";
};

export const createConnector = async ({ params }: OperationInput) => {
  requireFigJamApi("create_connector", "createConnector", figma.createConnector);

  const connector = figma.createConnector();

  if (typeof params.name === "string") {
    connector.name = params.name;
  }

  try {
    // Schema-level refines already require anchors to come with their
    // nodeId; this guard protects direct requests that skip them.
    if (typeof params.startNodeId === "string") {
      connector.connectorStart = {
        endpointNodeId: params.startNodeId,
        magnet: anchorMagnet(params.startAnchor),
      };
    } else if (params.startAnchor !== undefined) {
      throw new Error("startAnchor requires startNodeId");
    } else if (typeof params.startX === "number" && typeof params.startY === "number") {
      connector.connectorStart = {
        position: { x: params.startX, y: params.startY },
      };
    }

    if (typeof params.endNodeId === "string") {
      connector.connectorEnd = {
        endpointNodeId: params.endNodeId,
        magnet: anchorMagnet(params.endAnchor),
      };
    } else if (params.endAnchor !== undefined) {
      throw new Error("endAnchor requires endNodeId");
    } else if (typeof params.endX === "number" && typeof params.endY === "number") {
      connector.connectorEnd = {
        position: { x: params.endX, y: params.endY },
      };
    }

    if (typeof params.strokeWeight === "number") {
      connector.strokeWeight = params.strokeWeight;
    }
    if (typeof params.strokeHex === "string") {
      applySolidPaint(connector, params.strokeHex, undefined, "stroke");
    }

    await appendToParentIfProvided(connector, params.parentId);
  } catch (e) {
    connector.remove();
    throw new Error(`Failed to create connector: ${e instanceof Error ? e.message : String(e)}`);
  }

  return {
    nodeId: connector.id,
    nodeName: connector.name,
    parentId: connector.parent?.id,
  };
};
