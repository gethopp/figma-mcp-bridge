import { afterEach, describe, expect, test } from "bun:test";
import { dispatch } from "./dispatch";

const WRITE_REQUEST_TYPES = [
  "set_node_visibility",
  "set_text_content",
  "set_text_properties",
  "set_node_properties",
  "set_node_constraints",
  "apply_paint_style",
  "set_solid_fill",
  "set_gradient_fill",
  "set_effects",
  "set_stroke_properties",
  "set_auto_layout",
  "create_page",
  "create_frame",
  "create_text",
  "create_shape",
  "create_image",
  "create_svg",
  "create_sticky",
  "create_connector",
  "create_section",
  "create_shape_with_text",
  "import_html_layers",
  "duplicate_nodes",
  "duplicate_with_offset",
  "fit_to_content",
  "distribute_horizontally",
  "distribute_vertically",
  "align_to_grid",
  "place_below",
  "place_right_of",
  "reparent_nodes",
  "group_nodes",
  "ungroup_node",
  "delete_nodes",
  "run_script",
  "set_reactions",
  "apply_animation_style",
  "remove_animation_style",
  "apply_manual_keyframe_track",
  "remove_manual_keyframe_track",
  "set_timeline_duration",
  "create_component_from_node",
  "combine_as_variants",
];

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

  test("blocks all 43 document writes in Dev Mode before running them", async () => {
    installFigma("dev");
    expect(WRITE_REQUEST_TYPES).toHaveLength(43);
    for (const type of WRITE_REQUEST_TYPES) {
      expect(await dispatch({ type, requestId: type })).toEqual({
        type,
        requestId: type,
        error: `${type} requires the plugin to be opened in Figma's design editor (Dev Mode is read-only). Switch to the design editor and re-run.`,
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
