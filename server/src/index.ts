#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Node } from "./node.js";
import { Election } from "./election.js";
import { registerTools } from "./tools.js";
import { VERSION } from "./version.js";

// Overridable so a fork/test instance can run beside a stock 1994 bridge
// without joining its leader election. The plugin must be built with the
// matching VITE_FIGMA_BRIDGE_WS URL (which must also be listed in the
// plugin manifest's networkAccess.allowedDomains).
function resolvePort(): number {
  const raw = process.env.FIGMA_BRIDGE_PORT;
  if (raw === undefined) return 1994;
  const port = Number(raw.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    // An explicitly set but invalid value must not silently join the stock
    // bridge on 1994 — fail loudly instead.
    console.error(`Invalid FIGMA_BRIDGE_PORT "${raw}" — expected an integer between 1 and 65535`);
    process.exit(1);
  }
  return port;
}
const PORT = resolvePort();

// The leader endpoints have no authentication and serve the open Figma
// documents, so by default only processes on this machine can reach them.
// Set an all-interfaces address (0.0.0.0 or ::) only when the plugin runs on
// another host, such as a VM or container setup. Followers reach the leader
// through localhost, so any address that localhost does not resolve to (a
// LAN IP, or another 127.x address) would leave them unable to find it.
const ALLOWED_HOSTS = ["127.0.0.1", "::1", "0.0.0.0", "::"];
function resolveHost(): string {
  const raw = process.env.FIGMA_BRIDGE_HOST;
  if (raw === undefined) return "127.0.0.1";
  const host = raw.trim();
  if (!ALLOWED_HOSTS.includes(host)) {
    console.error(
      `Invalid FIGMA_BRIDGE_HOST "${raw}" — expected one of ${ALLOWED_HOSTS.join(", ")}`
    );
    process.exit(1);
  }
  return host;
}
const HOST = resolveHost();

