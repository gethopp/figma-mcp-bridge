import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import { mkdir, open, readFile, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import path from "node:path";
import { useAgent } from "request-filtering-agent";
import type { z } from "zod";
import type { Node } from "./node.js";
import type { PluginParamsMap } from "./schema.js";
import {
  createFrameInput,
  createImageInput,
  createSvgInput,
  createPageInput,
  importHtmlLayersInput,
  createShapeShape,
  createTextShape,
  createShapeInput,
  createShapeWithTextInput,
  createShapeWithTextShape,
  createSectionShape,
  createTextInput,
  setNodePropertiesShape,
  setNodeConstraintsShape,
  setNodeConstraintsInput,
  applyPaintStyleShape,
  applyPaintStyleInput,
  setGradientFillInput,
  setSolidFillInput,
  setSolidFillShape,
  setTextContentShape,
  setEffectsShape,
  setEffectsInput,
  setStrokePropertiesInput,
  setAutoLayoutInput,
  setSelectionInput,
  scrollAndZoomIntoViewInput,
  groupNodesInput,
  ungroupNodeInput,
  setTextPropertiesShape,
  setTextPropertiesInput,
  createConnectorBase,
  fitToContentInput,
  distributeInput,
  alignToGridInput,
  placeBelowInput,
  placeRightOfInput,
  duplicateWithOffsetInput,
  MAX_SVG_BYTES,
  MAX_VARIABLE_BATCH,
  updateVariableCollectionShape,
  createVariablesInput,
  updateVariablesInput,
  deleteVariablesShape,
  bindVariablesShape,
  setVariableModeShape,
  createPaintStyleShape,
  createTextStyleShape,
  createEffectStyleShape,
  updateStyleShape,
  applyStyleShape,
  addComponentPropertyInput,
  editComponentPropertyShape,
  deleteComponentPropertyInput,
  createInstanceInput,
  setInstancePropertiesShape,
  createVariantMatrixInput,
  setFlowStartingPointsInput,
  setLayoutSizingShape,
  clearPaintsShape,
  setImageFillShape,
  toolInputSchemas,
} from "./schema.js";
import type { BridgeResponse } from "./types.js";
import { Follower } from "./follower.js";

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const MAX_IMAGE_REDIRECTS = 5;

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

export type ExportFormat = "PNG" | "SVG" | "JPG" | "PDF";

/** `run_script` executes arbitrary code in the user's file, so it stays off unless explicitly enabled. */
export function isRunScriptEnabled(): boolean {
  return process.env.FIGMA_BRIDGE_ENABLE_RUN_SCRIPT === "1";
}

export interface ScreenshotSender {
  sendWithParams(
    requestType: "get_screenshot",
    nodeIds: string[],
    params: PluginParamsMap["get_screenshot"]
  ): Promise<BridgeResponse>;
}

interface ScreenshotExport {
  nodeId: string;
  nodeName: string;
  format: ExportFormat;
  base64: string;
  width: number;
  height: number;
}

interface SaveScreenshotItemInput {
  nodeId: string;
  outputPath: string;
  overwrite?: boolean;
  format?: ExportFormat;
  scale?: number;
  clip?: boolean;
}

interface SaveScreenshotItemResult {
  index: number;
  nodeId: string;
  nodeName?: string;
  outputPath: string;
  format?: ExportFormat;
  width?: number;
  height?: number;
  bytesWritten?: number;
  success: boolean;
  error?: string;
}

/**
 * Registers all Figma bridge tools on the given MCP server.
 * @param server - The MCP server instance.
 * @param node - The node coordinator for leader/follower routing.
 * @param port - The port used for follower-to-leader HTTP calls.
 */
export function registerTools(server: McpServer, node: Node, port: number): void {
  server.tool(
    "list_files",
    "List all connected files across Figma Design, Dev Mode, FigJam and Buzz. Returns fileKey and fileName for each. Use the fileKey to target a specific file in other tools.",
    async (): Promise<ToolResult> => {
      try {
        let files = node.listConnectedFiles();
        if (files === undefined) {
          // Follower: fetch via RPC from leader
          const follower = new Follower(`http://localhost:${port}`);
          files = await follower.listConnectedFiles();
        }
        return {
          content: [{ type: "text", text: JSON.stringify(files) }],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
          isError: true,
        };
      }
    }
  );

  server.tool(
    "get_document",
    "Get the current page document tree. For a Buzz grid summary use get_buzz_assets. When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_document.shape,
    async ({ fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("get_document", undefined, fileKey));
    }
  );

  server.tool(
    "get_selection",
    "Get the currently selected nodes in Figma/FigJam. When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_selection.shape,
    async ({ fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("get_selection", undefined, fileKey));
    }
  );

  server.tool(
    "get_buzz_assets",
    "Read the current Buzz grid in row order, including asset IDs, names, types, sizes, view, focused ID and canSmartResize. Check this flag before copying for resize. Figma Buzz only.",
    toolInputSchemas.get_buzz_assets.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.get_buzz_assets, args);
      if (!parsed.success) return parsed.error;
      return renderResponse(() => node.send("get_buzz_assets", undefined, parsed.data.fileKey));
    }
  );

  server.tool(
    "get_buzz_asset_content",
    "Read text values and media types, hashes and layer IDs for one grid asset from get_buzz_assets. Figma Buzz only.",
    toolInputSchemas.get_buzz_asset_content.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.get_buzz_asset_content, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey } = parsed.data;
      return renderResponse(() => node.send("get_buzz_asset_content", [nodeId], fileKey));
    }
  );

  server.tool(
    "smart_resize_buzz_asset",
    "Resize one grid asset in place with Buzz smart resize. Pass its nodeId and positive width and height in pixels. Returns previous and resulting dimensions. Figma Buzz only.",
    toolInputSchemas.smart_resize_buzz_asset.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.smart_resize_buzz_asset, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("smart_resize_buzz_asset", [nodeId], params, fileKey)
      );
    }
  );

  server.tool(
    "get_layout_tree",
    "Read absolute node transforms and layout bounds for a capture root. Separate screenshot calls are non-atomic.",
    toolInputSchemas.get_layout_tree.shape,
    async ({ rootId, maxNodes, fileKey }): Promise<ToolResult> =>
      renderResponse(() => node.sendWithParams("get_layout_tree", [rootId], { maxNodes }, fileKey))
  );

  server.tool(
    "get_node",
    "Get a specific node by ID. Accepts top-level IDs like '4029:12345' and instance-child IDs like 'I12740:17806;12740:17793'. Never use hyphens. Pass includePrototype: true to also get the prototype interactions on the node and its descendants. When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_node.shape,
    async ({ nodeId, fileKey, ...params }): Promise<ToolResult> => {
      return renderResponse(() => node.sendWithParams("get_node", [nodeId], params, fileKey));
    }
  );

  server.tool(
    "get_prototype_connections",
    "Read-only. List the prototype interactions on a node and all its descendants, including instance sublayers. Each reaction is Figma's own trigger and actions (navigate/swap/overlay/scroll-to/change-to, back, close, URL, set variable/mode, conditional blocks, media), with each destination resolved to its name, screen, and page, and variables and modes resolved to names. Also returns the page's flow starting points. Not available in FigJam or Buzz. When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_prototype_connections.shape,
    async ({ nodeId, fileKey, ...params }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams(
          "get_prototype_connections",
          nodeId ? [nodeId] : undefined,
          params,
          fileKey
        )
      );
    }
  );

  server.tool(
    "trace_prototype_flow",
    "Read-only. Follow prototype navigation breadth-first from a screen: returns the screens reached (with depth and the node that reached them) and every interaction edge with its source node, trigger, action, enclosing conditional branches, and destination screen. Screens reached again are marked as revisits; unresolvable destinations are listed. Not available in FigJam or Buzz. When multiple files are connected, specify fileKey.",
    toolInputSchemas.trace_prototype_flow.shape,
    async ({ nodeId, fileKey, ...params }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("trace_prototype_flow", [nodeId], params, fileKey)
      );
    }
  );

  server.tool(
    "get_styles",
    "Get all local styles in the document. When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_styles.shape,
    async ({ fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("get_styles", undefined, fileKey));
    }
  );

  server.tool(
    "get_metadata",
    "Get the editor type (figma, dev, figjam or buzz), file name, pages and current page info. When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_metadata.shape,
    async ({ fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("get_metadata", undefined, fileKey));
    }
  );

  server.tool(
    "get_design_context",
    "Get the design context for the current selection or page. Returns a summarized tree structure optimized for understanding the current design context. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_design_context.shape,
    async ({ depth, fileKey }): Promise<ToolResult> => {
      const params: PluginParamsMap["get_design_context"] = {};
      if (depth !== undefined && depth > 0) {
        params.depth = depth;
      }
      return renderResponse(() =>
        node.sendWithParams("get_design_context", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "get_variable_defs",
    "Get all local variable definitions including variable collections, modes, and variable values. Variables are Figma's system for design tokens (colors, numbers, strings, booleans). When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_variable_defs.shape,
    async ({ fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("get_variable_defs", undefined, fileKey));
    }
  );

  server.tool(
    "get_screenshot",
    "Export a screenshot of the selected nodes or specific nodes by nodeId or nodeIds. Returns base64-encoded image data; width/height are the node's size, not the image's. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_screenshot.shape,
    async ({ nodeId, nodeIds, format, scale, clip, fileKey }): Promise<ToolResult> => {
      const params: PluginParamsMap["get_screenshot"] = {};
      if (format) params.format = format;
      if (scale !== undefined && scale > 0) params.scale = scale;
      if (clip !== undefined) params.clip = clip;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : undefined);
      return renderResponse(() => node.sendWithParams("get_screenshot", ids, params, fileKey));
    }
  );

  server.tool(
    "set_node_visibility",
    "Show or hide specific Figma nodes. Returns previous visibility for each node so you can restore them after. Useful for isolating a single layer before exporting: hide all siblings, export the frame, then restore visibility.",
    toolInputSchemas.set_node_visibility.shape,
    async ({ items, fileKey }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("set_node_visibility", undefined, { items }, fileKey)
      );
    }
  );

  server.tool(
    "set_text_content",
    "Update the contents of a text node. Works on TEXT nodes plus FigJam STICKY and SHAPE_WITH_TEXT nodes (their text sublayer). The plugin loads the node's fonts before applying the new text. Accepts either text or characters. When multiple files are connected, specify fileKey.",
    setTextContentShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_text_content, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, text, fileKey } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("set_text_content", [nodeId], { text }, fileKey)
      );
    }
  );

  server.tool(
    "set_text_properties",
    "Patch common text properties such as font family/style, size, line height, letter spacing, and fill color, plus alignment, auto-resize, and bounds on TEXT nodes. Also targets FigJam STICKY and SHAPE_WITH_TEXT text sublayers (alignment/auto-resize are TEXT-only). When multiple files are connected, specify fileKey.",
    setTextPropertiesShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(setTextPropertiesInput, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...properties } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("set_text_properties", [nodeId], properties, fileKey)
      );
    }
  );

  server.tool(
    "set_node_properties",
    "Patch common node properties such as name, position, size, visibility, opacity, and corner radius. Accepts either a single nodeId or a nodeIds array to apply the same changes to multiple nodes in one call. Only supported properties for the target node type may be changed. Use set_solid_fill or set_gradient_fill to change paints. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    setNodePropertiesShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_node_properties, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...properties } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() =>
        node.sendWithParams("set_node_properties", ids, properties, fileKey)
      );
    }
  );

  server.tool(
    "set_node_constraints",
    "Set native Figma horizontal and/or vertical constraints on layers inside frames, components, or instances. Values: MIN, MAX, CENTER, STRETCH, SCALE. Rejects incompatible Auto Layout children (unless absolute positioned) and FigJam nodes. Accepts nodeId or nodeIds, preserves the unspecified axis, and returns previous and applied constraints.",
    setNodeConstraintsShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(setNodeConstraintsInput, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...properties } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() =>
        node.sendWithParams("set_node_constraints", ids, properties, fileKey)
      );
    }
  );

  server.tool(
    "apply_paint_style",
    "Link an existing local Figma Paint Style to fills or strokes, preserving native style association. Supports nodeId or nodeIds; validates compatible nodes and returns verified style IDs with per-node errors for batches. Available in Figma Design, not FigJam or Dev Mode.",
    applyPaintStyleShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(applyPaintStyleInput, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...params } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() => node.sendWithParams("apply_paint_style", ids, params, fileKey));
    }
  );

  server.tool(
    "create_component_from_node",
    "Convert an existing frame (or other eligible node) into a Figma Component in place, keeping its children, position, and size. The node ID changes, so use the returned nodeId afterwards. Rejects nodes that are already components or component sets, or that sit inside a component, component set, or instance. Use before combine_as_variants. Available in Figma Design, not FigJam or Dev Mode.",
    toolInputSchemas.create_component_from_node.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_component_from_node, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_component_from_node", [nodeId], params, fileKey)
      );
    }
  );

  server.tool(
    "combine_as_variants",
    "Combine two or more Components into one Component Set (native Figma Variants). Each input must be a COMPONENT not already in a set; convert frames first with create_component_from_node. Component names like 'State=Hover' become variant properties. Figma stacks the variants at (0,0), so this tool lays them out in a row, a column, or a GRID (columns per row, default the number of values of the first property) with the given gap and resizes the set to fit. Returns the set ID and each variant's ID and position. Available in Figma Design, not FigJam or Dev Mode.",
    toolInputSchemas.combine_as_variants.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.combine_as_variants, args);
      if (!parsed.success) return parsed.error;
      const { nodeIds, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("combine_as_variants", nodeIds, params, fileKey)
      );
    }
  );

  server.tool(
    "create_variant_matrix",
    "Build a full variant matrix from one standalone Component: pass axes such as { Type: ['Primary','Secondary'], State: ['Default','Hover','Disabled'] }. The component becomes the first variant, every other combination starts as a copy of it, and the set is laid out as a grid (first property across, the rest down). Up to 100 combinations. Returns the set and each variant's ID, properties and position so you can restyle them. Available in Figma Design, not FigJam or Dev Mode.",
    createVariantMatrixInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(createVariantMatrixInput, args);
      if (!parsed.success) return parsed.error;
      const { componentId, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_variant_matrix", [componentId], params, fileKey)
      );
    }
  );

  server.tool(
    "add_component_property",
    "Add a TEXT, BOOLEAN, INSTANCE_SWAP or VARIANT property to a Component or Component Set, and optionally bind it to layers inside (bindTo): TEXT drives a text layer's characters, BOOLEAN its visibility, INSTANCE_SWAP which component a nested instance shows. For an INSTANCE_SWAP icon, the icon must be an INSTANCE, not loose vectors: before converting the parent, turn the icon into its own component (create_svg, then create_component_from_node outside any component) and place it with create_instance using parentId. Variants of a set are rejected; pass the set. Returns the property key (e.g. 'Label#12:3') and the bound layers. Available in Figma Design, not FigJam or Dev Mode.",
    addComponentPropertyInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(addComponentPropertyInput, args);
      if (!parsed.success) return parsed.error;
      const { componentId, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("add_component_property", [componentId], params, fileKey)
      );
    }
  );

  server.tool(
    "edit_component_property",
    "Rename a component property or change its default value or INSTANCE_SWAP preferred values. Reference the property by display name or full key. Figma does not allow changing a VARIANT property's default this way (it is the top-left variant). Returns the previous and new definition. Available in Figma Design, not FigJam or Dev Mode.",
    editComponentPropertyShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.edit_component_property, args);
      if (!parsed.success) return parsed.error;
      const { componentId, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("edit_component_property", [componentId], params, fileKey)
      );
    }
  );

  server.tool(
    "delete_component_property",
    "Delete a TEXT, BOOLEAN or INSTANCE_SWAP property from a Component or Component Set; layers bound to it keep their current values. VARIANT properties cannot be deleted this way. Requires confirm: true. Available in Figma Design, not FigJam or Dev Mode.",
    deleteComponentPropertyInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(deleteComponentPropertyInput, args);
      if (!parsed.success) return parsed.error;
      const { componentId, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("delete_component_property", [componentId], params, fileKey)
      );
    }
  );

  server.tool(
    "create_instance",
    "Place an instance of a local Component. For a Component Set, pass variant (e.g. { State: 'Hover' }) or get its default variant. Optionally set component property values, parent, position and name. Returns the instance ID, its main component, size and resolved properties. Available in Figma Design, not FigJam or Dev Mode.",
    createInstanceInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(createInstanceInput, args);
      if (!parsed.success) return parsed.error;
      const { componentId, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_instance", [componentId], params, fileKey)
      );
    }
  );

  server.tool(
    "set_instance_properties",
    "Set component property values on one or more instances: variant values, text, booleans, or instance swaps (component id). Properties are matched by display name or full key. Returns previous and applied properties per instance, with per-node errors for batches. Available in Figma Design, not FigJam or Dev Mode.",
    setInstancePropertiesShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_instance_properties, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...params } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() =>
        node.sendWithParams("set_instance_properties", ids, params, fileKey)
      );
    }
  );

  server.tool(
    "create_variable_collection",
    "Create a local variable collection with named modes, e.g. 'Theme' with ['Light', 'Dark']. The first mode is the default. Returns the collection and mode IDs. Available in Figma Design, not FigJam or Dev Mode.",
    toolInputSchemas.create_variable_collection.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_variable_collection, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_variable_collection", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "update_variable_collection",
    "Rename a local variable collection, rename its modes, add modes, or remove modes (with their values; one mode must remain). Removing modes requires confirm: true. Removals run before additions, so a mode can be replaced at the plan's mode limit. Collections and modes are referenced by name or ID. Returns the previous and updated collection. Available in Figma Design, not FigJam or Dev Mode.",
    updateVariableCollectionShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.update_variable_collection, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("update_variable_collection", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "create_variables",
    `Create up to ${MAX_VARIABLE_BATCH} COLOR, FLOAT, STRING or BOOLEAN variables in one local collection. Give values per mode (valuesByMode, keyed by mode name) and/or one value for all modes; { alias: 'name' } references another variable, including ones created earlier in the same call. Optional scopes, description and hiddenFromPublishing. Everything is validated before anything is created. Available in Figma Design, not FigJam or Dev Mode.`,
    createVariablesInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(createVariablesInput, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_variables", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "update_variables",
    `Update up to ${MAX_VARIABLE_BATCH} local variables, referenced by ID or name: rename, change values per mode or as aliases, scopes, description or hiddenFromPublishing. Returns the previous and updated variable. Available in Figma Design, not FigJam or Dev Mode.`,
    updateVariablesInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(updateVariablesInput, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("update_variables", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "delete_variables",
    "Delete local variables by ID or name, or a whole collection with every variable in it. Nodes bound to deleted variables keep their last resolved values. Requires confirm: true. Available in Figma Design, not FigJam or Dev Mode.",
    deleteVariablesShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.delete_variables, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("delete_variables", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "bind_variables",
    "Bind local variables to node fields: sizes, gaps, padding (padding / paddingX / paddingY shorthands), corner radii, stroke weights, opacity, visibility, text content and typography, and the color of a solid fill or stroke. Pass null to unbind. Padding needs auto layout on the node; itemSpacing needs horizontal or vertical auto layout, counterAxisSpacing also needs layoutWrap WRAP, and grid gaps (gridRowGap, gridColumnGap) need a grid. fontFamily and fontStyle bindings fail if the font the variable resolves to is not available. Rejects type mismatches and warns when the variable's scopes exclude the field. Supports nodeId or nodeIds with per-node errors; returns previous bindings and verifies each one. Available in Figma Design, not FigJam or Dev Mode.",
    bindVariablesShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.bind_variables, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...params } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() => node.sendWithParams("bind_variables", ids, params, fileKey));
    }
  );

  server.tool(
    "set_variable_mode",
    "Pin a variable collection's mode (e.g. Theme = Dark) on frames, sections or pages, so they and their children resolve that mode's values; pass mode: null to inherit from the parent again. Supports nodeId or nodeIds with per-node errors. Available in Figma Design, not FigJam or Dev Mode.",
    setVariableModeShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_variable_mode, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...params } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() => node.sendWithParams("set_variable_mode", ids, params, fileKey));
    }
  );

  server.tool(
    "create_paint_style",
    "Create a local Paint Style with one solid or gradient paint. Colors can be fixed hex values or bound to COLOR variables; linear gradients accept a CSS-style angle. Style names must be unique. Available in Figma Design, not FigJam or Dev Mode.",
    createPaintStyleShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_paint_style, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_paint_style", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "create_text_style",
    "Create a local Text Style: font family, style and size, plus optional line height, letter spacing, case, decoration, paragraph spacing, and typography fields bound to variables. If the exact font style is missing, a close match of the same family is used and reported as fontFallback. Available in Figma Design, not FigJam or Dev Mode.",
    createTextStyleShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_text_style, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_text_style", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "create_effect_style",
    "Create a local Effect Style from shadows and blurs, using the same effect shape as set_effects. Available in Figma Design, not FigJam or Dev Mode.",
    createEffectStyleShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_effect_style, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_effect_style", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "update_style",
    "Update a local paint, text or effect style by ID or name: rename, change the description, or change the values that style type supports (solid/gradient, typography fields and bindings, effects). Nodes linked to the style update with it. Returns the previous and updated style. Available in Figma Design, not FigJam or Dev Mode.",
    updateStyleShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.update_style, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("update_style", undefined, params, fileKey));
    }
  );

  server.tool(
    "delete_styles",
    "Delete local styles by ID or name. Linked nodes keep the style's values but lose the link. Requires confirm: true. Available in Figma Design, not FigJam or Dev Mode.",
    toolInputSchemas.delete_styles.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.delete_styles, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("delete_styles", undefined, params, fileKey));
    }
  );

  server.tool(
    "apply_text_style",
    "Link a local Text Style (ID or name) to TEXT nodes, preserving the native style association. Supports nodeId or nodeIds; non-text nodes are reported as per-node errors. Available in Figma Design, not FigJam or Dev Mode.",
    applyStyleShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.apply_text_style, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...params } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() => node.sendWithParams("apply_text_style", ids, params, fileKey));
    }
  );

  server.tool(
    "apply_effect_style",
    "Link a local Effect Style (ID or name) to nodes that support effects, preserving the native style association. Supports nodeId or nodeIds with per-node errors. Available in Figma Design, not FigJam or Dev Mode.",
    applyStyleShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.apply_effect_style, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...params } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() => node.sendWithParams("apply_effect_style", ids, params, fileKey));
    }
  );

  server.tool(
    "set_flow_starting_points",
    "Replace a page's prototype flow starting points with the given list of { nodeId, name }; pass [] to remove them all. Each frame must sit at the top level of the page or inside sections only. Returns the previous and new flows. Available in Figma Design, not FigJam or Dev Mode.",
    setFlowStartingPointsInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(setFlowStartingPointsInput, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("set_flow_starting_points", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "set_solid_fill",
    "Replace a node's fill (or stroke) with a single solid paint. Provide a hex color and optional paint opacity — fillHex/fillOpacity are accepted as aliases. Use set_gradient_fill for gradient paints.",
    setSolidFillShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(setSolidFillInput, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("set_solid_fill", [nodeId], params, fileKey));
    }
  );

  server.tool(
    "set_gradient_fill",
    "Replace a node's fill (or stroke) with a gradient paint. Provide ordered stops (position 0..1, hex color, optional alpha) and an optional 2x3 gradientTransform matching Figma's gradientTransform format. Useful for setting linear/radial/angular/diamond gradients programmatically.",
    setGradientFillInput.shape,
    async ({ nodeId, fileKey, ...params }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("set_gradient_fill", [nodeId], params, fileKey)
      );
    }
  );

  server.tool(
    "set_effects",
    "Replace a node's effects list (drop/inner shadows, layer/background blurs). Pass an empty array to clear all effects. Each entry mirrors the shape returned by get_node's `effects` field.",
    setEffectsShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(setEffectsInput, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("set_effects", [nodeId], params, fileKey));
    }
  );

  server.tool(
    "set_stroke_properties",
    "Patch stroke geometry properties: weight, per-side weights (frames, components, instances, rectangles), align, dash pattern, cap, join. Use set_solid_fill/set_gradient_fill with target='stroke' to set the paint itself.",
    setStrokePropertiesInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_stroke_properties, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("set_stroke_properties", [nodeId], params, fileKey)
      );
    }
  );

  server.tool(
    "set_auto_layout",
    "Configure auto-layout on a frame: direction, gap, padding, alignment, sizing modes, wrap. Set layoutMode='NONE' to disable auto-layout on the frame. Not supported on SECTION nodes (Figma's API has no section auto-layout).",
    setAutoLayoutInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_auto_layout, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("set_auto_layout", [nodeId], params, fileKey)
      );
    }
  );

  server.tool(
    "set_layout_sizing",
    "Set horizontal and/or vertical sizing to FIXED, HUG or FILL. HUG works on auto-layout frames and text; FILL works on children of auto-layout frames that are not absolutely positioned. Supports nodeId or nodeIds; returns previous and applied sizing plus the resulting size, with per-node errors. Not available in FigJam or Dev Mode.",
    setLayoutSizingShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_layout_sizing, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...params } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() => node.sendWithParams("set_layout_sizing", ids, params, fileKey));
    }
  );

  server.tool(
    "clear_paints",
    "Remove every fill (target='fill', default) or stroke (target='stroke') from one or more nodes, also unlinking any paint style. Returns the previous paints per node so they can be restored. Works in Figma Design and FigJam, not Dev Mode.",
    clearPaintsShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.clear_paints, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, fileKey, ...params } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      return renderResponse(() => node.sendWithParams("clear_paints", ids, params, fileKey));
    }
  );

  server.tool(
    "create_page",
    "Create a new page in the Figma document, optionally naming it and switching the editor to it. In Buzz use create_frame instead. Returns the new page's ID, which can be passed as parentId to create_frame / create_text / create_shape / create_image to author content on that page. When multiple files are connected, specify fileKey.",
    createPageInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_page, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("create_page", undefined, params, fileKey));
    }
  );

  server.tool(
    "create_frame",
    "Create a new frame, optionally inside a specified parent. You can set name, size, position, and a solid fill. In Buzz always pass fileKey and omit x/y for top-level frames to append a grid asset. Pass an asset ID as parentId for nested frames. When multiple files are connected, specify fileKey.",
    createFrameInput.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_frame, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("create_frame", undefined, params, fileKey));
    }
  );

  server.tool(
    "create_section",
    "Create a new section — a named container with its own background, resizable independently of its contents. Works in Figma and FigJam. When multiple files are connected, specify fileKey.",
    createSectionShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_section, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_section", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "create_text",
    "Create a new text node, optionally inside a specified parent. You can set its content, font, size, alignment, color, position, and bounds. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    createTextShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(createTextInput, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("create_text", undefined, params, fileKey));
    }
  );

  server.tool(
    "create_shape",
    "Create a rectangle, ellipse, or line, optionally inside a specified parent. You can set its size, position, rotation, fill, and stroke. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    createShapeShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(createShapeInput, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("create_shape", undefined, params, fileKey));
    }
  );

  server.tool(
    "create_shape_with_text",
    "Create a FigJam shape that carries its own text label (SHAPE_WITH_TEXT), e.g. ROUNDED_RECTANGLE, DIAMOND, or ENG_DATABASE. You can set its shape type, text (and text fill via textFillHex), fill, stroke, position, and size. Only available in FigJam. When multiple files are connected, specify fileKey.",
    createShapeWithTextShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(createShapeWithTextInput, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_shape_with_text", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "create_image",
    "Create an image-backed rectangle from a local file path, remote URL, or data URI. You can set its parent, position, size, corner radius, and fit mode. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    createImageInput.shape,
    async ({ source, fileKey, ...params }): Promise<ToolResult> => {
      try {
        const imageBase64 = await loadImageSourceAsBase64(source, process.cwd());
        return await renderResponse(() =>
          node.sendWithParams("create_image", undefined, { ...params, imageBase64 }, fileKey)
        );
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
          isError: true,
        };
      }
    }
  );

  server.tool(
    "set_image_fill",
    "Replace the fills of existing nodes with an image from a local file path (inside the MCP server working directory), remote URL, or data URI, using FILL, FIT, CROP or TILE scaling. Supports nodeId or nodeIds; the image is uploaded once and per-node errors are reported. Returns the previous fills and the image hash. Works in Figma Design and FigJam, not Dev Mode.",
    setImageFillShape.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_image_fill, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, nodeIds, source, fileKey, ...params } = parsed.data;
      const ids = nodeIds ?? (nodeId !== undefined ? [nodeId] : []);
      try {
        const imageBase64 = await loadImageSourceAsBase64(source, process.cwd());
        return await renderResponse(() =>
          node.sendWithParams("set_image_fill", ids, { ...params, imageBase64 }, fileKey)
        );
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
          isError: true,
        };
      }
    }
  );

  server.tool(
    "create_svg",
    "Insert raw SVG markup or a workspace-local SVG file as editable Figma vector layers using figma.createNodeFromSvg. You can set its parent, position, size, and semantic name. When multiple files are connected, specify fileKey.",
    createSvgInput.shape,
    async ({ source, fileKey, ...params }): Promise<ToolResult> => {
      try {
        const svgText = await loadSvgSource(source, process.cwd());
        return await renderResponse(() =>
          node.sendWithParams("create_svg", undefined, { ...params, svgText }, fileKey)
        );
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
          isError: true,
        };
      }
    }
  );

  server.tool(
    "import_html_layers",
    "Import a DOM serialization (JSON produced by html-figma's browser htmlToFigma()) as editable Figma layers inside a new wrapper frame — frames, text, rectangles, and SVG vectors in one call. Source must be a JSON file path inside the MCP server working directory. Optionally append the wrapper into an existing frame/section via parentId. Requires the plugin to be open in the design editor. When multiple files are connected, specify fileKey.",
    importHtmlLayersInput.shape,
    async ({ source, fileKey, ...params }): Promise<ToolResult> => {
      try {
        const layers = await loadLayersJson(source, process.cwd());
        return await renderResponse(() =>
          node.sendWithParams("import_html_layers", undefined, { ...params, layers }, fileKey)
        );
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
          isError: true,
        };
      }
    }
  );

  server.tool(
    "create_sticky",
    "Create a new sticky note in FigJam. You can set its text content, position, and whether it uses the wide shape (isWideWidth). Only available in FigJam. When multiple files are connected, specify fileKey.",
    toolInputSchemas.create_sticky.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_sticky, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("create_sticky", undefined, params, fileKey));
    }
  );

  server.tool(
    "create_connector",
    "Create a connector between two nodes in FigJam. You can specify start/end node IDs or absolute positions, plus the attachment side on each node (startAnchor/endAnchor: top, bottom, left, right, auto). Only available in FigJam. When multiple files are connected, specify fileKey.",
    createConnectorBase.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.create_connector, args);
      if (!parsed.success) return parsed.error;
      const { fileKey, ...params } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("create_connector", undefined, params, fileKey)
      );
    }
  );

  server.tool(
    "duplicate_nodes",
    "Duplicate one or more nodes in place. In Buzz always pass fileKey. Each grid copy goes next to its source. Before copying for resize, check canSmartResize with get_buzz_assets. The duplicates remain under the same parent as the originals. Works in Figma Design, FigJam and Buzz. When multiple files are connected, specify fileKey.",
    toolInputSchemas.duplicate_nodes.shape,
    async ({ nodeIds, fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("duplicate_nodes", nodeIds, fileKey));
    }
  );

  server.tool(
    "duplicate_with_offset",
    "Duplicate nodes and move each duplicate by a fixed offset in one call. Use duplicate_nodes for Buzz grid assets. Returns the mapping from source node IDs to duplicate node IDs. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    duplicateWithOffsetInput.shape,
    async ({ nodeIds, offsetX, offsetY, fileKey }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("duplicate_with_offset", nodeIds, { offsetX, offsetY }, fileKey)
      );
    }
  );

  server.tool(
    "fit_to_content",
    "Resize a SECTION so it tightly wraps its children with optional padding: children are shifted so their bounding box starts at the padding, then the section is resized to bbox + 2×padding. SECTION nodes only — Figma's API has no equivalent for other containers. Works in Figma and FigJam. When multiple files are connected, specify fileKey.",
    fitToContentInput.shape,
    async ({ nodeId, padding, fileKey }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("fit_to_content", [nodeId], { padding }, fileKey)
      );
    }
  );

  server.tool(
    "distribute_horizontally",
    "Space three or more nodes with equal horizontal gaps, keeping the leftmost and rightmost nodes fixed. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    distributeInput.shape,
    async ({ nodeIds, fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("distribute_horizontally", nodeIds, fileKey));
    }
  );

  server.tool(
    "distribute_vertically",
    "Space three or more nodes with equal vertical gaps, keeping the topmost and bottommost nodes fixed. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    distributeInput.shape,
    async ({ nodeIds, fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("distribute_vertically", nodeIds, fileKey));
    }
  );

  server.tool(
    "align_to_grid",
    "Snap each node's x/y position to a grid of the given size. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    alignToGridInput.shape,
    async ({ nodeIds, gridSize, fileKey }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("align_to_grid", nodeIds, { gridSize }, fileKey)
      );
    }
  );

  server.tool(
    "place_below",
    "Move a node directly below a reference node with an optional gap and start/center alignment across the reference's width. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    placeBelowInput.shape,
    async ({ nodeId, relativeToId, gap, align, fileKey }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("place_below", [nodeId], { relativeToId, gap, align }, fileKey)
      );
    }
  );

  server.tool(
    "place_right_of",
    "Move a node directly to the right of a reference node with an optional gap and start/center alignment across the reference's height. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    placeRightOfInput.shape,
    async ({ nodeId, relativeToId, gap, align, fileKey }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("place_right_of", [nodeId], { relativeToId, gap, align }, fileKey)
      );
    }
  );

  server.tool(
    "reparent_nodes",
    "Move one or more nodes into a different parent container. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    toolInputSchemas.reparent_nodes.shape,
    async ({ nodeIds, parentId, fileKey }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("reparent_nodes", nodeIds, { parentId }, fileKey)
      );
    }
  );

  server.tool(
    "group_nodes",
    "Wrap a list of nodes in a new group. Nodes must share a common parent (or supply parentId explicitly). Returns the new group's node ID.",
    groupNodesInput.shape,
    async ({ nodeIds, fileKey, ...params }): Promise<ToolResult> => {
      return renderResponse(() => node.sendWithParams("group_nodes", nodeIds, params, fileKey));
    }
  );

  server.tool(
    "ungroup_node",
    "Ungroup a group or frame — its children move up to its parent and the wrapper is removed. Returns the IDs of the orphaned children in their new parent.",
    ungroupNodeInput.shape,
    async ({ nodeId, fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("ungroup_node", [nodeId], fileKey));
    }
  );

  server.tool(
    "set_reactions",
    "Set prototype reactions (interactions) on a node, e.g. on-click navigation to another frame, an on-hover overlay, or a hover state on a component variant. Replaces ALL existing reactions on the node with the given list (pass [] to clear) and returns previousReactions so they can be restored. Each reaction needs a trigger (ON_CLICK, ON_HOVER, AFTER_TIMEOUT, ...) and at least one action (NODE, BACK, CLOSE, URL, ...). A NODE action needs destinationId; navigation defaults to NAVIGATE and transition to null (instant). Transition durations are in seconds, and easing defaults to EASE_OUT. For a variant interaction, set the reaction on a variant (e.g. Default) with navigation CHANGE_TO and the destination variant of the same set (e.g. Hover). Reactions read from get_prototype_connections can be passed back unchanged. Available in Figma Design, not FigJam or Dev Mode.",
    toolInputSchemas.set_reactions.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_reactions, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...params } = parsed.data;
      return renderResponse(() => node.sendWithParams("set_reactions", [nodeId], params, fileKey));
    }
  );

  server.tool(
    "set_selection",
    "Set the current page selection to a list of node IDs. Pass an empty array to clear the selection. Works in Figma design editor, Dev Mode, and FigJam.",
    setSelectionInput.shape,
    async ({ nodeIds, fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("set_selection", nodeIds, fileKey));
    }
  );

  server.tool(
    "scroll_and_zoom_into_view",
    "Scroll and zoom the Figma/FigJam viewport so the given nodes are framed in view. Works in Figma design editor, Dev Mode, and FigJam.",
    scrollAndZoomIntoViewInput.shape,
    async ({ nodeIds, fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("scroll_and_zoom_into_view", nodeIds, fileKey));
    }
  );

  server.tool(
    "delete_nodes",
    "Delete one or more nodes. This is destructive and requires confirm: true. Page and document nodes cannot be deleted through this tool. Works in both Figma and FigJam. When multiple files are connected, specify fileKey.",
    toolInputSchemas.delete_nodes.shape,
    async ({ nodeIds, confirm, fileKey }): Promise<ToolResult> => {
      return renderResponse(() =>
        node.sendWithParams("delete_nodes", nodeIds, { confirm }, fileKey)
      );
    }
  );

  if (isRunScriptEnabled()) {
    server.tool(
      "run_script",
      "Run Plugin API JavaScript in the Figma plugin sandbox. The code is the body of an async function with `figma` in scope; `return` a JSON-serializable value. Calls to .remove() are rejected unless allowRemove is true. Prefer batching related edits into one script. When multiple files are connected, specify fileKey.",
      toolInputSchemas.run_script.shape,
      async ({ code, allowRemove, fileKey }): Promise<ToolResult> => {
        return renderResponse(() =>
          node.sendWithParams("run_script", undefined, { code, allowRemove }, fileKey)
        );
      }
    );
  }

  server.tool(
    "get_motion_styles",
    "List all available animation presets in Figma (Motion API beta). When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_motion_styles.shape,
    async ({ fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("get_motion_styles", undefined, fileKey));
    }
  );

  server.tool(
    "get_node_motion",
    "Read a node's current animationStyles, animations, manualKeyframeTracks, and timelines (Motion API beta). When multiple files are connected, specify fileKey.",
    toolInputSchemas.get_node_motion.shape,
    async ({ nodeId, fileKey }): Promise<ToolResult> => {
      return renderResponse(() => node.send("get_node_motion", [nodeId], fileKey));
    }
  );

  server.tool(
    "apply_animation_style",
    "Apply a preset animation style to a node (Motion API beta). styleId picks the preset (from get_motion_styles). Optional animationStyleData is { duration?, timelineOffset?, props? } in seconds; preset options such as direction or distance go under props, and a growing timelineOffset per node staggers them. Returns the node's applied animation styles. Available in Figma Design, not FigJam or Dev Mode. When multiple files are connected, specify fileKey.",
    toolInputSchemas.apply_animation_style.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.apply_animation_style, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...properties } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("apply_animation_style", [nodeId], properties, fileKey)
      );
    }
  );

  server.tool(
    "remove_animation_style",
    "Remove an applied animation style from a node (Motion API beta). If no animationStyleId is provided, removes all styles. When multiple files are connected, specify fileKey.",
    toolInputSchemas.remove_animation_style.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.remove_animation_style, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...properties } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("remove_animation_style", [nodeId], properties, fileKey)
      );
    }
  );

  server.tool(
    "apply_manual_keyframe_track",
    "Applies or replaces the manual Motion keyframe track for a property, paint, or effect field on a node. When multiple files are connected, specify fileKey.",
    toolInputSchemas.apply_manual_keyframe_track.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.apply_manual_keyframe_track, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...properties } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("apply_manual_keyframe_track", [nodeId], properties, fileKey)
      );
    }
  );

  server.tool(
    "remove_manual_keyframe_track",
    "Removes the manual Motion keyframe track for a property, paint, or effect field on a node. When multiple files are connected, specify fileKey.",
    toolInputSchemas.remove_manual_keyframe_track.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.remove_manual_keyframe_track, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...properties } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("remove_manual_keyframe_track", [nodeId], properties, fileKey)
      );
    }
  );

  server.tool(
    "set_timeline_duration",
    "Sets the duration (in seconds) for a timeline. When multiple files are connected, specify fileKey.",
    toolInputSchemas.set_timeline_duration.shape,
    async (args): Promise<ToolResult> => {
      const parsed = parseToolInput(toolInputSchemas.set_timeline_duration, args);
      if (!parsed.success) return parsed.error;
      const { nodeId, fileKey, ...properties } = parsed.data;
      return renderResponse(() =>
        node.sendWithParams("set_timeline_duration", [nodeId], properties, fileKey)
      );
    }
  );

  server.tool(
    "save_screenshots",
    "Export screenshots for multiple nodes and save them directly to the local filesystem. Each outputPath must be inside the MCP server's working directory (use relative paths); an existing file is only replaced with overwrite: true. Returns metadata only (no base64): width/height are the node's size, not the image's: a PNG/JPG is about width × scale by height × scale pixels, larger when effects such as shadows extend past the node. When multiple files are connected, specify fileKey.",
    toolInputSchemas.save_screenshots.shape,
    async ({ items, format, scale, clip, fileKey }): Promise<ToolResult> => {
      try {
        // Create a sender bound to the specific fileKey
        const sender: ScreenshotSender = {
          sendWithParams: (requestType, nodeIds, params) =>
            node.sendWithParams(requestType, nodeIds, params, fileKey),
        };
        const result = await executeSaveScreenshots(sender, items, format, scale, clip);
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
        };
      } catch (err) {
        return {
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
          isError: true,
        };
      }
    }
  );
}

