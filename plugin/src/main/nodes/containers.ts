import { applySolidPaint } from "../appearance/fills";
import { appendToParentIfProvided, positionNode } from "../figma/placement";
import type { OperationInput } from "../registry";

export const createFrame = async ({ params }: OperationInput) => {
  const frame = figma.createFrame();

  if (typeof params.name === "string") {
    frame.name = params.name;
  }

  const width = typeof params.width === "number" ? params.width : 100;
  const height = typeof params.height === "number" ? params.height : 100;
  frame.resize(width, height);

  if (typeof params.fillHex === "string") {
    const fillOpacity = typeof params.fillOpacity === "number" ? params.fillOpacity : undefined;
    applySolidPaint(frame, params.fillHex, fillOpacity);
  }

  await appendToParentIfProvided(frame, params.parentId);
  positionNode(frame, params.x, params.y);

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

export const createSection = async ({ params }: OperationInput) => {
  const section = figma.createSection();

  if (typeof params.name === "string") {
    section.name = params.name;
  }

  const width = typeof params.width === "number" ? params.width : 100;
  const height = typeof params.height === "number" ? params.height : 100;
  section.resize(Math.max(width, 0.01), Math.max(height, 0.01));

  if (typeof params.fillHex === "string") {
    const fillOpacity = typeof params.fillOpacity === "number" ? params.fillOpacity : undefined;
    applySolidPaint(section, params.fillHex, fillOpacity);
  }

  if (typeof params.sectionContentsHidden === "boolean") {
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
