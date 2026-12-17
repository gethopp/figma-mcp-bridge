import { setEffects } from "./appearance/effects";
import { setGradientFill, setSolidFill } from "./appearance/fills";
import { setStrokeProperties } from "./appearance/strokes";
import { createComponentFromNode } from "./components/fromNode";
import { combineAsVariants } from "./components/variants";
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
} satisfies Record<string, Operation>;

export type RequestType = keyof typeof registry;

export const isRequestType = (type: string): type is RequestType =>
  Object.prototype.hasOwnProperty.call(registry, type);