/**
 * Saves screenshots for multiple nodes to the local filesystem in batch.
 * @param sender - Sender that forwards get_screenshot requests to the plugin.
 * @param items - Screenshot save operations to execute.
 * @param format - Default export format override.
 * @param scale - Default export scale override for raster formats.
 * @param clip - Default clipping override for saved screenshots.
 * @returns Aggregate result with per-item outcomes.
 */
export async function executeSaveScreenshots(
  sender: ScreenshotSender,
  items: SaveScreenshotItemInput[],
  format?: ExportFormat,
  scale?: number,
  clip?: boolean
): Promise<{
  total: number;
  succeeded: number;
  failed: number;
  hasErrors: boolean;
  results: SaveScreenshotItemResult[];
}> {
  const results: SaveScreenshotItemResult[] = [];

  for (const [index, item] of items.entries()) {
    const result = await saveScreenshotItemToFile(
      sender,
      item,
      index,
      process.cwd(),
      format,
      scale,
      clip
    );
    results.push(result);
  }

  const succeeded = results.filter((r) => r.success).length;
  const failed = results.length - succeeded;

  return {
    total: results.length,
    succeeded,
    failed,
    hasErrors: failed > 0,
    results,
  };
}

/**
 * Wraps a bridge call and converts the result into a tool result.
 * @param fn - Bridge call to execute.
 * @returns Tool result with the bridge response or an error message.
 */
