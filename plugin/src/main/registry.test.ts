import { expect, test } from "bun:test";
import { toolInputSchemas } from "../../../server/src/schema";
import { registry } from "./registry";
import type { Access } from "./registry";

/** Handled entirely by the MCP server, which exports through `get_screenshot`. */
const SERVER_ONLY_TOOLS = new Set(["save_screenshots"]);

const SESSION_TOOLS = new Set(["scroll_and_zoom_into_view", "set_selection"]);

const WRITE_TOOLS = new Set([
  "align_to_grid",
  "apply_animation_style",
  "apply_manual_keyframe_track",
  "apply_paint_style",
  "combine_as_variants",
  "create_component_from_node",
  "create_connector",
  "create_frame",
  "create_image",
  "create_page",
  "create_section",
  "create_shape",
  "create_shape_with_text",
  "create_sticky",
  "create_svg",
  "create_text",
  "delete_nodes",
  "distribute_horizontally",
  "distribute_vertically",
  "duplicate_nodes",
  "duplicate_with_offset",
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
  "set_gradient_fill",
  "set_node_constraints",
  "set_node_properties",
  "set_node_visibility",
  "set_reactions",
  "set_solid_fill",
  "set_stroke_properties",
  "set_text_content",
  "set_text_properties",
  "set_timeline_duration",
  "ungroup_node",
]);

const pluginTools = Object.keys(toolInputSchemas)
  .filter((name) => !SERVER_ONLY_TOOLS.has(name))
  .sort();

const expectedAccess = (name: string): Access =>
  WRITE_TOOLS.has(name) ? "write" : SESSION_TOOLS.has(name) ? "session" : "read";

test("the server exposes 58 plugin tools, 43 of them writes", () => {
  expect(pluginTools).toHaveLength(58);
  expect(pluginTools.filter((name) => expectedAccess(name) === "write")).toHaveLength(43);
  expect([...WRITE_TOOLS, ...SESSION_TOOLS].every((name) => pluginTools.includes(name))).toBe(true);
});

test("every registered operation is a server tool", () => {
  for (const name of Object.keys(registry)) {
    expect(pluginTools).toContain(name);
  }
});

test("operations keep their access classification", () => {
  const actual = Object.entries(registry).map(([name, operation]): [string, Access] => [
    name,
    operation.access,
  ]);
  expect(actual).toEqual(actual.map(([name]): [string, Access] => [name, expectedAccess(name)]));
});
