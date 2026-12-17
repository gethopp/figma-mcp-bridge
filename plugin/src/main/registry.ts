import { setEffects } from "./appearance/effects";
import { setGradientFill, setSolidFill } from "./appearance/fills";
import { setStrokeProperties } from "./appearance/strokes";
import { createComponentFromNode } from "./components/fromNode";
import { combineAsVariants } from "./components/variants";
import { getDesignContext, getDocument, getNode } from "./document/inspect";
import { getLayoutTree } from "./document/layoutTree";
import { createPage, getMetadata } from "./document/pages";
import { getScreenshot } from "./document/screenshot";
import { getPrototypeConnections, tracePrototypeFlow } from "./prototype/connections";
import { setReactions } from "./prototype/reactions";
import { getSelection, setSelection } from "./session/selection";
import { scrollAndZoomIntoView } from "./session/viewport";
import { applyPaintStyle } from "./styles/applyPaintStyle";
import { getStyles } from "./styles/localStyles";
import { setTextContent } from "./text/content";
import { createText } from "./text/createText";
import { setTextProperties } from "./text/properties";
import { getVariableDefs } from "./variables/collections";

/**
 * - `read`: inspects the document; allowed everywhere.
 * - `session`: changes only the user's selection or viewport; allowed in Dev Mode.
 * - `write`: changes the document; blocked in Dev Mode.
 */
export type Access = "read" | "session" | "write";

export type OperationInput = {
  nodeIds: string[];
  params: Record<string, unknown>;
};

export type Operation = {
  access: Access;
  run: (input: OperationInput) => unknown;
};

export const registry = {
  // document
  get_document: { access: "read", run: getDocument },
  get_node: { access: "read", run: getNode },
  get_design_context: { access: "read", run: getDesignContext },
  get_layout_tree: { access: "read", run: getLayoutTree },
  get_screenshot: { access: "read", run: getScreenshot },
  get_metadata: { access: "read", run: getMetadata },
  create_page: { access: "write", run: createPage },

  // appearance
  set_solid_fill: { access: "write", run: setSolidFill },
  set_gradient_fill: { access: "write", run: setGradientFill },
  set_stroke_properties: { access: "write", run: setStrokeProperties },
  set_effects: { access: "write", run: setEffects },

  // styles
  get_styles: { access: "read", run: getStyles },
  apply_paint_style: { access: "write", run: applyPaintStyle },

  // variables
  get_variable_defs: { access: "read", run: getVariableDefs },

  // text
  create_text: { access: "write", run: createText },
  set_text_content: { access: "write", run: setTextContent },
  set_text_properties: { access: "write", run: setTextProperties },

  // components
  create_component_from_node: { access: "write", run: createComponentFromNode },
  combine_as_variants: { access: "write", run: combineAsVariants },

  // prototype
  get_prototype_connections: { access: "read", run: getPrototypeConnections },
  trace_prototype_flow: { access: "read", run: tracePrototypeFlow },
  set_reactions: { access: "write", run: setReactions },

  // session
  get_selection: { access: "read", run: getSelection },
  set_selection: { access: "session", run: setSelection },
  scroll_and_zoom_into_view: { access: "session", run: scrollAndZoomIntoView },
} satisfies Record<string, Operation>;

export type RequestType = keyof typeof registry;

export const isRequestType = (type: string): type is RequestType =>
  Object.prototype.hasOwnProperty.call(registry, type);