async function renderResponse(fn: () => Promise<BridgeResponse>): Promise<ToolResult> {
  try {
    const resp = await fn();
    if (resp.error) {
      return {
        content: [{ type: "text", text: resp.error }],
        isError: true,
      };
    }
    return {
      content: [{ type: "text", text: JSON.stringify(resp.data) }],
    };
  } catch (err) {
    return {
      content: [
        {
          type: "text",
          text: err instanceof Error ? err.message : String(err),
        },
      ],
      isError: true,
    };
  }
}

/**
 * Parses raw tool arguments with a Zod schema and returns a typed result or a tool error.
 * @param schema - Zod schema to validate against.
 * @param args - Raw arguments from the MCP client.
 * @returns Parsed data on success, or an error tool result on failure.
 */
function parseToolInput<T>(
  // Input type is left open so transforming schemas (whose output differs from
  // their input, e.g. the alias-normalising set_* inputs) can be passed in.
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  args: unknown
): { success: true; data: T } | { success: false; error: ToolResult } {
  const result = schema.safeParse(args);
  if (result.success) {
    return { success: true, data: result.data };
  }

  return {
    success: false,
    error: {
      content: [{ type: "text", text: result.error.issues[0].message }],
      isError: true,
    },
  };
}

/**
 * Resolves an output path relative to the workspace and ensures it stays inside it.
 * @param outputPath - Relative or absolute output path.
 * @param workspaceRoot - Root directory that must contain the resolved path.
 * @returns Absolute path inside the workspace root.
 */
