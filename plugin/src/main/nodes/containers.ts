import { applySolidPaint } from "../appearance/fills";
import { isBuzz, requireBuzz } from "../figma/editor";
import { appendToParentIfProvided, positionNode } from "../figma/placement";
import type { OperationInput } from "../registry";

export const createFrame = async ({ params }: OperationInput<"create_frame">) => {
  // Page-level frames need a grid slot to appear in Buzz asset view.
  // https://developers.figma.com/docs/plugins/working-in-buzz/
  const gridAsset =
    isBuzz() && (params.parentId === undefined || params.parentId === figma.currentPage.id);
  if (gridAsset) {
    requireBuzz("create_frame", "createFrame");
    if (params.x !== undefined || params.y !== undefined) {
      throw new Error(
        "create_frame: omit x and y for Buzz assets. The grid controls their position."
      );
    }
  }
  const frame = gridAsset ? figma.buzz.createFrame() : figma.createFrame();

  try {
    if (params.name !== undefined) frame.name = params.name;
    frame.resize(params.width ?? 100, params.height ?? 100);
    if (params.fillHex !== undefined) {
      applySolidPaint(frame, params.fillHex, params.fillOpacity);
    }
    if (!gridAsset) {
      await appendToParentIfProvided(frame, params.parentId);
      positionNode(frame, params.x, params.y);
    }
  } catch (error) {
    if (!frame.removed) frame.remove();
    throw error;
  }

  return {
    nodeId: frame.id,
    nodeName: frame.name,
    parentId: frame.parent?.id,
    x: frame.x,
    y: frame.y,
    width: frame.width,
    height: frame.height,
  };
};

export const createSection = async ({ params }: OperationInput<"create_section">) => {
  const section = figma.createSection();

  if (params.name !== undefined) {
    section.name = params.name;
  }

  const width = params.width ?? 100;
  const height = params.height ?? 100;
  section.resize(Math.max(width, 0.01), Math.max(height, 0.01));

  if (params.fillHex !== undefined) {
    const fillOpacity = params.fillOpacity;
    applySolidPaint(section, params.fillHex, fillOpacity);
  }

  if (params.sectionContentsHidden !== undefined) {
    section.sectionContentsHidden = params.sectionContentsHidden;
  }

  try {
    await appendToParentIfProvided(section, params.parentId);
  } catch (e) {
    section.remove();
    throw new Error(
      `Failed to append section to parent: ${e instanceof Error ? e.message : String(e)}`
    );
  }
  positionNode(section, params.x, params.y);

  return {
    nodeId: section.id,
    nodeName: section.name,
    parentId: section.parent?.id,
    x: section.x,
    y: section.y,
    width: section.width,
    height: section.height,
  };
};
