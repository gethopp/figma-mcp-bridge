import { expect, test } from "bun:test";
import { toolInputSchemas } from "../../../server/src/schema";
import { registry } from "./registry";
import type { Access } from "./registry";

/** Handled entirely by the MCP server, which exports through `get_screenshot`. */
const SERVER_ONLY_TOOLS = new Set(["save_screenshots"]);

const SESSION_TOOLS = new Set(["scroll_and_zoom_into_view", "set_selection"]);

const WRITE_TOOLS = new Set([
  "add_component_property",
  "align_to_grid",
  "apply_animation_style",
  "apply_effect_style",
  "apply_manual_keyframe_track",
  "apply_paint_style",
  "apply_text_style",
  "bind_variables",
  "clear_paints",
  "combine_as_variants",
  "create_component_from_node",
  "create_connector",
  "create_effect_style",
  "create_frame",
  "create_image",
  "create_instance",
  "create_page",
  "create_paint_style",
  "create_section",
  "create_shape",
  "create_shape_with_text",
  "create_sticky",
  "create_svg",
  "create_text",
  "create_text_style",
  "create_variable_collection",
  "create_variables",
  "create_variant_matrix",
  "delete_component_property",
  "delete_nodes",
  "delete_styles",
  "delete_variables",
  "distribute_horizontally",
  "distribute_vertically",
  "duplicate_nodes",
  "duplicate_with_offset",
  "edit_component_property",
  "fit_to_content",
  "group_nodes",
  "import_html_layers",
  "place_below",
  "place_right_of",
  "remove_animation_style",
  "remove_manual_keyframe_track",
  "reparent_nodes",
  "run_script",
  "set_auto_layout",
  "set_effects",
  "set_flow_starting_points",
  "set_gradient_fill",
  "set_image_fill",
  "set_instance_properties",
  "set_layout_sizing",
  "set_node_constraints",
  "set_node_properties",
  "set_node_visibility",
  "set_reactions",
  "set_solid_fill",
  "set_stroke_properties",
  "set_text_content",
  "set_text_properties",
  "set_timeline_duration",
  "set_variable_mode",
  "smart_resize_buzz_asset",
  "ungroup_node",
  "update_style",
  "update_variable_collection",
  "update_variables",
]);

const pluginTools = Object.keys(toolInputSchemas)
  .filter((name) => !SERVER_ONLY_TOOLS.has(name))
  .sort();

const expectedAccess = (name: string): Access =>
  WRITE_TOOLS.has(name) ? "write" : SESSION_TOOLS.has(name) ? "session" : "read";

test("the write and session lists only name server tools", () => {
  expect([...WRITE_TOOLS, ...SESSION_TOOLS].filter((name) => !pluginTools.includes(name))).toEqual(
    []
  );
});

test("registers exactly the plugin tools the server exposes", () => {
  expect(Object.keys(registry).sort()).toEqual(pluginTools);
});

test("operations keep their access classification", () => {
  const actual = Object.entries(registry).map(([name, operation]): [string, Access] => [
    name,
    operation.access,
  ]);
  expect(actual).toEqual(actual.map(([name]): [string, Access] => [name, expectedAccess(name)]));
});