function resolveAndValidateOutputPath(outputPath: string, workspaceRoot: string): string {
  const resolvedRoot = path.resolve(workspaceRoot);
  const resolvedPath = path.resolve(resolvedRoot, outputPath);
  const relativePath = path.relative(resolvedRoot, resolvedPath);
  const escapesRoot = relativePath.startsWith("..") || path.isAbsolute(relativePath);
  if (escapesRoot) {
    throw new Error(`outputPath must be inside the MCP server working directory: ${resolvedRoot}`);
  }
  return resolvedPath;
}

const SVG_PROLOG_TOKENS: ReadonlyArray<readonly [open: string, close: string]> = [
  ["<?xml", "?>"],
  ["<!--", "-->"],
  ["<!DOCTYPE", ">"],
];

function stripLeadingBomAndWhitespace(source: string): string {
  return source.replace(/^\uFEFF/, "").trimStart();
}

/** File paths never start with `<`, so anything that does is treated as inline markup. */
function isInlineMarkup(source: string): boolean {
  return stripLeadingBomAndWhitespace(source).startsWith("<");
}

/**
 * Checks whether text has an `<svg>` root after the XML prolog vector editors
 * emit: an optional BOM, XML declaration, comments, and DOCTYPE. This is a
 * cheap pre-check for a clear error; Figma performs the full parse.
 */
