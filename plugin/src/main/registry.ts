import { setEffects } from "./appearance/effects";
import { setGradientFill, setSolidFill } from "./appearance/fills";
import { setStrokeProperties } from "./appearance/strokes";
import { createComponentFromNode } from "./components/fromNode";
import { combineAsVariants } from "./components/variants";
import { getDesignContext, getDocument, getNode } from "./document/inspect";
import { getLayoutTree } from "./document/layoutTree";
import { createPage, getMetadata } from "./document/pages";
import { getScreenshot } from "./document/screenshot";
import { createConnector } from "./figjam/connectors";
import { createShapeWithText } from "./figjam/shapesWithText";
import { createSticky } from "./figjam/stickies";
import { importHtmlLayers } from "./imports/htmlLayers";
import { createImage } from "./imports/image";
import { createSvg } from "./imports/svg";
import { applyAnimationStyle, removeAnimationStyle } from "./motion/animationStyles";
import { getMotionStyles, getNodeMotion } from "./motion/inspect";
import { applyManualKeyframeTrack, removeManualKeyframeTrack } from "./motion/keyframes";
import { setTimelineDuration } from "./motion/timelines";
import { getPrototypeConnections, tracePrototypeFlow } from "./prototype/connections";
import { setReactions } from "./prototype/reactions";
import {
  alignToGrid,
  distributeHorizontally,
  distributeVertically,
  placeBelow,
  placeRightOf,
} from "./layout/arrange";
import { setAutoLayout } from "./layout/autoLayout";
import { setNodeConstraints } from "./layout/constraints";
import { fitToContent } from "./layout/fitToContent";
import { createFrame, createSection } from "./nodes/containers";
import { deleteNodes } from "./nodes/deleteNodes";
import { duplicateNodes, duplicateWithOffset } from "./nodes/duplicate";
import { groupNodes, reparentNodes, ungroupNode } from "./nodes/hierarchy";
import { setNodeProperties, setNodeVisibility } from "./nodes/properties";
import { createShape } from "./nodes/shapes";
import { runScript } from "./runScript";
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

  // nodes
  create_frame: { access: "write", run: createFrame },
  create_section: { access: "write", run: createSection },
  create_shape: { access: "write", run: createShape },
  set_node_properties: { access: "write", run: setNodeProperties },
  set_node_visibility: { access: "write", run: setNodeVisibility },
  duplicate_nodes: { access: "write", run: duplicateNodes },
  duplicate_with_offset: { access: "write", run: duplicateWithOffset },
  reparent_nodes: { access: "write", run: reparentNodes },
  group_nodes: { access: "write", run: groupNodes },
  ungroup_node: { access: "write", run: ungroupNode },
  delete_nodes: { access: "write", run: deleteNodes },

  // layout
  set_node_constraints: { access: "write", run: setNodeConstraints },
  set_auto_layout: { access: "write", run: setAutoLayout },
  fit_to_content: { access: "write", run: fitToContent },
  distribute_horizontally: { access: "write", run: distributeHorizontally },
  distribute_vertically: { access: "write", run: distributeVertically },
  align_to_grid: { access: "write", run: alignToGrid },
  place_below: { access: "write", run: placeBelow },
  place_right_of: { access: "write", run: placeRightOf },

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

  // figjam
  create_sticky: { access: "write", run: createSticky },
  create_shape_with_text: { access: "write", run: createShapeWithText },
  create_connector: { access: "write", run: createConnector },

  // motion
  get_motion_styles: { access: "read", run: getMotionStyles },
  get_node_motion: { access: "read", run: getNodeMotion },
  apply_animation_style: { access: "write", run: applyAnimationStyle },
  remove_animation_style: { access: "write", run: removeAnimationStyle },
  apply_manual_keyframe_track: { access: "write", run: applyManualKeyframeTrack },
  remove_manual_keyframe_track: { access: "write", run: removeManualKeyframeTrack },
  set_timeline_duration: { access: "write", run: setTimelineDuration },

  // imports
  create_image: { access: "write", run: createImage },
  create_svg: { access: "write", run: createSvg },
  import_html_layers: { access: "write", run: importHtmlLayers },

  // scripting
  run_script: { access: "write", run: runScript },
} satisfies Record<string, Operation>;

export type RequestType = keyof typeof registry;

export const isRequestType = (type: string): type is RequestType =>
  Object.prototype.hasOwnProperty.call(registry, type);
