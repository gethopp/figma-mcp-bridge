import { requireBuzz } from "../figma/editor";
import type { OperationInput } from "../registry";

export const getBuzzAssets = () => {
  requireBuzz("get_buzz_assets");
  const canvasView = figma.viewport.canvasView;
  return {
    canvasView,
    focusedNodeId:
      canvasView === "single-asset" ? (figma.currentPage.focusedNode?.id ?? null) : null,
    grid: figma.getCanvasGrid().map((row) =>
      row.map((node) => ({
        nodeId: node.id,
        name: node.name,
        width: node.width,
        height: node.height,
        assetType: figma.buzz.getBuzzAssetTypeForNode(node),
      }))
    ),
  };
};

export const findBuzzAsset = (toolName: string, nodeId: string) => {
  requireBuzz(toolName);
  for (const [rowIndex, row] of figma.getCanvasGrid().entries()) {
    const columnIndex = row.findIndex((node) => node.id === nodeId);
    if (columnIndex !== -1) return { node: row[columnIndex], rowIndex, columnIndex };
  }
};

const getAsset = (toolName: string, nodeId: string): SceneNode => {
  const asset = findBuzzAsset(toolName, nodeId);
  if (asset) return asset.node;
  throw new Error(
    `${toolName}: ${nodeId} is not a grid asset. Use get_buzz_assets to find an asset ID.`
  );
};

export const getBuzzAssetContent = ({ nodeIds }: OperationInput<"get_buzz_asset_content">) => {
  const asset = getAsset("get_buzz_asset_content", nodeIds[0]);
  return {
    nodeId: asset.id,
    text: figma.buzz.getTextContent(asset).map(({ node, value }) => ({
      nodeId: node?.id ?? null,
      value,
    })),
    media: figma.buzz.getMediaContent(asset).map(({ node, type, hash }) => ({
      nodeId: node?.id ?? null,
      type,
      hash,
    })),
  };
};

export const smartResizeBuzzAsset = ({
  nodeIds,
  params,
}: OperationInput<"smart_resize_buzz_asset">) => {
  const asset = getAsset("smart_resize_buzz_asset", nodeIds[0]);
  const previous = { width: asset.width, height: asset.height };
  figma.buzz.smartResize(asset, params.width, params.height);
  return { nodeId: asset.id, previous, width: asset.width, height: asset.height };
};