function hasSvgRoot(source: string): boolean {
  let rest = stripLeadingBomAndWhitespace(source);
  for (;;) {
    const token = SVG_PROLOG_TOKENS.find(([open]) => rest.startsWith(open));
    if (!token) break;
    const [open, close] = token;
    const end = rest.indexOf(close, open.length);
    if (end === -1) return false;
    rest = rest.slice(end + close.length).trimStart();
  }
  return /^<svg[\s/>]/.test(rest);
}

/** Returns true when candidate is the root itself or a descendant of it. */
function isPathInside(candidate: string, root: string): boolean {
  const relativePath = path.relative(root, candidate);
  return relativePath === "" || (!relativePath.startsWith("..") && !path.isAbsolute(relativePath));
}

/**
 * Compares filesystem identities rather than path strings. Node exposes the
 * device and inode/file-index values through Stats on both POSIX and Windows.
 */
function isSameFile(opened: Stats, current: Stats): boolean {
  return opened.dev === current.dev && opened.ino === current.ino;
}

/**
 * Reads a regular file that resolves, symlinks included, inside the workspace
 * root, rejecting it before reading when it exceeds `maxBytes`.
 * @param source - File path, absolute or relative to the workspace root.
 * @param workspaceRoot - The MCP server working directory.
 * @param maxBytes - Largest file accepted.
 * @param label - Names the source in errors, e.g. "SVG source".
 * @returns The file's bytes.
 */
