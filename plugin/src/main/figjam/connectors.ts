import { applySolidPaint } from "../appearance/fills";
import { requireFigJamApi } from "../figma/editor";
import { appendToParentIfProvided } from "../figma/placement";
import type { OperationInput } from "../registry";

const anchorMagnet = (
  anchor: "top" | "bottom" | "left" | "right" | "auto" | undefined
): "NONE" | "AUTO" | "TOP" | "LEFT" | "BOTTOM" | "RIGHT" | "CENTER" => {
  if (anchor === "top") return "TOP";
  if (anchor === "bottom") return "BOTTOM";
  if (anchor === "left") return "LEFT";
  if (anchor === "right") return "RIGHT";
  return "AUTO";
};

export const createConnector = async ({ params }: OperationInput<"create_connector">) => {
  requireFigJamApi("create_connector", "createConnector", figma.createConnector);

  const connector = figma.createConnector();

  if (params.name !== undefined) {
    connector.name = params.name;
  }

  try {
    if (params.startNodeId !== undefined) {
      connector.connectorStart = {
        endpointNodeId: params.startNodeId,
        magnet: anchorMagnet(params.startAnchor),
      };
    } else if (params.startX !== undefined && params.startY !== undefined) {
      connector.connectorStart = {
        position: { x: params.startX, y: params.startY },
      };
    }

    if (params.endNodeId !== undefined) {
      connector.connectorEnd = {
        endpointNodeId: params.endNodeId,
        magnet: anchorMagnet(params.endAnchor),
      };
    } else if (params.endX !== undefined && params.endY !== undefined) {
      connector.connectorEnd = {
        position: { x: params.endX, y: params.endY },
      };
    }

    if (params.strokeWeight !== undefined) {
      connector.strokeWeight = params.strokeWeight;
    }
    if (params.strokeHex !== undefined) {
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
