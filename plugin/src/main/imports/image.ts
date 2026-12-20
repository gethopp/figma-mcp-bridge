import { serializePaints } from "../appearance/paints";
import { runBatch } from "../batch";
import { getSceneNodeById } from "../figma/lookup";
import { appendToParentIfProvided, positionNode } from "../figma/placement";
import type { OperationInput } from "../registry";

const decodeBase64ToBytes = (base64: string): Uint8Array => {
  try {
    return figma.base64Decode(base64);
  } catch {
    throw new Error("Invalid base64 image payload");
  }
};

export const createImage = async ({ params }: OperationInput<"create_image">) => {
  const image = figma.createImage(decodeBase64ToBytes(params.imageBase64));
  const imageSize = await image.getSizeAsync();
  const node = figma.createRectangle();

  if (params.name !== undefined) {
    node.name = params.name;
  }

  const aspectRatio = imageSize.width / imageSize.height;
  const width =
    params.width !== undefined
      ? params.width
      : params.height !== undefined
        ? params.height * aspectRatio
        : imageSize.width;
  const height =
    params.height !== undefined
      ? params.height
      : params.width !== undefined
        ? params.width / aspectRatio
        : imageSize.height;

  node.resize(width, height);
  node.fills = [
    {
      type: "IMAGE",
      imageHash: image.hash,
      scaleMode: params.scaleMode ?? "FILL",
    },
  ];

  if (params.cornerRadius !== undefined) {
    node.cornerRadius = params.cornerRadius;
  }

  await appendToParentIfProvided(node, params.parentId);
  positionNode(node, params.x, params.y);

  return {
    nodeId: node.id,
    nodeName: node.name,
    parentId: node.parent?.id,
    x: node.x,
    y: node.y,
    width: node.width,
    height: node.height,
    imageHash: image.hash,
  };
};

export const setImageFill = async ({ nodeIds, params }: OperationInput<"set_image_fill">) => {
  const toolName = "set_image_fill";
  const scaleMode = params.scaleMode ?? "FILL";
  if (nodeIds.length === 0) {
    throw new Error(`nodeIds is required for ${toolName}`);
  }
  const image = figma.createImage(decodeBase64ToBytes(params.imageBase64));

  return runBatch(toolName, nodeIds, async (nodeId) => {
    const node = await getSceneNodeById(nodeId);
    if (!("fills" in node)) {
      throw new Error(`Node does not support fills: ${node.id} (${node.type})`);
    }
    const previousFills = serializePaints(node.fills, { includeHidden: true });
    node.fills = [{ type: "IMAGE", imageHash: image.hash, scaleMode }];
    const [applied] = typeof node.fills === "symbol" ? [] : node.fills;
    if (applied?.type !== "IMAGE" || applied.imageHash !== image.hash) {
      throw new Error(`Figma did not confirm the image fill on ${node.id}`);
    }
    return {
      nodeId: node.id,
      nodeName: node.name,
      previousFills,
      imageHash: image.hash,
      scaleMode,
      verified: true,
    };
  });
};
