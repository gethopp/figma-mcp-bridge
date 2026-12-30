import { afterEach, describe, expect, test } from "bun:test";
import { dispatch } from "./dispatch";
import { registry } from "./registry";

const writeOperations = Object.entries(registry)
  .filter(([, operation]) => operation.access === "write")
  .map(([name]) => name);

const page = { id: "0:1", name: "Page 1", selection: [] as unknown[] };
const frame = { id: "1:2", name: "Card", type: "FRAME" };

const installFigma = (editorType: string) =>
  Object.assign(globalThis, {
    figma: {
      editorType,
      root: { name: "Design file", children: [page] },
      currentPage: page,
      getNodeByIdAsync: async (id: string) => (id === frame.id ? frame : null),
      variables: {
        getLocalVariableCollectionsAsync: async () => [],
        getVariableByIdAsync: async () => null,
      },
    },
  });

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
  page.selection = [];
});

describe("request dispatch", () => {
  test("rejects unknown request types", async () => {
    installFigma("figma");
    expect(await dispatch({ type: "nope", requestId: "r1" })).toEqual({
      type: "nope",
      requestId: "r1",
      error: "Unknown request type: nope",
    });
  });

  test("does not treat inherited object keys as operations", async () => {
    installFigma("figma");
    expect(await dispatch({ type: "toString", requestId: "r0" })).toMatchObject({
      error: "Unknown request type: toString",
    });
  });

  test("blocks every document write in Dev Mode before running it", async () => {
    installFigma("dev");
    expect(writeOperations.length).toBeGreaterThan(0);
    for (const type of writeOperations) {
      expect(await dispatch({ type, requestId: type })).toEqual({
        type,
        requestId: type,
        error: `${type} requires the plugin to be opened in Figma's design editor (Dev Mode is read-only). Switch to the design editor and re-run.`,
      });
    }
  });

  test("rejects malformed nodeIds or params before running", async () => {
    installFigma("figma");
    for (const request of [
      { nodeIds: [1], params: {} },
      { nodeIds: [], params: [] },
    ]) {
      expect(await dispatch({ type: "get_node", requestId: "r8", ...request })).toMatchObject({
        error: "get_node: malformed request (nodeIds must be strings, params an object)",
      });
    }
  });

  test("dispatches shared and Buzz reads with the standard request envelope", async () => {
    installFigma("buzz");
    Object.assign(figma, {
      viewport: { canvasView: "grid" },
      getCanvasGrid: () => [],
      buzz: { getBuzzAssetTypeForNode: () => null },
    });
    expect(await dispatch({ type: "get_metadata", requestId: "metadata" })).toMatchObject({
      data: { editorType: "buzz" },
    });
    expect(await dispatch({ type: "get_buzz_assets", requestId: "assets" })).toMatchObject({
      data: { grid: [] },
    });
  });

  test("rejects unsupported Buzz operations before calling the host", async () => {
    installFigma("buzz");
    for (const type of ["create_page", "get_prototype_connections", "get_motion_styles"]) {
      expect(await dispatch({ type, requestId: type })).toMatchObject({
        error: expect.stringContaining("not available in Figma Buzz"),
      });
    }
  });

  test("allows reads in Dev Mode", async () => {
    installFigma("dev");
    expect(await dispatch({ type: "get_metadata", requestId: "r2" })).toEqual({
      type: "get_metadata",
      requestId: "r2",
      data: {
        editorType: "dev",
        fileName: "Design file",
        currentPageId: "0:1",
        currentPageName: "Page 1",
        pageCount: 1,
        pages: [{ id: "0:1", name: "Page 1" }],
      },
    });
    expect(await dispatch({ type: "get_variable_defs", requestId: "r7" })).toEqual({
      type: "get_variable_defs",
      requestId: "r7",
      data: { collections: [] },
    });
  });

  test("allows selection changes in Dev Mode", async () => {
    installFigma("dev");
    const response = await dispatch({
      type: "set_selection",
      requestId: "r3",
      nodeIds: [frame.id],
    });
    expect(response).toEqual({
      type: "set_selection",
      requestId: "r3",
      data: { selectedCount: 1, selectedIds: [frame.id] },
    });
    expect(page.selection).toEqual([frame]);
  });

  test("returns handler errors in the response envelope", async () => {
    installFigma("figma");
    expect(await dispatch({ type: "get_node", requestId: "r4" })).toEqual({
      type: "get_node",
      requestId: "r4",
      error: "nodeIds is required for get_node",
    });
    expect(
      await dispatch({
        type: "set_selection",
        requestId: "r5",
        nodeIds: ["9:9"],
      })
    ).toEqual({ type: "set_selection", requestId: "r5", error: "Node not found: 9:9" });
  });

  test("stringifies non-Error failures", async () => {
    installFigma("figma");
    expect(
      await dispatch({
        type: "run_script",
        requestId: "r6",
        params: { code: 'throw "boom";' },
      })
    ).toEqual({ type: "run_script", requestId: "r6", error: "boom" });
  });
});