async function readWorkspaceFile(
  source: string,
  workspaceRoot: string,
  maxBytes: number,
  label: string
): Promise<Buffer> {
  const resolvedRoot = await realpath(path.resolve(workspaceRoot));
  const outsideRoot = () =>
    new Error(`${label} must be inside the MCP server working directory: ${resolvedRoot}`);
  const tooLarge = () => new Error(`${label} exceeds the ${maxBytes} byte bridge limit`);
  const lexicalPath = path.resolve(resolvedRoot, source);
  if (!isPathInside(lexicalPath, resolvedRoot)) {
    throw outsideRoot();
  }

  let resolvedPath: string;
  try {
    resolvedPath = await realpath(lexicalPath);
  } catch {
    throw new Error(`${label} not found: ${source}`);
  }

  if (!isPathInside(resolvedPath, resolvedRoot)) {
    throw outsideRoot();
  }

  // Read and validate through one descriptor. Re-resolving the caller's path
  // after open and comparing file identities detects a symlink or directory
  // swap between the containment check and open without relying on
  // platform-specific openat/openat2 bindings that Node does not expose.
  const file = await open(resolvedPath, "r");
  try {
    const openedInfo = await file.stat();
    if (!openedInfo.isFile()) {
      throw new Error(`${label} is not a regular file: ${source}`);
    }
    if (openedInfo.size > maxBytes) {
      throw tooLarge();
    }

    let currentPath: string;
    try {
      currentPath = await realpath(lexicalPath);
    } catch {
      throw new Error(`${label} changed while it was being opened: ${source}`);
    }
    if (!isPathInside(currentPath, resolvedRoot)) {
      throw outsideRoot();
    }

    const currentInfo = await stat(currentPath);
    if (!isSameFile(openedInfo, currentInfo)) {
      throw new Error(`${label} changed while it was being opened: ${source}`);
    }

    const bytes = await file.readFile();
    // The file can grow between fstat and the read.
    if (bytes.length > maxBytes) {
      throw tooLarge();
    }
    return bytes;
  } finally {
    await file.close();
  }
}

