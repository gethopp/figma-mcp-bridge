import { addLayersToFrame } from "../html-figma/figma";
import type { PluginResponse, ServerRequest } from "../shared/protocol";
import { isFigJam, requireFigJamApi, requireWritableEditor } from "./figma/editor";
import { getParentNodeById, getSceneNodeById, supportsChildren } from "./figma/lookup";
import { appendToParentIfProvided, positionNode, resizeNodeIfSupported } from "./figma/placement";
import { applySolidPaint } from "./appearance/fills";
import { solidPaint } from "./appearance/paints";
import { ensureFont } from "./text/fonts";

type RequestType =
  | "create_image"
  | "create_svg"
  | "create_sticky"
  | "create_connector"
  | "create_shape_with_text"
  | "import_html_layers"
  | "run_script"
  | "get_motion_styles"
  | "get_node_motion"
  | "apply_animation_style"
  | "remove_animation_style"
  | "apply_manual_keyframe_track"
  | "remove_manual_keyframe_track"
  | "set_timeline_duration";

const isMotionNode = (node: SceneNode): node is SceneNode & MotionNodeMixin =>
  "applyAnimationStyle" in node;

const decodeBase64ToBytes = (base64: string): Uint8Array => {
  try {
    return figma.base64Decode(base64);
  } catch {
    throw new Error("Invalid base64 image payload");
  }
};

const EDIT_REQUEST_TYPES: ReadonlySet<string> = new Set<RequestType>([
  "create_image",
  "create_svg",
  "create_sticky",
  "create_connector",
  "create_shape_with_text",
  "import_html_layers",
  "run_script",
  "apply_animation_style",
  "remove_animation_style",
  "apply_manual_keyframe_track",
  "remove_manual_keyframe_track",
  "set_timeline_duration",
]);