const INSTRUCTIONS = [
  "Live bridge to open Figma Desktop files (Figma Design, Dev Mode read-only, FigJam, Buzz). Prefer dedicated tools over run_script.",
  "",
  "Workflow & multi-file:",
  "- Start with list_files and get_metadata to check connected files, editorType, and pages. Never pass a fileKey parsed from a Figma URL (Desktop dev plugins often use session keys like 'unsaved-...'); reuse the exact fileKey from list_files on every call. Buzz requires it even with one file connected. If it disconnects, rediscover the intended file before continuing.",
  '- Node IDs use colon format ("12:34") or instance-sublayer format ("I12:34;56:78"), never hyphens.',
  "- In Buzz, start with get_buzz_assets and check canSmartResize before duplicating for resize. A timeout or disconnect can leave edits running. A grid snapshot alone cannot establish completion. Do not retry until you confirm the original operation finished or stopped, then check the intended file for missing work. Use create_frame without parentId or x/y to append an asset, then pass its nodeId as parentId for layers. Use get_buzz_asset_content to inspect fields and smart_resize_buzz_asset to adapt a copy made with duplicate_nodes.",
  "- Outside Buzz, create_page defaults to setAsCurrent: false. Pass setAsCurrent: true if you will use selection, viewport, or get_design_context on it; otherwise pass the returned pageId as parentId.",
  "",
  "Fewer calls & fewer tokens:",
  '- Batch aggressively: create_variables/update_variables take up to 200 items ({ alias: "token/name" } can reference variables created earlier in the same call). When creating repeated nodes in loops/scripts, pass size/position/fill/text options directly to create_*, collect the returned nodeIds, and call bind_variables, apply_text_style, apply_effect_style, apply_paint_style, set_layout_sizing, set_node_properties, or clear_paints ONCE after the loop with nodeIds.',
  "- Variables, collections, modes, local styles, and component properties resolve by exact name as well as ID—skip extra ID lookup calls.",
  "- Write tools verify and return applied + previous values (including new nodeIds). Trust their responses instead of calling get_node after every edit; read back once per phase or screen.",
  "- Avoid get_document on large pages. Use get_node for a specific subtree (styles.boundVariables, explicitVariableModes, componentPropertyReferences, includePrototype: true), get_layout_tree for compact bounds/transforms, and get_design_context for a shallow summary of the current selection or current page (takes depth, not nodeId).",
  "- Prefer save_screenshots (batch, relative outputPath inside server cwd, overwrite: true to replace) over get_screenshot when saving files to avoid base64 token payloads.",
  "",
  "Sequencing & Figma gotchas (do NOT run dependent steps in parallel):",
  '- Auto-layout & sizing: call set_auto_layout on a frame BEFORE binding padding/itemSpacing (and layoutWrap: "WRAP" before counterAxisSpacing) and BEFORE setting children to set_layout_sizing FILL. Enabling auto-layout defaults axes to AUTO (hug) and shrinks fixed frames: in VERTICAL mode primaryAxis=height and counterAxis=width (reversed in HORIZONTAL)—pass FIXED on fixed-size axes or re-apply width/height after. SECTION nodes have no auto-layout (use fit_to_content).',
  "- Containers & SVGs: create_frame defaults to 100x100 with a solid #FFFFFF fill (call clear_paints for transparent layout wrappers). create_svg returns a wrapper FRAME, not a VECTOR—read its children via get_node and bind/style strokes or fills on the inner vector nodes, not the wrapper frame.",
  "- Components & variants: create_component_from_node replaces the node and returns a NEW nodeId—discard the old ID. Use create_variant_matrix on a standalone component to generate multi-axis variant grids in one call (then batch-restyle variant slices via nodeIds) rather than duplicating variants manually. Component properties live on the COMPONENT_SET, not variants. For INSTANCE_SWAP (e.g. icons), make the icon a standalone component first and place it via create_instance before converting the parent.",
  '- Instance overrides: use set_instance_properties for exposed properties; for unexposed sublayers, target "I<instanceId>;<layerId>" directly with bind_variables, set_solid_fill, or text tools—do not detach.',
  "- Full-replacement & units: set_reactions replaces ALL reactions on a node and set_flow_starting_points (flows: [{ nodeId, name }]) replaces ALL flows on a page—include existing entries you want to keep. Prototype and motion durations/offsets are in seconds (0.15, not 150).",
  '- Safety & plan limits: destructive actions (delete_*, removing modes) require confirm: true. If create_variable_collection hits a Figma plan mode limit ("Limited to 1 modes only"), the half-created collection is removed automatically—recreate it with a single mode.',
].join("\n");

async function main(): Promise<void> {
  const node = new Node(PORT, HOST);
  const election = new Election(PORT, node);
  await election.start();

  let transport: StdioServerTransport | null = null;
  let shuttingDown = false;
  const shutdown = async (reason: string, code: number = 0): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.error(`Shutting down (${reason})...`);

    const force = setTimeout(() => {
      console.error("Shutdown timeout exceeded, forcing exit");
      process.exit(code);
    }, 5000);
    force.unref();

    election.stop();
    node.stop();
    if (transport) {
      try {
        await transport.close();
      } catch (err) {
        console.error("Transport close error:", err);
      }
    }
    process.exit(code);
  };

  process.stdin.on("end", () => void shutdown("stdin end"));
  process.stdin.on("close", () => void shutdown("stdin close"));

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGHUP", () => void shutdown("SIGHUP"));

  process.on("uncaughtException", async (err) => {
    console.error("Uncaught exception:", err);
    await shutdown("uncaughtException", 1);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled rejection:", reason);
  });

  const server = new McpServer(
    {
      name: "figma-bridge",
      version: VERSION,
    },
    {
      instructions: INSTRUCTIONS,
    }
  );

  registerTools(server, node, PORT);

  console.error(`Starting MCP server (role: ${node.roleName})`);

  transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
