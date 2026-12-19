import { requireFigJamApi } from "../figma/editor";
import { appendToParentIfProvided, positionNode } from "../figma/placement";
import type { OperationInput } from "../registry";

export const createSticky = async ({ params }: OperationInput<"create_sticky">) => {
  requireFigJamApi("create_sticky", "createSticky", figma.createSticky);

  const sticky = figma.createSticky();

  if (params.name !== undefined) {
    sticky.name = params.name;
  }
  if (params.characters !== undefined) {
    try {
      const currentFont = sticky.text.fontName;
      if (typeof currentFont !== "symbol") {
        await figma.loadFontAsync(currentFont);
      }
      sticky.text.characters = params.characters;
    } catch (e) {
      sticky.remove();
      throw new Error(`Failed to set sticky text: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  if (params.isWideWidth !== undefined) {
    sticky.isWideWidth = params.isWideWidth;
  }

  try {
    await appendToParentIfProvided(sticky, params.parentId);
  } catch (e) {
    sticky.remove();
    throw new Error(
      `Failed to append sticky to parent: ${e instanceof Error ? e.message : String(e)}`
    );
  }
  positionNode(sticky, params.x, params.y);

  return {
    nodeId: sticky.id,
    nodeName: sticky.name,
    parentId: sticky.parent?.id,
    x: sticky.x,
    y: sticky.y,
    width: sticky.width,
    height: sticky.height,
  };
};
