# Plugin guide

How the Figma plugin is organized and how to add or change a tool. Repository-wide rules (no REST API, dependencies, PR scope, server schemas) live in the root [AGENTS.MD](../AGENTS.MD). The complete list of plugin operations is [`src/main/registry.ts`](src/main/registry.ts).

The plugin has two halves that only talk through `postMessage`:

- **UI** ([`src/ui/`](src/ui/)): a small React window that holds the WebSocket to the MCP server and relays requests and responses.
- **Sandbox** ([`src/main/`](src/main/)): the only code that can use the Figma Plugin API. [`code.ts`](src/main/code.ts) is the Vite entry point and owns startup, status and window state; everything else is importable without starting the plugin.

Message shapes for both directions are defined once in [`src/shared/protocol.ts`](src/shared/protocol.ts).

## Start here: follow `get_variable_defs`

1. The server sends `{ type: "get_variable_defs", requestId, nodeIds?, params? }` over the WebSocket. [`App.tsx`](src/ui/App.tsx) posts it to the sandbox as a `server-request` message.
2. [`code.ts`](src/main/code.ts) hands the payload to `dispatch`.
3. Buzz requires the caller’s explicit `buzzFileKey` in the request envelope to match the plugin’s current file key. Older leaders omit the field and cannot initiate Buzz operations. [`dispatch.ts`](src/main/dispatch.ts) looks the name up in the registry, rejects unknown names, blocks `write` operations in Dev Mode, checks that `nodeIds` is a string list and `params` an object, and calls `run({ nodeIds, params })` with defaults of `[]` and `{}`. That call is the only place `params` is asserted to match the tool's type.
4. [`registry.ts`](src/main/registry.ts) maps the name to its access kind and handler: `get_variable_defs: { access: "read", run: getVariableDefs }`.
5. [`variables/collections.ts`](src/main/variables/collections.ts) reads `figma.variables` and maps collections, modes and variables, with a FigJam fallback. [`variables/values.ts`](src/main/variables/values.ts) turns aliases and colors into plain JSON. Their tests sit beside them: [`collections.test.ts`](src/main/variables/collections.test.ts) and [`values.test.ts`](src/main/variables/values.test.ts).
6. Whatever the handler returns becomes `data`; whatever it throws becomes `error`. `dispatch` wraps either in `{ type, requestId }`, `code.ts` posts it back to the UI, and `App.tsx` forwards it to the server.

Handlers never post messages or build the envelope themselves.

## Where does my change go?

Pick the folder for the concept being changed, not for the node receiving it.

| Folder        | Owns                                                                                   |
| ------------- | -------------------------------------------------------------------------------------- |
| `appearance/` | Literal colors, paints, fills, gradients, strokes and effects                          |
| `styles/`     | Named local styles: listing them and linking one to a node                             |
| `variables/`  | Variable collections, modes and values                                                 |
| `components/` | Converting nodes to components, combining variants and laying them out                 |
| `text/`       | Font loading, editable text targets (TEXT and FigJam sublayers), creating and editing  |
| `document/`   | Tree serialization, node inspection, pages and file metadata, layout tree, screenshots |
| `nodes/`      | Generic node creation, properties, visibility, duplication, hierarchy and deletion     |
| `layout/`     | Constraints, auto layout, fit-to-content and arrangement                               |
| `prototype/`  | Reading reactions and flows, and replacing reactions                                   |
| `figjam/`     | FigJam-only nodes: stickies, shapes with text, connectors                              |
| `motion/`     | Animation styles, keyframe tracks and timelines                                        |
| `imports/`    | Images, SVG and html-figma layer trees                                                 |
| `session/`    | The user's selection and viewport; never changes the document                          |
| `figma/`      | Plugin API helpers used by several domains: editor guards, node lookup, placement      |

For example, setting a literal fill belongs in `appearance/fills.ts`, linking a named Paint Style in `styles/applyPaintStyle.ts`, and a future tool that binds a variable to a fill in `variables/` (say `variables/bindings.ts`), because the variable is what it changes.

