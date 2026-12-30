# Figma MCP Bridge

[![Pairing with Hopp](https://gethopp.app/git/hopp-shield.svg?ref=hopp-repo)](https://gethopp.app)

- [Demo](#demo)
- [Quick Start](#quick-start)
- [Available Tools](#available-tools)
  - [Inspect the document](#inspect-the-document)
  - [Selection and viewport](#selection-and-viewport)
  - [Pages, frames and nodes](#pages-frames-and-nodes)
  - [Text](#text)
  - [Layout and arrangement](#layout-and-arrangement)
  - [Fills, strokes and effects](#fills-strokes-and-effects)
  - [Styles and variables](#styles-and-variables)
  - [Components](#components)
  - [Prototyping](#prototyping)
  - [Figma Buzz assets](#figma-buzz-assets)
  - [FigJam boards](#figjam-boards)
  - [Images, SVG and HTML import](#images-svg-and-html-import)
  - [Motion (beta)](#motion-beta)
  - [Scripting](#scripting)
- [Local development](#local-development)
- [Structure](#structure)
- [How it works](#how-it-works)

<br/>

<img src="https://raw.githubusercontent.com/gethopp/figma-mcp-bridge/main/logo.png" alt="Figma MCP Bridge" align="center" />

<br/>

> [!NOTE]  
> Requires the Figma desktop app (macOS/Windows). The browser version of Figma does not support importing development plugins.

While other amazing Figma MCP servers like [Figma-Context-MCP](https://github.com/GLips/Figma-Context-MCP/) exist, one issues is the [API limiting](https://github.com/GLips/Figma-Context-MCP/issues/258) for free users.

The limit for free accounts is 6 requests per month, yes **per month**.

Figma MCP Bridge is a solution to this problem. It is a plugin + MCP server that streams live Figma document data to AI tools without hitting Figma API rate limits, so its Figma MCP for the rest of us ✊

It supports **multiple Figma files connected simultaneously**; open the plugin in each file and your AI agent can query any of them by `fileKey`. Single-file setups work exactly as before with no changes required.

It also includes a small, opt-in set of **write tools** for safe agent-driven edits — see [Available Tools](#available-tools) below.

## Demo

[Watch a demo of building a UI in Cursor with Figma MCP Bridge](https://youtu.be/ouygIhFBx0g)

[![Watch the video](https://img.youtube.com/vi/ouygIhFBx0g/maxresdefault.jpg)](https://youtu.be/ouygIhFBx0g)

## Quick Start

### 1. Add the MCP server to your favourite AI tool

Add the following to your AI tool's MCP configuration (e.g. Cursor, Windsurf, Claude Desktop):

```json
{
  "figma-bridge": {
    "command": "npx",
    "args": ["-y", "@gethopp/figma-mcp-bridge"]
  }
}
```

That's it — no binaries to download or install.

### 2. Add the Figma plugin

Download the plugin from the [latest release](https://github.com/gethopp/figma-mcp-bridge/releases) page, then in Figma go to `Plugins > Development > Import plugin from manifest` and select the `manifest.json` file from the `plugin/` folder. The same plugin runs in Figma design files, Dev Mode (read-only), FigJam boards, and Figma Buzz files.

### 3. Start using it 🎉

Open a Figma file, run the plugin, and start prompting your AI tool. The MCP server will automatically connect to the plugin.

To work across multiple files, just open the plugin in each Figma file. The bridge keeps all connections active and your AI agent can target any of them by `fileKey`.

If you want to know more about how it works, read the [How it works](#how-it-works) section.

## Available Tools

Tools are grouped by what they work on. Call `list_files` to see the connected files and their keys. Pass the intended `fileKey` on every document call in Buzz or when several files are connected.

The plugin runs in Figma Design, Dev Mode, FigJam and [Figma Buzz](#figma-buzz-assets). Each group starts with a **Works in** line, following these rules:

- **Read tools** inspect the document. Some reads are specific to an editor.
- **Write tools** change the document. Dev Mode is read-only, so they return a clear error there, and the current user needs edit access to the file. Unless a group says otherwise, they work in Figma Design and FigJam.
- **Selection and viewport tools** only change what the user sees, so they also work in Dev Mode.

### Inspect the document

**Works in:** Figma Design, Dev Mode, FigJam and Buzz (read-only).

| Tool                 | Description                                                            |
| -------------------- | ---------------------------------------------------------------------- |
| `list_files`         | List all connected Figma files (supports multi-file workflows)         |
| `get_metadata`       | Get file name, pages, and current page info                            |
| `get_document`       | Get the current Figma page document tree                               |
| `get_node`           | Get a specific Figma node by ID (colon format, e.g. `4029:12345`)      |
| `get_design_context` | Get a depth-limited tree optimized for understanding design context    |
| `get_layout_tree`    | Read absolute transforms and layout bounds for every node under a root |
| `get_screenshot`     | Export nodes as PNG/SVG/JPG/PDF (base64-encoded)                       |
| `save_screenshots`   | Export and save screenshots directly to the local filesystem           |

- `get_layout_tree` and `get_screenshot` are separate calls, so the document can change between them.
- `get_screenshot` accepts `nodeId` or `nodeIds`; omit both to export the current selection.
- `save_screenshots` writes only inside the MCP server's working directory and refuses to replace an existing file unless the item sets `overwrite: true`.
- `get_screenshot` and `save_screenshots` report the node's `width`/`height`, not the image's. A PNG or JPG is about `width × scale` by `height × scale` pixels, larger when effects such as shadows extend past the node.
- `get_node` with `includePrototype: true` also returns the node's prototype interactions (see [Prototyping](#prototyping)).

### Selection and viewport

**Works in:** Figma Design, Dev Mode and FigJam. These tools never change the document.

| Tool                        | Description                                  |
| --------------------------- | -------------------------------------------- |
| `get_selection`             | Get the currently selected nodes in Figma    |
| `set_selection`             | Set the page selection to a list of node IDs |
| `scroll_and_zoom_into_view` | Frame the viewport around the given nodes    |

### Pages, frames and nodes

**Works in:** Figma Design and FigJam. See [Figma Buzz assets](#figma-buzz-assets) for frame creation and duplication in Buzz.

| Tool                    | Description                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `create_page`           | Create a new page in the document, optionally switching to it                                            |
| `create_frame`          | Create a new frame, optionally under a parent                                                            |
| `create_section`        | Create a section — a named, resizable container (Figma and FigJam)                                       |
| `create_shape`          | Create a rectangle, ellipse, or line                                                                     |
| `set_node_properties`   | Patch common node properties: name, position, size, visibility, opacity, corner radius (single or batch) |
| `set_node_visibility`   | Show or hide specific nodes                                                                              |
| `duplicate_nodes`       | Duplicate nodes in place                                                                                 |
| `duplicate_with_offset` | Duplicate nodes and move each duplicate by a fixed offset                                                |
| `reparent_nodes`        | Move nodes into another parent                                                                           |
| `group_nodes`           | Wrap a list of nodes (sharing a parent) in a new group                                                   |
| `ungroup_node`          | Ungroup a group or frame — children move up to its parent                                                |
| `delete_nodes`          | Delete nodes with explicit confirmation                                                                  |

- `create_page` returns the new page's ID — pass it as `parentId` to `create_frame` / `create_text` / `create_shape` / `create_image` to author content on that page without switching the editor.
- `set_node_properties` accepts either `nodeId` or a `nodeIds` array to apply the same property changes to several nodes in one call.
- `duplicate_nodes` and `duplicate_with_offset` place each copy right after its original in the same parent, so the offset is in that parent's coordinates. Layers inside an instance cannot be duplicated; duplicate the instance instead.
- `delete_nodes` is intentionally gated behind `confirm: true`.

### Text

**Works in:** Figma Design and FigJam.

| Tool                  | Description                                                                         |
| --------------------- | ----------------------------------------------------------------------------------- |
| `create_text`         | Create a new text node                                                              |
| `set_text_content`    | Replace the contents of a text node (TEXT, FigJam sticky, or shape label)           |
| `set_text_properties` | Patch font, size, alignment, auto-resize, color, and bounds on text nodes/sublayers |

- `set_text_content` / `set_text_properties` edit a TEXT node's content directly, or the text sublayer of a FigJam STICKY / SHAPE_WITH_TEXT node. Alignment and auto-resize are TEXT-node-only — they return a clear error on stickies and shapes (x/y/width/height still apply to the containing node).
- Text edits automatically load the fonts currently used by the target text node before applying the new content.
- New text nodes default to `Inter Regular` unless a font is provided.

### Layout and arrangement

**Works in:** Figma Design and FigJam, except `set_auto_layout`, `set_layout_sizing` and `set_node_constraints`, which are Figma Design only.

| Tool                      | Description                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `set_auto_layout`         | Configure auto-layout direction, padding, gap, alignment, sizing, and wrap (not sections) |
| `set_layout_sizing`       | Set horizontal/vertical sizing to Fixed, Hug, or Fill (single or batch)                   |
| `set_node_constraints`    | Set native Figma constraints (horizontal/vertical) for one or multiple compatible nodes   |
| `fit_to_content`          | Resize a SECTION around its children with optional padding                                |
| `distribute_horizontally` | Space 3+ nodes with equal horizontal gaps (first/last stay fixed)                         |
| `distribute_vertically`   | Space 3+ nodes with equal vertical gaps (first/last stay fixed)                           |
| `align_to_grid`           | Snap node positions to a grid of the given size                                           |
| `place_below`             | Move a node below another with gap and start/center alignment                             |
| `place_right_of`          | Move a node to the right of another with gap and start/center alignment                   |

- `set_auto_layout` targets frames; SECTION nodes have no auto-layout in Figma's API and return an explicit error.
- `set_layout_sizing` accepts `nodeId` or `nodeIds` with `horizontal` and/or `vertical` (`FIXED`, `HUG`, `FILL`). `HUG` needs an auto-layout frame or a text node; `FILL` needs a child of an auto-layout frame that is not absolutely positioned. The response reports previous and applied sizing and the resulting size, with per-node errors for batches.
- `set_node_constraints` accepts `nodeId` or `nodeIds` with `horizontal` and/or `vertical` (`MIN`, `MAX`, `CENTER`, `STRETCH`, `SCALE`). `MIN` means Left/Top, `MAX` Right/Bottom, and `STRETCH` Left & Right/Top & Bottom. Unspecified axes are preserved. It requires nodes inside a Figma frame, component, or instance; Auto Layout children must use absolute positioning. The response reports previous and applied constraints.
- `fit_to_content` works on SECTION nodes only (Figma's API exposes no equivalent for other containers): it shifts children so their bounding box starts at `padding` and resizes the section to bbox + 2×padding.

### Fills, strokes and effects

**Works in:** Figma Design and FigJam.

| Tool                    | Description                                                                   |
| ----------------------- | ----------------------------------------------------------------------------- |
| `set_solid_fill`        | Replace a node's fill or stroke with a single solid paint                     |
| `set_gradient_fill`     | Replace a node's fill or stroke with a linear/radial/angular/diamond gradient |
| `clear_paints`          | Remove every fill or stroke from one or more nodes                            |
| `set_stroke_properties` | Patch stroke weight (overall or per side), align, dash pattern, cap, and join |
| `set_effects`           | Replace a node's effects list (drop/inner shadows, layer/background blurs)    |

- `clear_paints` accepts `nodeId` or `nodeIds` and `target` (`fill` default, or `stroke`). It also unlinks any paint style on that target and returns `previousPaints` per node so they can be restored.
- `set_stroke_properties` takes `strokeTopWeight`, `strokeRightWeight`, `strokeBottomWeight` and `strokeLeftWeight` for single-side borders. They apply after `strokeWeight` and only work on frames, components, instances, and rectangles.

### Styles and variables

**Works in:** `get_styles` and `get_variable_defs` are read-only and work everywhere; FigJam exposes fewer styles and may return no variables. Every other tool in this group is Figma Design only.

| Tool                         | Description                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------- |
| `get_styles`                 | Get all local paint, text, effect, and grid styles                                                  |
| `get_variable_defs`          | Get all variable collections, modes, and values (design tokens)                                     |
| `create_variable_collection` | Create a local variable collection with named modes (e.g. Light and Dark)                           |
| `update_variable_collection` | Rename a collection, or rename, add, and remove its modes                                           |
| `create_variables`           | Create up to 200 COLOR/FLOAT/STRING/BOOLEAN variables with per-mode values or aliases               |
| `update_variables`           | Rename variables or change their values, aliases, scopes, and descriptions                          |
| `delete_variables`           | Delete variables, or a whole collection, with explicit confirmation                                 |
| `bind_variables`             | Bind variables to node sizes, spacing, radii, strokes, opacity, text, typography, and solid paints  |
| `set_variable_mode`          | Pin a collection's mode (e.g. Theme = Dark) on frames, sections, or pages                           |
| `create_paint_style`         | Create a local Paint Style from a solid or gradient paint, optionally bound to color variables      |
| `create_text_style`          | Create a local Text Style, with a reported fallback when the font style is missing                  |
| `create_effect_style`        | Create a local Effect Style from shadows and blurs                                                  |
| `update_style`               | Rename a local style or change its description or values                                            |
| `delete_styles`              | Delete local styles with explicit confirmation                                                      |
| `apply_paint_style`          | Link local Figma Paint Styles to fills or strokes (single or batch), preserving the native style ID |
| `apply_text_style`           | Link a local Text Style to text nodes (single or batch)                                             |
| `apply_effect_style`         | Link a local Effect Style to nodes (single or batch)                                                |

- Variables, collections, modes, and styles can be referenced by ID or by exact name. A name that matches several items is rejected with the candidate IDs, and library (non-local) styles and variables are not supported.
- `create_variables` and `update_variables` take an `items` list of up to 200 entries and validate all of it before writing anything. Values go in `valuesByMode` (keyed by mode name or ID) and/or `value` for every mode; colors are `#RRGGBB` or `{ hex, opacity }`, and `{ alias: "other/variable" }` references another variable of the same type, including one created earlier in the same call. `scopes` controls where Figma's pickers offer the variable; `GAP` covers both auto-layout gap and padding, since Figma has no separate padding scope.
- `bind_variables` accepts `nodeId` or `nodeIds` and a `bindings` map from field to variable (or `null` to unbind). `padding`, `paddingX` and `paddingY` bind several sides at once; `fills` and `strokes` bind the color of the solid paint at `paintIndex` (default 0), creating one if the slot is empty. Gap and padding bindings are rejected where they would have no effect: padding needs auto layout, `itemSpacing` needs horizontal or vertical auto layout (grids use `gridRowGap` and `gridColumnGap`), and `counterAxisSpacing` also needs `layoutWrap: WRAP`. Binding `fontFamily` or `fontStyle` loads the font the variable resolves to on that node first and fails if it is not available. Type mismatches are rejected, and a variable whose scopes exclude the field is bound with a warning. Each binding is read back and reported with the previous one.
- `update_variable_collection` needs `confirm: true` to remove modes, since their values are deleted with them; renaming or adding modes needs no confirmation. Modes are removed before new ones are added, so a mode can be replaced on a plan that caps the number of modes.
- `set_variable_mode` takes `mode: null` to go back to inheriting the parent's mode.
- `create_paint_style` takes exactly one of `solid` or `gradient`. Colors are a hex value or a COLOR `variable`; linear gradients accept a CSS-style `angle` (0 points up, 90 runs left to right) or Figma's `gradientTransform`. `create_text_style` loads the font first; if the exact style is missing, it uses a style of the same family that differs only in spacing or case and reports it as `fontFallback`, and otherwise lists the family's available styles. Style names must be unique; use `update_style` to change an existing one.
- `update_style` rejects fields that do not belong to the style's type (for example `fontSize` on an effect style) and returns the previous values. `delete_styles` and `delete_variables` require `confirm: true`; nodes keep the last values but lose the link.
- `apply_paint_style` accepts `nodeId` or `nodeIds`, a local `styleId` (ID from `get_styles` or exact name), and `target` (`fill` default, or `stroke`). It applies the native style (replacing paints on the selected target) and reports the linked ID; a batch reports successes and per-node errors. `apply_text_style` only accepts TEXT nodes, and `apply_effect_style` any node with effects. None of them import shared libraries or style individual text ranges.
- `get_node` and `get_design_context` report style links (`styles.fillStyleId`, `strokeStyleId`, `textStyleId`, `effectStyleId`, `gridStyleId`), variable bindings (`styles.boundVariables`), pinned modes (`styles.explicitVariableModes`), and component property references, for independent verification. An empty ID means unlinked; `mixed` means the property has mixed values across the node.

### Components

**Works in:** Figma Design only.

| Tool                         | Description                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------- |
| `create_component_from_node` | Convert a frame (or other eligible node) into a Component in place            |
| `combine_as_variants`        | Combine Components into a Component Set (Variants) and lay the variants out   |
| `create_variant_matrix`      | Build every variant combination from one Component, laid out as a grid        |
| `add_component_property`     | Add a text, boolean, instance-swap, or variant property and bind it to layers |
| `edit_component_property`    | Rename a component property or change its default or preferred values         |
| `delete_component_property`  | Delete a component property with explicit confirmation                        |
| `create_instance`            | Place an instance of a Component or a chosen variant, with property values    |
| `set_instance_properties`    | Set variant, text, boolean, and instance-swap values on instances             |

- `create_component_from_node` converts one node in place and returns its new `nodeId` (the old ID no longer exists). An optional `name` such as `State=Hover` prepares it for `combine_as_variants`. It rejects nodes that are already components or component sets, or that sit inside a component, component set, or instance.
- `combine_as_variants` takes 2+ `nodeIds` of components that are not already in a set and creates the set under `parentId` (default: the first component's parent). Figma stacks the variants at (0,0), so the tool lays them out in a `ROW` (default), `COLUMN` or `GRID` with `gap` (default 100) and 20 px padding, then resizes the set. `GRID` puts `columns` variants per row (default: the number of values of the first variant property). It returns the set ID and each variant's ID and position.
- `create_variant_matrix` takes a standalone component and `axes` such as `{ "Type": ["Primary", "Secondary"], "State": ["Default", "Hover"] }` (up to 100 combinations). The component becomes the first variant and the others start as copies of it, laid out with the first property across and the rest down. If Figma rejects the set, the copies are removed and the component keeps its name.
- Component properties live on the component set, so the property tools reject a variant and point to its set. Properties are referenced by display name (`Label`) or full key (`Label#12:3`). `add_component_property` can bind the new property to layers inside the component with `bindTo`: TEXT sets a text layer's characters, BOOLEAN its visibility, and INSTANCE_SWAP which component a nested instance shows. An INSTANCE_SWAP target must be an instance, so make a swappable icon its own component and place it with `create_instance` before converting the parent. Figma does not let a VARIANT property's default be edited (it is the top-left variant) or the property be deleted this way; `delete_component_property` requires `confirm: true`.
- `create_instance` uses a component set's default variant unless `variant` picks another, and accepts `properties`, `parentId`, `x`, `y`, and `name`. `set_instance_properties` accepts `nodeId` or `nodeIds`, reads each value back, and returns the previous properties.

### Prototyping

**Works in:** `get_prototype_connections` and `trace_prototype_flow` are read-only and work in Figma Design and Dev Mode. `set_reactions` and `set_flow_starting_points` are Figma Design only. All four are unavailable in FigJam and Buzz.

| Tool                        | Description                                                             |
| --------------------------- | ----------------------------------------------------------------------- |
| `get_prototype_connections` | Read prototype interactions on a node and its descendants               |
| `trace_prototype_flow`      | Trace prototype navigation between screens                              |
| `set_reactions`             | Replace the prototype interactions on a node (e.g. on-click navigation) |
| `set_flow_starting_points`  | Replace a page's prototype flow starting points                         |

- Reactions are Figma's own trigger and action data, with destinations, variables, and modes resolved to names.
- Flow edges list their enclosing branch `conditions` from outermost to innermost (`null` marks an else branch).
- Observed `AFTER_TIMEOUT` values are in seconds (for example, `0.8` for 800 ms).
- `set_reactions` replaces every reaction on one node with the given list (`[]` clears them) and returns `previousReactions` so the old set can be restored. Each reaction needs a `trigger` (or `null`) and at least one action. `NODE` actions are checked in full: `navigation` defaults to `NAVIGATE`, `transition` to `null` (instant), a transition's `easing` to `EASE_OUT` (a bare name such as `"EASE_OUT"` is accepted) and its `duration` to `0.3` seconds, and directional transitions get `matchLayers: false`. Destinations must exist, and `CHANGE_TO` (variant interactions such as hover states) must point at a variant. Reactions read with `get_prototype_connections` can be passed back as they are; the resolved names are dropped before writing. Figma validates the other action types.
- `set_flow_starting_points` replaces the flows on `pageId` (default: the current page) with a list of `{ nodeId, name }`; `[]` removes them all. Each frame must sit at the top level of the page or inside sections only. The response includes `previousFlows`.

### Figma Buzz assets

**Works in:** Figma Buzz only. Open the plugin and call `list_files`. Pass the same `fileKey` on every call, including `get_metadata`, `create_frame` and `duplicate_nodes`, even with one file connected. Check that `get_metadata` reports `editorType: "buzz"`. If the key disappears, identify the intended file again before continuing.

Update the plugin and restart all bridge processes together. An older process can own the plugin connection even if your MCP client lists the new tools. Buzz rejects requests from leaders that cannot forward explicit file keys.

| Tool                      | Description                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `get_buzz_assets`         | Read the grid by row, asset IDs, names, types, dimensions, view and focused asset ID |
| `get_buzz_asset_content`  | Read one asset's text and media fields, including layer IDs where available          |
| `smart_resize_buzz_asset` | Adapt one grid asset in place and return the previous and resulting dimensions       |

Before making a variant, check that `get_buzz_assets` returns `canSmartResize: true`. Pass an asset ID from `get_buzz_assets` in the `nodeIds` array of `duplicate_nodes`. Pass the copy's `nodeId` and positive pixel `width` and `height` to `smart_resize_buzz_asset`. Only grid assets can be resized this way. Use `get_node` to inspect individual layers.

A timeout or disconnect can leave an edit running in Figma. A grid snapshot can miss a copy that the original batch creates later. The bridge has no batch status or cancellation tool. If you cannot confirm that the original operation has finished or stopped, do not retry. Once confirmed, check the intended file’s grid and dimensions and retry only unfinished work. Successful copies remain in place if a later item fails.

Buzz does not support `create_page`. Call `create_frame` without a parent to append a grid asset. Pass its ID as `parentId` for nested frames, text, shapes and images. [Buzz controls grid placement](https://developers.figma.com/docs/plugins/working-in-buzz/), so omit `x` and `y` on new assets and use `duplicate_nodes` for grid copies. Nested layers still accept pixel positions.

### FigJam boards

**Works in:** FigJam only. `create_section` and the [Text](#text) tools also work on boards.

| Tool                     | Description                                                                      |
| ------------------------ | -------------------------------------------------------------------------------- |
| `create_sticky`          | Create a sticky note in FigJam                                                   |
| `create_shape_with_text` | Create a FigJam shape with its own text label (SHAPE_WITH_TEXT), incl. text fill |
| `create_connector`       | Create a connector between two nodes in FigJam, with attachment anchors          |

### Images, SVG and HTML import

**Works in:** Figma Design and FigJam.

| Tool                 | Description                                                                          |
| -------------------- | ------------------------------------------------------------------------------------ |
| `create_image`       | Create an image-backed rectangle from a local path, URL, or data URI                 |
| `set_image_fill`     | Replace the fills of existing nodes with an image (single or batch)                  |
| `create_svg`         | Import raw SVG markup or a workspace-local SVG file as editable vector layers        |
| `import_html_layers` | Bulk-import an html-figma layer tree (JSON) as frames, text, rectangles, and vectors |

- `create_image` reads local paths relative to the MCP server working directory unless you pass an absolute path.
- `set_image_fill` takes the same `source` as `create_image`, `nodeId` or `nodeIds`, and `scaleMode` (`FILL` default, `FIT`, `CROP`, `TILE`). The image is uploaded once for the whole batch, and the response includes each node's previous fills and the image hash.
- `create_svg` accepts raw `<svg>` markup or a local SVG path inside the MCP server working directory. SVG payloads are limited to 2 MiB.
- `import_html_layers` takes a JSON file produced by [html-figma](https://github.com/sergcen/html-to-figma)'s browser `htmlToFigma()`. The path resolves relative to the MCP server working directory and must stay inside it, even when absolute. Everything lands inside one wrapper frame, and the response reports `layerCount` against `expectedLayerCount` so partial imports are visible.

### Motion (beta)

**Works in:** `get_motion_styles` and `get_node_motion` are read-only and work in Figma Design and Dev Mode; the other motion tools are Figma Design only. All of them return a clear error in FigJam and Buzz.

| Tool                           | Description                                           |
| ------------------------------ | ----------------------------------------------------- |
| `get_motion_styles`            | List all available animation presets                  |
| `get_node_motion`              | Read a node's current animation styles and properties |
| `apply_animation_style`        | Apply a preset animation style to a node              |
| `remove_animation_style`       | Remove an applied animation style from a node         |
| `apply_manual_keyframe_track`  | Apply a manual keyframe track to a node property      |
| `remove_manual_keyframe_track` | Remove a manual keyframe track from a node property   |
| `set_timeline_duration`        | Set the duration of a timeline in seconds             |

- `apply_animation_style` picks the preset with `styleId` (from `get_motion_styles`). The optional `animationStyleData` follows Figma's shape, `{ type?, duration?, timelineOffset?, props? }` in seconds: preset options such as `direction` or `distance` go under `props`, and giving each node a larger `timelineOffset` staggers them. Misplaced options are rejected with the expected shape.

### Scripting

**Works in:** Figma Design and FigJam, once enabled.

| Tool         | Description                                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------- |
| `run_script` | Run Plugin API JavaScript in the plugin sandbox (opt-in, see [Enabling `run_script`](#enabling-run_script)) |

- `run_script` executes arbitrary JavaScript in the open file, so it is off unless the MCP server runs with `FIGMA_BRIDGE_ENABLE_RUN_SCRIPT=1`. The code is the body of an async function with `figma` in scope, and its `return` value must be JSON-serializable. Code that calls `.remove()` is rejected unless `allowRemove: true` is passed; this guards against accidental deletions and is not a security boundary. The server stops waiting after 3 minutes, but a script stuck in a loop keeps the plugin busy until it is closed.

#### Enabling `run_script`

`run_script` is off by default. To turn it on, add `FIGMA_BRIDGE_ENABLE_RUN_SCRIPT` to the server's `env` in your MCP configuration and restart your AI tool:

```json
{
  "figma-bridge": {
    "command": "npx",
    "args": ["-y", "@gethopp/figma-mcp-bridge"],
    "env": {
      "FIGMA_BRIDGE_ENABLE_RUN_SCRIPT": "1"
    }
  }
}
```

If several AI tools run the bridge at the same time, set the variable in each of their configurations. Only one bridge process talks to Figma at a time, and it rejects `run_script` unless it was started with the variable.

### What You Can Build

With the current write surface, an agent can build a basic slide deck in a new empty Figma file: create slide frames, style titles and body copy, lay out rectangles/ellipses/lines for cards and dividers, duplicate slide templates, reparent content into the right frame, and adjust common geometry/visual properties — including solid/gradient paints, shadows and blurs, stroke geometry, and auto-layout configuration.

An agent can also build a small design system natively: variable collections with light and dark modes, tokens bound to spacing, radii, typography and colors, paint, text and effect styles, components with properties, full variant matrices, instances, and prototype flows.

Not supported yet: per-segment text styling, vector boolean operations, and library (team) components, styles, and variables.

## Local development

This repo uses [Bun](https://bun.sh) as its package manager and script runner throughout. Install it first if you don't have it.

#### 1. Clone this repository locally

```bash
git clone git@github.com:gethopp/figma-mcp-bridge.git
```

#### 2. Install root tooling

Install the root dependencies once. This runs Husky's `prepare` script, which installs the Git pre-commit hook that formats staged files with Prettier.

```bash
cd figma-mcp-bridge && bun install
```

#### 3. Build the server

```bash
cd server && bun install && bun run build
```

#### 4. Build the plugin

```bash
cd plugin && bun install && bun run build
```

#### 5. Add the MCP server to your favourite AI tool

For local development, add the following to your AI tool's MCP config:

```json
{
  "figma-bridge": {
    "command": "node",
    "args": ["/path/to/figma-mcp-bridge/server/dist/index.js"]
  }
}
```

### Code style

The repo is formatted with [Prettier](https://prettier.io) (config in `.prettierrc`). A Husky pre-commit hook runs `lint-staged`, which formats only your staged files, so commits stay formatted automatically. You can also run it manually:

```bash
bun run format        # format the whole repo
bun run format:check  # verify formatting without writing (useful in CI)
```

## Structure

To work on the plugin, start with [plugin/AGENTS.md](plugin/AGENTS.md). It follows one request from the UI to its handler and explains where new tools go.

```
Figma-MCP-Bridge/
├── plugin/   # Figma plugin (TypeScript/React)
│   └── src/
│       ├── main/     # Sandbox: entry point, dispatcher, operation registry, one folder per Figma domain
│       ├── ui/       # Plugin window: WebSocket relay to the MCP server
│       └── shared/   # Message types shared by the UI and the sandbox
└── server/   # MCP server (TypeScript/Node.js)
    └── src/
        ├── index.ts      # Entry point
        ├── bridge.ts     # WebSocket bridge to Figma plugin
        ├── leader.ts     # Leader: HTTP server + bridge
        ├── follower.ts   # Follower: proxies to leader via HTTP
        ├── node.ts       # Dynamic leader/follower role switching
        ├── election.ts   # Leader election & health monitoring
        ├── tools.ts      # MCP tool definitions
        └── types.ts      # Shared types
```

## How it works

There are two main components to the Figma MCP Bridge:

### 1. The Figma Plugin

The Figma plugin is the user interface for the Figma MCP Bridge. You run this inside the Figma file you want to use the MCP server for, and its responsible for getting you all the information you need.

### 2. The MCP Server

The MCP server is the core of the Figma MCP Bridge. It maintains a registry of WebSocket connections keyed by `fileKey`, so multiple Figma files can be connected simultaneously. The server is responsible for:

- Handling WebSocket connections from one or more Figma plugin instances
- Routing tool calls to the correct file based on `fileKey`
- Forwarding responses back to the AI client
- Handling leader election (as we can have only one WS connection to an MCP server at a time)

The leader listens on `127.0.0.1` only. Its endpoints have no authentication, so other machines on the network must not reach them. If the plugin runs on another host (for example, the MCP server runs in a VM or a container), set `FIGMA_BRIDGE_HOST=0.0.0.0` (or `::`) in the MCP server environment. Use this only on a network that you trust.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           FIGMA (Desktop app)                               │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │                         Figma Plugin                                  │  │
│  │                    (TypeScript/React)                                 │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      │ WebSocket
                                      │ (ws://localhost:1994/ws)
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                          PRIMARY MCP SERVER                                 │
│                         (Leader on :1994)                                   │
│  ┌─────────────────────────────────────────────────────────────────────┐    │
│  │  Bridge                                    Endpoints:               │    │
│  │  • Manages WebSocket conn                  • /ws    (plugin)        │    │
│  │  • Forwards requests to plugin             • /ping  (health)        │    │
│  │  • Routes responses back                   • /rpc   (followers)     │    │
│  └─────────────────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────────────────┘
                           ▲                              ▲
                           │ HTTP /rpc                    │ HTTP /rpc
                           │ POST requests                │ POST requests
                           │                              │
         ┌─────────────────┴───────────┐    ┌─────────────┴───────────────┐
         │    FOLLOWER MCP SERVER 1    │    │    FOLLOWER MCP SERVER 2    │
         │                             │    │                             │
         │  • Pings leader /ping       │    │  • Pings leader /ping       │
         │  • Forwards tool calls      │    │  • Forwards tool calls      │
         │    via HTTP /rpc            │    │    via HTTP /rpc            │
         │  • If leader dies →         │    │  • If leader dies →         │
         │    attempts takeover        │    │    attempts takeover        │
         └─────────────────────────────┘    └─────────────────────────────┘
                    ▲                                      ▲
                    │                                      │
                    │ MCP Protocol                         │ MCP Protocol
                    │ (stdio)                              │ (stdio)
                    ▼                                      ▼
         ┌─────────────────────────────┐    ┌─────────────────────────────┐
         │      AI Tool / IDE 1        │    │      AI Tool / IDE 2        │
         │      (e.g., Cursor)         │    │      (e.g., Cursor)         │
         └─────────────────────────────┘    └─────────────────────────────┘
```
