import { isSceneNode } from "../figma/lookup";
import type { OperationInput } from "../registry";

export const getScreenshot = async ({ nodeIds, params }: OperationInput) => {
  const format =
    params.format === "SVG" ||
    params.format === "PDF" ||
    params.format === "JPG" ||
    params.format === "PNG"
      ? params.format
      : "PNG";
  const scale = typeof params.scale === "number" ? params.scale : 2;
  const clip = params.clip === true;

  const targetNodes =
    nodeIds.length > 0
      ? (await Promise.all(nodeIds.map((id) => figma.getNodeByIdAsync(id)))).filter(isSceneNode)
      : [...figma.currentPage.selection];

  if (targetNodes.length === 0) {
    throw new Error("No nodes to export. Select nodes or provide nodeIds.");
  }

  const exports = await Promise.all(
    targetNodes.map(async (node) => {
      const commonSettings = clip ? { contentsOnly: true, useAbsoluteBounds: true } : {};
      const settings: ExportSettings =
        format === "SVG"
          ? { format: "SVG", ...commonSettings }
          : format === "PDF"
            ? { format: "PDF", ...commonSettings }
            : format === "JPG"
              ? {
                  format: "JPG",
                  constraint: { type: "SCALE", value: scale },
                  ...commonSettings,
                }
              : {
                  format: "PNG",
                  constraint: { type: "SCALE", value: scale },
                  ...commonSettings,
                };

      const bytes = await node.exportAsync(settings);
      const base64 = figma.base64Encode(bytes);
      return {
        nodeId: node.id,
        nodeName: node.name,
        format,
        base64,
        width: node.width,
        height: node.height,
      };
    })
  );

  return { exports };
};
