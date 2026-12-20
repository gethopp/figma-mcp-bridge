import type { OperationInput } from "../registry";

export const getMetadata = () => ({
  editorType: figma.editorType,
  fileName: figma.root.name,
  currentPageId: figma.currentPage.id,
  currentPageName: figma.currentPage.name,
  pageCount: figma.root.children.length,
  pages: figma.root.children.map((page) => ({
    id: page.id,
    name: page.name,
  })),
});

export const createPage = async ({ params }: OperationInput<"create_page">) => {
  const page = figma.createPage();

  if (params.name !== undefined) {
    page.name = params.name;
  }

  // The document is loaded with `documentAccess: "dynamic-page"`, so the
  // page must be switched with the async setter — assigning
  // `figma.currentPage` directly throws there.
  if (params.setAsCurrent === true) {
    await figma.setCurrentPageAsync(page);
  }

  return {
    pageId: page.id,
    pageName: page.name,
    index: figma.root.children.indexOf(page),
    isCurrentPage: figma.currentPage.id === page.id,
  };
};