/**
 * Resolves inline SVG markup or reads a workspace-contained SVG file and
 * validates its size and document root before forwarding it to Figma.
 */
async function loadSvgSource(source: string, workspaceRoot: string): Promise<string> {
  const svgText = isInlineMarkup(source)
    ? source
    : (await readWorkspaceFile(source, workspaceRoot, MAX_SVG_BYTES, "SVG source")).toString(
        "utf8"
      );

  if (Buffer.byteLength(svgText, "utf8") > MAX_SVG_BYTES) {
    throw new Error("SVG source exceeds the " + MAX_SVG_BYTES + " byte bridge limit");
  }
  if (!hasSvgRoot(svgText)) {
    throw new Error("SVG source must begin with an <svg> element");
  }
  return svgText;
}

/**
 * Loads an image source as a base64 string from a URL, data URI, or local file.
 * @param source - Image source: URL, data URI, or local file path.
 * @param workspaceRoot - Root directory for resolving relative local paths.
 * @returns Base64-encoded image bytes.
 */
const MAX_LAYERS_JSON_BYTES = 16 * 1024 * 1024;

/**
 * Reads and parses an html-figma layer-tree JSON file from inside the
 * workspace root. Mirrors the local-path rules of loadImageSourceAsBase64.
 * @param source - JSON file path (absolute or relative to the workspace root).
 * @param workspaceRoot - The MCP server working directory.
 * @returns The parsed layer tree (root LayerNode).
 */
async function loadLayersJson(
  source: string,
  workspaceRoot: string
): Promise<PluginParamsMap["import_html_layers"]["layers"]> {
  const resolvedRoot = await realpath(path.resolve(workspaceRoot));
  const lexicalPath = path.resolve(resolvedRoot, source);
  // Resolve symlinks before the containment check — a workspace-local symlink
  // must not be able to point the read outside the working directory.
  let resolvedPath: string;
  try {
    resolvedPath = await realpath(lexicalPath);
  } catch {
    throw new Error(`Layers source not found: ${source}`);
  }
  const relativePath = path.relative(resolvedRoot, resolvedPath);
  const escapesRoot = relativePath.startsWith("..") || path.isAbsolute(relativePath);
  if (escapesRoot) {
    throw new Error(
      `layers source must be inside the MCP server working directory: ${resolvedRoot}`
    );
  }
  // Check the size before reading so an oversized file is rejected without
  // allocating its contents.
  const info = await stat(resolvedPath);
  if (!info.isFile()) {
    throw new Error(`Layers source is not a regular file: ${source}`);
  }
  if (info.size > MAX_LAYERS_JSON_BYTES) {
    throw new Error(`Layers JSON exceeds ${MAX_LAYERS_JSON_BYTES} bytes`);
  }
  const bytes = await readFile(resolvedPath);
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error(`Layers source is not valid JSON: ${source}`);
  }
  // htmlToFigma() returns a single root LayerNode; tolerate a one-element array.
  const root = Array.isArray(parsed) ? parsed[0] : parsed;
  const type = root && typeof root === "object" ? (root as { type?: unknown }).type : undefined;
  if (typeof type !== "string" || type.length === 0) {
    throw new Error(
      "Layers JSON must be an html-figma LayerNode tree (object with a `type` field)"
    );
  }
  return root as PluginParamsMap["import_html_layers"]["layers"];
}

async function loadImageSourceAsBase64(source: string, workspaceRoot: string): Promise<string> {
  if (/^https?:\/\//i.test(source)) {
    const bytes = await fetchImageBytes(source);
    if (bytes.length === 0) throw new Error(`Image source is empty: ${source}`);
    return bytes.toString("base64");
  }

  const dataUrlMatch = source.match(/^data:.*?;base64,(.+)$/);
  if (dataUrlMatch) {
    const payload = dataUrlMatch[1];
    // Computed from the string length and padding, without decoding the payload.
    const size = Buffer.byteLength(payload, "base64");
    if (size === 0) throw new Error("Image data URI is empty");
    if (size > MAX_IMAGE_BYTES) {
      throw new Error(`Image exceeds ${MAX_IMAGE_BYTES} bytes`);
    }
    return payload;
  }

  const bytes = await readWorkspaceFile(source, workspaceRoot, MAX_IMAGE_BYTES, "Image source");
  if (bytes.length === 0) throw new Error(`Image source is empty: ${source}`);
  return bytes.toString("base64");
}

/**
 * Fetches image bytes from a remote URL with redirect and timeout limits.
 * @param source - HTTP or HTTPS image URL.
 * @returns Raw image bytes.
 */
async function fetchImageBytes(source: string): Promise<Buffer> {
  const signal = AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS);
  try {
    return await downloadImage(new URL(source), signal);
  } catch (err) {
    if (signal.aborted) {
      throw new Error(`Timed out fetching image after ${IMAGE_FETCH_TIMEOUT_MS}ms`);
    }
    throw err;
  }
}

/**
 * Follows redirects and reads the final image body.
 * @param source - HTTP or HTTPS image URL.
 * @param signal - Aborts the in-flight request and body read.
 * @returns Raw image bytes.
 */
async function downloadImage(source: URL, signal: AbortSignal): Promise<Buffer> {
  let url = source;
  let redirects = 0;

  while (true) {
    const resp = await requestPublicImage(url, signal);
    try {
      const status = resp.statusCode ?? 0;
      if (status >= 300 && status < 400) {
        const location = resp.headers.location;
        if (!location) {
          throw new Error(`Image redirect missing Location header: ${status}`);
        }
        redirects += 1;
        if (redirects > MAX_IMAGE_REDIRECTS) {
          throw new Error(`Image fetch exceeded ${MAX_IMAGE_REDIRECTS} redirects`);
        }
        url = new URL(location, url);
        continue;
      }

      if (status < 200 || status >= 300) {
        throw new Error(`Failed to fetch image: ${status} ${resp.statusMessage ?? ""}`);
      }

      const encoding = resp.headers["content-encoding"];
      if (encoding && encoding !== "identity") {
        throw new Error(`Unsupported image Content-Encoding: ${encoding}`);
      }

      const contentLength = resp.headers["content-length"];
      if (contentLength !== undefined) {
        const size = Number(contentLength);
        if (!Number.isFinite(size) || size < 0) {
          throw new Error("Invalid image Content-Length header");
        }
        if (size > MAX_IMAGE_BYTES) {
          throw new Error(`Image exceeds ${MAX_IMAGE_BYTES} bytes`);
        }
      }

      return await readBoundedResponse(resp, MAX_IMAGE_BYTES);
    } finally {
      resp.destroy();
    }
  }
}

/**
 * Sends a GET request that can only connect to public addresses. The request-filtering agent
 * checks literal IPs and every DNS answer at connect time, which also defeats DNS rebinding.
 * @param url - HTTP or HTTPS URL to request.
 * @param signal - Aborts the request.
 * @returns The response, with its body not yet read.
 */
async function requestPublicImage(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Image URL must use http or https");
  }

  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    client
      .get(
        url,
        {
          agent: useAgent(url.href),
          signal,
          headers: { "accept-encoding": "identity", "user-agent": "figma-mcp-bridge" },
        },
        resolve
      )
      .on("error", reject);
  });
}

/**
 * Reads a response body up to a maximum byte limit.
 * @param resp - HTTP response with an unread body.
 * @param maxBytes - Maximum number of bytes to accept.
 * @returns Concatenated response bytes.
 */
async function readBoundedResponse(resp: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of resp) {
    const bytes = Buffer.from(chunk);
    total += bytes.length;
    if (total > maxBytes) {
      throw new Error(`Image exceeds ${maxBytes} bytes`);
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, total);
}

