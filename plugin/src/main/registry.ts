import type { PluginParamsMap, PluginToolName } from "../../../server/src/schema";
import { setEffects } from "./appearance/effects";
import { clearPaints, setGradientFill, setSolidFill } from "./appearance/fills";
import { setStrokeProperties } from "./appearance/strokes";
import { getBuzzAssets, getBuzzAssetContent, smartResizeBuzzAsset } from "./buzz/assets";
import { createComponentFromNode } from "./components/fromNode";
import { createInstance, setInstanceProperties } from "./components/instances";
import {
  addComponentProperty,
  deleteComponentProperty,
  editComponentProperty,
} from "./components/properties";
import { combineAsVariants, createVariantMatrix } from "./components/variants";
import { getDesignContext, getDocument, getNode } from "./document/inspect";
import { getLayoutTree } from "./document/layoutTree";
import { createPage, getMetadata } from "./document/pages";
import { getScreenshot } from "./document/screenshot";
import { createConnector } from "./figjam/connectors";
import { createShapeWithText } from "./figjam/shapesWithText";
import { createSticky } from "./figjam/stickies";
import { importHtmlLayers } from "./imports/htmlLayers";
import { createImage, setImageFill } from "./imports/image";
import { createSvg } from "./imports/svg";
import { applyAnimationStyle, removeAnimationStyle } from "./motion/animationStyles";
import { getMotionStyles, getNodeMotion } from "./motion/inspect";
import { applyManualKeyframeTrack, removeManualKeyframeTrack } from "./motion/keyframes";
import { setTimelineDuration } from "./motion/timelines";
import { getPrototypeConnections, tracePrototypeFlow } from "./prototype/connections";
import { setFlowStartingPoints } from "./prototype/flows";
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
import { setLayoutSizing } from "./layout/sizing";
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
import {
  createEffectStyle,
  createPaintStyle,
  createTextStyle,
  deleteStyles,
  updateStyle,
} from "./styles/createStyles";
import { applyEffectStyle, applyTextStyle } from "./styles/linkStyle";
import { getStyles } from "./styles/localStyles";
import { setTextContent } from "./text/content";
import { createText } from "./text/createText";
import { setTextProperties } from "./text/properties";
import {
  createVariableCollection,
  createVariables,
  deleteVariables,
  updateVariableCollection,
  updateVariables,
} from "./variables/authoring";
import { bindVariables, setVariableMode } from "./variables/bindings";
import { getVariableDefs } from "./variables/collections";

/**
 * - `read`: inspects the document; allowed everywhere.
 * - `session`: changes only the user's selection or viewport; allowed in Dev Mode.
 * - `write`: changes the document; blocked in Dev Mode.
 */
export type Access = "read" | "session" | "write";

export type OperationInput<K extends PluginToolName> = {
  nodeIds: string[];
  params: PluginParamsMap[K];
};

export type Operation<K extends PluginToolName> = {
  access: Access;
  run: (input: OperationInput<K>) => unknown;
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
  set_layout_sizing: { access: "write", run: setLayoutSizing },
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
  clear_paints: { access: "write", run: clearPaints },

  // styles
  get_styles: { access: "read", run: getStyles },
  apply_paint_style: { access: "write", run: applyPaintStyle },
  apply_text_style: { access: "write", run: applyTextStyle },
  apply_effect_style: { access: "write", run: applyEffectStyle },
  create_paint_style: { access: "write", run: createPaintStyle },
  create_text_style: { access: "write", run: createTextStyle },
  create_effect_style: { access: "write", run: createEffectStyle },
  update_style: { access: "write", run: updateStyle },
  delete_styles: { access: "write", run: deleteStyles },

  // variables
  get_variable_defs: { access: "read", run: getVariableDefs },
  create_variable_collection: { access: "write", run: createVariableCollection },
  update_variable_collection: { access: "write", run: updateVariableCollection },
  create_variables: { access: "write", run: createVariables },
  update_variables: { access: "write", run: updateVariables },
  delete_variables: { access: "write", run: deleteVariables },
  bind_variables: { access: "write", run: bindVariables },
  set_variable_mode: { access: "write", run: setVariableMode },

  // text
  create_text: { access: "write", run: createText },
  set_text_content: { access: "write", run: setTextContent },
  set_text_properties: { access: "write", run: setTextProperties },

  // components
  create_component_from_node: { access: "write", run: createComponentFromNode },
  combine_as_variants: { access: "write", run: combineAsVariants },
  create_variant_matrix: { access: "write", run: createVariantMatrix },
  add_component_property: { access: "write", run: addComponentProperty },
  edit_component_property: { access: "write", run: editComponentProperty },
  delete_component_property: { access: "write", run: deleteComponentProperty },
  create_instance: { access: "write", run: createInstance },
  set_instance_properties: { access: "write", run: setInstanceProperties },

  // prototype
  get_prototype_connections: { access: "read", run: getPrototypeConnections },
  trace_prototype_flow: { access: "read", run: tracePrototypeFlow },
  set_reactions: { access: "write", run: setReactions },
  set_flow_starting_points: { access: "write", run: setFlowStartingPoints },

  // session
  get_selection: { access: "read", run: getSelection },
  set_selection: { access: "session", run: setSelection },
  scroll_and_zoom_into_view: { access: "session", run: scrollAndZoomIntoView },

  // buzz
  get_buzz_assets: { access: "read", run: getBuzzAssets },
  get_buzz_asset_content: { access: "read", run: getBuzzAssetContent },
  smart_resize_buzz_asset: { access: "write", run: smartResizeBuzzAsset },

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
  set_image_fill: { access: "write", run: setImageFill },
  create_svg: { access: "write", run: createSvg },
  import_html_layers: { access: "write", run: importHtmlLayers },

  // scripting
  run_script: { access: "write", run: runScript },
} satisfies { [K in PluginToolName]: Operation<K> };

export const isRequestType = (type: string): type is PluginToolName =>
  Object.prototype.hasOwnProperty.call(registry, type);