export const handleRequest = async (request: ServerRequest): Promise<PluginResponse> => {
  try {
    if (EDIT_REQUEST_TYPES.has(request.type)) {
      requireWritableEditor(request.type);
    }
    switch (request.type) {
      case "create_image": {
        const params = request.params ?? {};
        if (typeof params.imageBase64 !== "string" || params.imageBase64.length === 0) {
          throw new Error("imageBase64 is required for create_image");
        }

        const image = figma.createImage(decodeBase64ToBytes(params.imageBase64));
        const imageSize = await image.getSizeAsync();
        const node = figma.createRectangle();

        if (typeof params.name === "string") {
          node.name = params.name;
        }

        const aspectRatio = imageSize.width / imageSize.height;
        const width =
          typeof params.width === "number"
            ? params.width
            : typeof params.height === "number"
              ? params.height * aspectRatio
              : imageSize.width;
        const height =
          typeof params.height === "number"
            ? params.height
            : typeof params.width === "number"
              ? params.width / aspectRatio
              : imageSize.height;

        node.resize(width, height);
        node.fills = [
          {
            type: "IMAGE",
            imageHash: image.hash,
            scaleMode: params.scaleMode === "FIT" ? "FIT" : "FILL",
          },
        ];

        if (typeof params.cornerRadius === "number") {
          node.cornerRadius = params.cornerRadius;
        }

        await appendToParentIfProvided(node, params.parentId);
        positionNode(node, params.x, params.y);

        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: node.id,
            nodeName: node.name,
            parentId: node.parent?.id,
            x: node.x,
            y: node.y,
            width: node.width,
            height: node.height,
            imageHash: image.hash,
          },
        };
      }
      case "create_svg": {
        const params = request.params ?? {};
        if (typeof params.svgText !== "string" || params.svgText.trim().length === 0) {
          throw new Error("svgText is required for create_svg");
        }

        // Validate the destination before creating anything. createNodeFromSvg
        // immediately inserts a node on the current page, so resolving the
        // parent afterwards could leave an orphan behind when parentId is bad.
        const parent =
          typeof params.parentId === "string"
            ? await getParentNodeById(params.parentId)
            : undefined;

        const node = figma.createNodeFromSvg(params.svgText);
        try {
          if (typeof params.name === "string") {
            node.name = params.name;
          }

          resizeNodeIfSupported(node, params.width, params.height);
          parent?.appendChild(node);
          positionNode(node, params.x, params.y);
        } catch (error) {
          node.remove();
          throw error;
        }

        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: node.id,
            nodeName: node.name,
            nodeType: node.type,
            parentId: node.parent?.id,
            x: node.x,
            y: node.y,
            width: node.width,
            height: node.height,
            childCount: node.children.length,
          },
        };
      }
      case "create_sticky": {
        requireFigJamApi("create_sticky", "createSticky", figma.createSticky);

        const sticky = figma.createSticky();
        const params = request.params ?? {};

        if (typeof params.name === "string") {
          sticky.name = params.name;
        }
        if (typeof params.characters === "string") {
          try {
            const currentFont = sticky.text.fontName;
            if (typeof currentFont !== "symbol") {
              await figma.loadFontAsync(currentFont);
            }
            sticky.text.characters = params.characters;
          } catch (e) {
            sticky.remove();
            throw new Error(
              `Failed to set sticky text: ${e instanceof Error ? e.message : String(e)}`
            );
          }
        }

        if (typeof params.isWideWidth === "boolean") {
          sticky.isWideWidth = params.isWideWidth;
        }

        try {
          await appendToParentIfProvided(sticky, params.parentId);
        } catch (e) {
          sticky.remove();
          throw new Error(
            `Failed to append sticky to parent: ${e instanceof Error ? e.message : String(e)}`
          );
        }
        positionNode(sticky, params.x, params.y);

        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: sticky.id,
            nodeName: sticky.name,
            parentId: sticky.parent?.id,
            x: sticky.x,
            y: sticky.y,
            width: sticky.width,
            height: sticky.height,
          },
        };
      }
      case "create_shape_with_text": {
        requireFigJamApi(
          "create_shape_with_text",
          "createShapeWithText",
          figma.createShapeWithText
        );

        const params = request.params ?? {};
        const shape = figma.createShapeWithText();

        if (typeof params.name === "string") {
          shape.name = params.name;
        }

        if (typeof params.shapeType === "string") {
          shape.shapeType = params.shapeType as ShapeWithTextNode["shapeType"];
        }

        resizeNodeIfSupported(shape, params.width, params.height);

        if (typeof params.rotation === "number") {
          shape.rotation = params.rotation;
        }

        if (typeof params.fillHex === "string") {
          const fillOpacity =
            typeof params.fillOpacity === "number" ? params.fillOpacity : undefined;
          applySolidPaint(shape, params.fillHex, fillOpacity);
        }

        if (typeof params.strokeHex === "string") {
          const strokeOpacity =
            typeof params.strokeOpacity === "number" ? params.strokeOpacity : undefined;
          applySolidPaint(shape, params.strokeHex, strokeOpacity, "stroke");
        }
        if (typeof params.strokeWeight === "number") {
          shape.strokeWeight = params.strokeWeight;
        }

        if (typeof params.textFillHex === "string") {
          const textFillOpacity =
            typeof params.textFillOpacity === "number" ? params.textFillOpacity : undefined;
          shape.text.fills = [solidPaint(params.textFillHex, textFillOpacity)];
        }

        if (typeof params.characters === "string") {
          try {
            // The sublayer's current font must be loaded before any text edit.
            const currentFont = shape.text.fontName;
            if (typeof currentFont !== "symbol") {
              await figma.loadFontAsync(currentFont);
            }
            if (typeof params.fontFamily === "string" || typeof params.fontStyle === "string") {
              shape.text.fontName = await ensureFont(
                typeof params.fontFamily === "string" ? params.fontFamily : "Inter",
                typeof params.fontStyle === "string" ? params.fontStyle : "Regular"
              );
            }
            shape.text.characters = params.characters;
            if (typeof params.fontSize === "number") {
              shape.text.fontSize = params.fontSize;
            }
          } catch (e) {
            shape.remove();
            throw new Error(
              `Failed to set shape text: ${e instanceof Error ? e.message : String(e)}`
            );
          }
        }

        try {
          await appendToParentIfProvided(shape, params.parentId);
        } catch (e) {
          shape.remove();
          throw new Error(
            `Failed to append shape to parent: ${e instanceof Error ? e.message : String(e)}`
          );
        }
        positionNode(shape, params.x, params.y);

        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: shape.id,
            nodeName: shape.name,
            parentId: shape.parent?.id,
            shapeType: shape.shapeType,
            characters: shape.text.characters,
            x: shape.x,
            y: shape.y,
            width: shape.width,
            height: shape.height,
          },
        };
      }
      case "create_connector": {
        requireFigJamApi("create_connector", "createConnector", figma.createConnector);

        const connector = figma.createConnector();
        const params = request.params ?? {};

        if (typeof params.name === "string") {
          connector.name = params.name;
        }

        try {
          // Schema-level refines already require anchors to come with their
          // nodeId; this guard protects direct requests that skip them.
          const anchorMagnet = (
            anchor: unknown
          ): "NONE" | "AUTO" | "TOP" | "LEFT" | "BOTTOM" | "RIGHT" | "CENTER" => {
            if (anchor === "top") return "TOP";
            if (anchor === "bottom") return "BOTTOM";
            if (anchor === "left") return "LEFT";
            if (anchor === "right") return "RIGHT";
            return "AUTO";
          };

          // Set start endpoint
          if (typeof params.startNodeId === "string") {
            connector.connectorStart = {
              endpointNodeId: params.startNodeId,
              magnet: anchorMagnet(params.startAnchor),
            };
          } else if (params.startAnchor !== undefined) {
            throw new Error("startAnchor requires startNodeId");
          } else if (typeof params.startX === "number" && typeof params.startY === "number") {
            connector.connectorStart = {
              position: { x: params.startX, y: params.startY },
            };
          }

          // Set end endpoint
          if (typeof params.endNodeId === "string") {
            connector.connectorEnd = {
              endpointNodeId: params.endNodeId,
              magnet: anchorMagnet(params.endAnchor),
            };
          } else if (params.endAnchor !== undefined) {
            throw new Error("endAnchor requires endNodeId");
          } else if (typeof params.endX === "number" && typeof params.endY === "number") {
            connector.connectorEnd = {
              position: { x: params.endX, y: params.endY },
            };
          }

          // Set connector style
          if (typeof params.strokeWeight === "number") {
            connector.strokeWeight = params.strokeWeight;
          }
          if (typeof params.strokeHex === "string") {
            applySolidPaint(connector, params.strokeHex, undefined, "stroke");
          }

          await appendToParentIfProvided(connector, params.parentId);
        } catch (e) {
          connector.remove();
          throw new Error(
            `Failed to create connector: ${e instanceof Error ? e.message : String(e)}`
          );
        }

        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: connector.id,
            nodeName: connector.name,
            parentId: connector.parent?.id,
          },
        };
      }
      case "import_html_layers": {
        const params = request.params ?? {};
        const root = params.layers as
          { type?: unknown; width?: unknown; height?: unknown } | undefined;
        if (!root || typeof root !== "object" || typeof root.type !== "string") {
          throw new Error(
            "layers (an html-figma LayerNode tree) is required for import_html_layers"
          );
        }

        const wrapper = figma.createFrame();
        wrapper.name =
          typeof params.name === "string" && params.name.length > 0
            ? params.name
            : "imported layers";
        const rootWidth = typeof root.width === "number" ? root.width : 100;
        const rootHeight = typeof root.height === "number" ? root.height : 100;
        wrapper.resize(Math.max(rootWidth, 1), Math.max(rootHeight, 1));
        wrapper.fills = [];
        wrapper.clipsContent = true;
        // Same contract as the create_* tools: when parentId is given the
        // wrapper is appended into it and x/y are relative to that parent.
        await appendToParentIfProvided(wrapper, params.parentId);
        positionNode(wrapper, params.x, params.y);

        // html-figma catches per-layer render errors internally and keeps
        // going, so a failed layer would otherwise be silent. Count the tree
        // up front and compare with how many layers actually rendered.
        const countLayers = (layer: unknown): number => {
          if (!layer || typeof layer !== "object") return 0;
          const children = (layer as { children?: unknown }).children;
          let total = 1;
          if (Array.isArray(children)) {
            for (const child of children) total += countLayers(child);
          }
          return total;
        };
        const expectedLayerCount = countLayers(root);

        let layerCount = 0;
        // html-figma renderer: walks the tree, creates frames/text/rects/SVG
        // vectors, matches installed fonts (including weights carried by the
        // serialization), and resolves image fills.
        await addLayersToFrame([root as never], wrapper, () => {
          layerCount += 1;
        });

        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: wrapper.id,
            nodeName: wrapper.name,
            parentId: wrapper.parent?.id,
            x: wrapper.x,
            y: wrapper.y,
            width: wrapper.width,
            height: wrapper.height,
            layerCount,
            expectedLayerCount,
            ...(layerCount < expectedLayerCount
              ? {
                  warning: `Partial import: ${expectedLayerCount - layerCount} of ${expectedLayerCount} layers failed to render (see the plugin console for per-layer errors). Delete node ${wrapper.id} and retry if completeness matters.`,
                }
              : {}),
          },
        };
      }
      case "run_script": {
        const code = request.params?.code;
        if (typeof code !== "string" || code.trim() === "") {
          throw new Error("code is required for run_script");
        }
        // Cheap guard against accidental deletions; not a security boundary.
        if (/\.remove\s*(?:\?\.)?\s*\(/.test(code) && request.params?.allowRemove !== true) {
          throw new Error("run_script: code calls .remove(); pass allowRemove: true to confirm");
        }
        const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
        const result = await new AsyncFunction("figma", code)(figma);
        let serialized: string | undefined;
        try {
          // Symbols such as figma.mixed would otherwise be dropped or turned into null silently.
          serialized = JSON.stringify(result, (_key, value: unknown) => {
            if (typeof value === "symbol") {
              throw new TypeError("symbol");
            }
            return value;
          });
        } catch {
          throw new Error("run_script: return value must be JSON-serializable");
        }
        return {
          type: request.type,
          requestId: request.requestId,
          data: { result: serialized === undefined ? null : JSON.parse(serialized) },
        };
      }
      case "get_motion_styles": {
        if (isFigJam()) {
          throw new Error("Motion/animation is not available in FigJam");
        }
        const motion = figma.motion;
        if (!motion || typeof motion.figmaAnimationStyles !== "function") {
          throw new Error(
            "figma.motion.figmaAnimationStyles is not available in this Figma version"
          );
        }
        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            styles: motion.figmaAnimationStyles(),
          },
        };
      }
      case "get_node_motion": {
        if (isFigJam()) {
          throw new Error("Motion/animation is not available in FigJam");
        }
        const nodeId = request.nodeIds && request.nodeIds[0];
        if (!nodeId) throw new Error("nodeIds is required for get_node_motion");
        const node = await getSceneNodeById(nodeId);
        if (!isMotionNode(node)) {
          throw new Error(`Node does not support animations: ${nodeId}`);
        }
        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            animationStyles: node.animationStyles,
            animations: node.animations,
            manualKeyframeTracks: node.manualKeyframeTracks,
            timelines: node.timelines,
          },
        };
      }
      case "apply_animation_style": {
        if (isFigJam()) {
          throw new Error("Motion/animation is not available in FigJam");
        }
        const nodeId = request.nodeIds && request.nodeIds[0];
        if (!nodeId) throw new Error("nodeIds is required for apply_animation_style");
        const styleId = request.params?.styleId;
        if (typeof styleId !== "string")
          throw new Error("styleId is required for apply_animation_style");
        const node = await getSceneNodeById(nodeId);
        if (!isMotionNode(node)) {
          throw new Error(`Node does not support applyAnimationStyle: ${nodeId}`);
        }
        const animationStyleData = request.params?.animationStyleData as
          AnimationStyleConfiguration | undefined;
        node.applyAnimationStyle(styleId, animationStyleData);
        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: node.id,
            animationStyles: node.animationStyles,
          },
        };
      }
      case "remove_animation_style": {
        if (isFigJam()) {
          throw new Error("Motion/animation is not available in FigJam");
        }
        const nodeId = request.nodeIds && request.nodeIds[0];
        if (!nodeId) throw new Error("nodeIds is required for remove_animation_style");
        const node = await getSceneNodeById(nodeId);
        if (!isMotionNode(node)) {
          throw new Error(`Node does not support removeAnimationStyle: ${nodeId}`);
        }
        const animationStyleId = request.params?.animationStyleId;
        if (typeof animationStyleId === "string") {
          node.removeAnimationStyle(animationStyleId);
        } else {
          const appliedStyles = node.animationStyles || [];
          for (const style of appliedStyles) {
            node.removeAnimationStyle(style.id);
          }
        }
        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: node.id,
            animationStyles: node.animationStyles,
          },
        };
      }

      case "apply_manual_keyframe_track": {
        if (isFigJam()) {
          throw new Error("Motion/animation is not available in FigJam");
        }
        const nodeId = request.nodeIds && request.nodeIds[0];
        if (!nodeId) throw new Error("nodeIds is required for apply_manual_keyframe_track");
        const field = request.params?.field;
        const track = request.params?.track;
        if (!field || !track)
          throw new Error("field and track are required for apply_manual_keyframe_track");

        const node = await getSceneNodeById(nodeId);
        if (!isMotionNode(node)) {
          throw new Error(`Node does not support applyManualKeyframeTrack: ${nodeId}`);
        }
        node.applyManualKeyframeTrack(field as KeyframeField, track as ManualKeyframeTrackInput);
        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: node.id,
            manualKeyframeTracks: node.manualKeyframeTracks,
          },
        };
      }

      case "remove_manual_keyframe_track": {
        if (isFigJam()) {
          throw new Error("Motion/animation is not available in FigJam");
        }
        const nodeId = request.nodeIds && request.nodeIds[0];
        if (!nodeId) throw new Error("nodeIds is required for remove_manual_keyframe_track");
        const field = request.params?.field;
        if (!field) throw new Error("field is required for remove_manual_keyframe_track");

        const node = await getSceneNodeById(nodeId);
        if (!isMotionNode(node)) {
          throw new Error(`Node does not support removeManualKeyframeTrack: ${nodeId}`);
        }
        node.removeManualKeyframeTrack(field as KeyframeField);
        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: node.id,
            manualKeyframeTracks: node.manualKeyframeTracks,
          },
        };
      }

      case "set_timeline_duration": {
        if (isFigJam()) {
          throw new Error("Motion/animation is not available in FigJam");
        }
        const nodeId = request.nodeIds && request.nodeIds[0];
        if (!nodeId) throw new Error("nodeIds is required for set_timeline_duration");
        const timelineId = request.params?.timelineId;
        const duration = request.params?.duration;
        if (typeof timelineId !== "string" || typeof duration !== "number") {
          throw new Error("timelineId and duration are required for set_timeline_duration");
        }

        const node = await getSceneNodeById(nodeId);
        if (!isMotionNode(node)) {
          throw new Error(`Node does not support setTimelineDuration: ${nodeId}`);
        }
        node.setTimelineDuration(timelineId, duration);
        return {
          type: request.type,
          requestId: request.requestId,
          data: {
            nodeId: node.id,
            timelines: node.timelines,
          },
        };
      }
      default:
        throw new Error(`Unknown request type: ${request.type}`);
    }
  } catch (error) {
    return {
      type: request.type,
      requestId: request.requestId,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};