/**
 * Infers an export format from a file path extension.
 * @param outputPath - Output file path.
 * @returns Export format, or null if the extension is unrecognized.
 */
function inferFormatFromPath(outputPath: string): ExportFormat | null {
  const ext = path.extname(outputPath).toLowerCase();
  switch (ext) {
    case ".png":
      return "PNG";
    case ".svg":
      return "SVG";
    case ".jpg":
    case ".jpeg":
      return "JPG";
    case ".pdf":
      return "PDF";
    default:
      return null;
  }
}

/**
 * Resolves the final export format, ensuring it does not conflict with the file extension.
 * @param format - Explicitly requested format.
 * @param inferredFormat - Format inferred from the output path extension.
 * @returns Resolved export format.
 */
function resolveExportFormat(
  format: ExportFormat | undefined,
  inferredFormat: ExportFormat | null
): ExportFormat {
  if (format && inferredFormat && format !== inferredFormat) {
    throw new Error(`format ${format} conflicts with outputPath extension (${inferredFormat})`);
  }
  return format ?? inferredFormat ?? "PNG";
}

/**
 * Extracts and validates the first screenshot export from plugin response data.
 * @param data - Plugin response payload.
 * @returns Validated screenshot export object.
 */
function getSingleScreenshotExport(data: unknown): ScreenshotExport {
  if (!data || typeof data !== "object") {
    throw new Error("Invalid screenshot response from plugin");
  }

  const exports = (data as { exports?: unknown }).exports;
  if (!Array.isArray(exports) || exports.length === 0) {
    throw new Error("No screenshot export returned by plugin");
  }

  const first = exports[0];
  if (
    !first ||
    typeof first !== "object" ||
    typeof (first as { nodeId?: unknown }).nodeId !== "string" ||
    typeof (first as { nodeName?: unknown }).nodeName !== "string" ||
    typeof (first as { base64?: unknown }).base64 !== "string" ||
    typeof (first as { width?: unknown }).width !== "number" ||
    typeof (first as { height?: unknown }).height !== "number"
  ) {
    throw new Error("Malformed screenshot export payload");
  }

  const screenshot = first as ScreenshotExport;
  return screenshot;
}

/**
 * Saves a single screenshot item to the local filesystem.
 * @param sender - Sender that forwards get_screenshot requests to the plugin.
 * @param item - Screenshot save request.
 * @param index - Index of this item in the batch.
 * @param workspaceRoot - Root directory for resolving output paths.
 * @param defaultFormat - Default export format override.
 * @param defaultScale - Default export scale override.
 * @param defaultClip - Default clipping override.
 * @returns Result of the save operation.
 */
async function saveScreenshotItemToFile(
  sender: ScreenshotSender,
  item: SaveScreenshotItemInput,
  index: number,
  workspaceRoot: string,
  defaultFormat?: ExportFormat,
  defaultScale?: number,
  defaultClip?: boolean
): Promise<SaveScreenshotItemResult> {
  let resolvedOutputPath = item.outputPath;

  try {
    resolvedOutputPath = resolveAndValidateOutputPath(item.outputPath, workspaceRoot);
    const inferredFormat = inferFormatFromPath(resolvedOutputPath);
    const resolvedFormat = resolveExportFormat(item.format ?? defaultFormat, inferredFormat);
    const resolvedScale = resolveScale(item.scale, defaultScale);
    const resolvedClip = item.clip ?? defaultClip;

    const params: PluginParamsMap["get_screenshot"] = { format: resolvedFormat };
    if (resolvedScale !== undefined) {
      params.scale = resolvedScale;
    }
    if (resolvedClip !== undefined) {
      params.clip = resolvedClip;
    }

    const resp = await sender.sendWithParams("get_screenshot", [item.nodeId], params);
    if (resp.error) {
      throw new Error(resp.error);
    }

    const screenshotExport = getSingleScreenshotExport(resp.data);
    const bytesWritten = await writeBase64ToFile(
      screenshotExport.base64,
      resolvedOutputPath,
      workspaceRoot,
      item.overwrite ?? false
    );

    return {
      index,
      nodeId: screenshotExport.nodeId,
      nodeName: screenshotExport.nodeName,
      outputPath: resolvedOutputPath,
      format: resolvedFormat,
      width: screenshotExport.width,
      height: screenshotExport.height,
      bytesWritten,
      success: true,
    };
  } catch (err) {
    return {
      index,
      nodeId: item.nodeId,
      outputPath: resolvedOutputPath,
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Resolves the nearest existing ancestor of `target`, symlinks included.
 * @param target - Absolute path that may not exist yet.
 * @returns Real path of `target` or of its deepest existing ancestor.
 */
async function realpathOfDeepestExisting(target: string): Promise<string> {
  let current = target;
  for (;;) {
    try {
      return await realpath(current);
    } catch (err) {
      const parent = path.dirname(current);
      if (!isNodeError(err) || err.code !== "ENOENT" || parent === current) throw err;
      current = parent;
    }
  }
}

/**
 * Creates `dir` if needed and returns its real path, refusing to create or
 * write through any directory whose real path leaves the workspace root.
 * @param dir - Absolute directory path inside the workspace.
 * @param workspaceRoot - The MCP server working directory.
 * @returns Real path of the directory.
 */
async function ensureWorkspaceDirectory(dir: string, workspaceRoot: string): Promise<string> {
  const resolvedRoot = await realpath(path.resolve(workspaceRoot));
  const outsideRoot = () =>
    new Error(`outputPath must be inside the MCP server working directory: ${resolvedRoot}`);
  // mkdir follows a symlinked ancestor, so check before creating anything.
  if (!isPathInside(await realpathOfDeepestExisting(dir), resolvedRoot)) {
    throw outsideRoot();
  }
  await mkdir(dir, { recursive: true });
  const realDir = await realpath(dir);
  if (!isPathInside(realDir, resolvedRoot)) {
    throw outsideRoot();
  }
  return realDir;
}

/**
 * Writes base64-encoded bytes to a file inside the workspace, creating parent
 * directories as needed.
 * @param base64 - Base64-encoded file contents.
 * @param outputPath - Destination file path, already checked to be inside the workspace.
 * @param workspaceRoot - The MCP server working directory.
 * @param overwrite - Replace an existing file instead of failing.
 * @returns Number of bytes written.
 */
async function writeBase64ToFile(
  base64: string,
  outputPath: string,
  workspaceRoot: string,
  overwrite: boolean
): Promise<number> {
  const bytes = Buffer.from(base64, "base64");
  const parentDir = await ensureWorkspaceDirectory(path.dirname(outputPath), workspaceRoot);
  const fileName = path.basename(outputPath);
  const destPath = path.join(parentDir, fileName);

  if (!overwrite) {
    // O_CREAT | O_EXCL refuses any existing entry, including a dangling symlink.
    try {
      await writeFile(destPath, bytes, { flag: "wx" });
    } catch (err) {
      if (isNodeError(err) && err.code === "EEXIST") {
        throw new Error(
          `File already exists at outputPath: ${outputPath}. Pass overwrite: true to replace it.`
        );
      }
      throw err;
    }
    return bytes.length;
  }

  // Writing in place would follow a symlink at the destination and truncate the
  // old file before the new bytes land. rename() swaps the directory entry
  // itself, symlink or not, and is atomic within one directory.
  const tempPath = path.join(parentDir, `.${fileName}.${randomUUID()}.tmp`);
  try {
    await writeFile(tempPath, bytes, { flag: "wx" });
    await rename(tempPath, destPath);
  } catch (err) {
    await unlink(tempPath).catch(() => {});
    throw err;
  }
  return bytes.length;
}

/**
 * Resolves the effective screenshot scale from item and default values.
 * @param itemScale - Scale specified for the item.
 * @param defaultScale - Default scale for the batch.
 * @returns Positive scale value, or undefined if not applicable.
 */
function resolveScale(itemScale?: number, defaultScale?: number): number | undefined {
  const resolvedScale = itemScale ?? defaultScale;
  if (resolvedScale === undefined || resolvedScale <= 0) {
    return undefined;
  }
  return resolvedScale;
}

/**
 * Type guard that checks whether a value is a NodeJS error with an optional code.
 * @param err - Value to check.
 * @returns True when the value is an Error instance.
 */
function isNodeError(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error;
}
