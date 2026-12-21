import { getSceneNodeById } from "../figma/lookup";

export const jumpToNode = async (input: string) => {
  const id = input.trim().replace(/^(\d+)-(\d+)$/, "$1:$2");
  // Match createFigmaNodeIdSchema in server/src/schema.ts after normalizing link IDs.
  if (!/^(\d+:\d+|I\d+:\d+(;\d+:\d+)+)$/.test(id)) {
    throw new Error("Enter a node ID like 123:456, 123-456, or I12:34;56:78.");
  }

  const node = await getSceneNodeById(id);
  let page: BaseNode | null = node.parent;
  while (page && page.type !== "PAGE") {
    page = page.parent;
  }
  if (!page) throw new Error("Node has no page in this file.");

  if (page.id !== figma.currentPage.id) {
    await figma.setCurrentPageAsync(page);
  }
  page.selection = [node];
  figma.viewport.scrollAndZoomIntoView([node]);
};