Domains may reuse each other's building blocks: `nodes/containers.ts` uses `applySolidPaint` from `appearance/fills.ts`, and `figjam/` uses `ensureFont` from `text/fonts.ts`. Move a helper into `figma/` only when it wraps the Plugin API and more than one domain needs it. Tool-specific checks and batch behavior stay with the tool.

[`src/html-figma/`](src/html-figma/) is vendored third-party code (see its `NOTICE.md`). Call it from `imports/htmlLayers.ts`; don't edit it.

## Add or change a tool

Start with the server: the root guide's [Adding or changing a tool](../AGENTS.MD#adding-or-changing-a-tool) covers the zod schema, MCP registration and README rows. Then, in the plugin:

1. **Write the handler** in the right domain, typed with the tool name: `({ nodeIds, params }: OperationInput<"set_node_constraints">)`. `params` is the tool's server schema output (`PluginParamsMap` in [`server/src/schema.ts`](../server/src/schema.ts), imported as a type only, so zod never reaches the bundle) without `nodeId`, `nodeIds`, `componentId`, `rootId` and `fileKey`, which arrive as `nodeIds`. The server validated it on both the leader and follower paths, so don't re-check what the schema already enforces (types, enums, ranges, required fields, `.refine()` rules). Keep the checks the schema can't do:
   - safeguards such as `requireConfirm` and `run_script`'s `allowRemove` (the schema accepts `confirm: false`);
   - editor and document checks: node exists, supports the property, FigJam or Design only;
   - Figma rules beyond the schema, such as unique variant or mode names, and narrowing where the schema is looser than Figma's types (keyframe fields, animation props, effect fields per type);
   - `nodeIds` presence, since `nodeIds` stays a plain `string[]`.

   Return the data the agent needs to confirm the change, and throw an `Error` that names the tool and node on failure.

2. **Handle editor differences** with the guards in [`figma/editor.ts`](src/main/figma/editor.ts): `isFigJam()`, `requireFigJamApi()`, `requireFigmaDesign()` and `requirePrototypes()`. Don't check for Dev Mode yourself; the access kind does that.
3. **Choose the access kind:**
   - `read` inspects the document and runs everywhere;
   - `session` changes only the selection or viewport and also runs in Dev Mode;
   - `write` changes the document, so the dispatcher rejects it in Dev Mode before your handler runs.
4. **Register it** in [`registry.ts`](src/main/registry.ts) under its domain's comment. A `write` or `session` tool also goes in `WRITE_TOOLS` or `SESSION_TOOLS` in [`registry.test.ts`](src/main/registry.test.ts), which checks the registry against the server's `toolInputSchemas` and the access kinds.
5. **Add a colocated test** (`myTool.test.ts` next to `myTool.ts`) using `bun:test`. Test pure logic directly. For code that calls `figma`, install a fake with only the members it uses and remove it afterwards:

   ```ts
   Object.assign(globalThis, {
     figma: { editorType: "figma", getNodeByIdAsync: async () => node },
   });
   afterEach(() => Reflect.deleteProperty(globalThis, "figma"));
   ```

   [`styles/applyPaintStyle.test.ts`](src/main/styles/applyPaintStyle.test.ts) and [`layout/constraints.test.ts`](src/main/layout/constraints.test.ts) are good models for write tools.

## Verify locally

From `plugin/`:

```bash
bun test ./src/main               # unit tests
bun run tsc -p tsconfig.test.json # type-check tests and sources with Bun's types
bun run build                     # build dist/ for Figma
```

From the repository root, `bun run check` builds the server, type-checks and builds the plugin without the tests, and checks formatting.

Then, in the Figma desktop app, import `plugin/manifest.json`, point your AI tool at your local `server/dist/index.js` (see the README's Local development section) and call the tool in every editor it supports (Design, FigJam, Dev Mode), including at least one failure case. Check that the plugin window still shows its connection status and can collapse.

Update this guide when entry points, domain boundaries or verification commands change.
