import { getSceneNodeById } from "../figma/lookup";

export const jumpToNode = async (input: string) => {
  const id = input.trim();
  if (!/^\d+[:-]\d+$/.test(id)) {
    throw new Error("Enter a node ID like 123:456 or 123-456.");
  }

  const node = await getSceneNodeById(id.replace("-", ":"));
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
