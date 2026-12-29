import type { PluginMessage, UiMessage } from "../shared/protocol";
import { dispatch } from "./dispatch";
import { jumpToNode } from "./session/jumpToNode";

let cachedFallbackFileKey: string | null = null;

const generateFallbackFileKey = (): string => {
  const random = Math.random().toString(36).slice(2, 10);
  return `unsaved-${Date.now().toString(36)}-${random}`;
};

const getFileKey = (): string => {
  // figma.fileKey is available for saved files; otherwise we generate a
  // session-scoped fallback so unsaved files (and files with duplicate names)
  // still get a stable, unique identifier for this plugin instance.
  try {
    if (typeof figma.fileKey === "string" && figma.fileKey) {
      return figma.fileKey;
    }
  } catch {
    // fileKey may not be available in all contexts
  }
  if (!cachedFallbackFileKey) {
    cachedFallbackFileKey = generateFallbackFileKey();
    console.warn(
      `[figma-mcp-bridge] figma.fileKey unavailable for "${figma.root.name}". ` +
        `Using session fallback key "${cachedFallbackFileKey}". ` +
        `If you encounter this in a built plugin, please report at ` +
        `https://github.com/gethopp/figma-mcp-bridge/issues with steps to reproduce.`
    );
  }
  return cachedFallbackFileKey;
};

const sendStatus = () => {
  figma.ui.postMessage({
    type: "plugin-status",
    payload: {
      fileName: figma.root.name,
      fileKey: getFileKey(),
      selectionCount: figma.currentPage.selection.length,
    },
  } satisfies PluginMessage);
};

const UI_WIDTH = 320;
const UI_EXPANDED_HEIGHT = 234;
/** Just the status bar: the collapsed ("minimized") window. */
const UI_COLLAPSED_HEIGHT = 36;
const UI_COLLAPSED_KEY = "ui-collapsed";

let uiCollapsed = false;

const applyUiSize = () => {
  figma.ui.resize(UI_WIDTH, uiCollapsed ? UI_COLLAPSED_HEIGHT : UI_EXPANDED_HEIGHT);
};

const postUiCollapseState = () => {
  figma.ui.postMessage({
    type: "ui-collapse-state",
    payload: { collapsed: uiCollapsed },
  } satisfies PluginMessage);
};

// Start hidden so the window never flashes at full height before the stored
// collapsed state is restored. The iframe still loads and runs while hidden.
figma.showUI(__html__, { width: UI_WIDTH, height: UI_EXPANDED_HEIGHT, visible: false });

figma.clientStorage
  .getAsync(UI_COLLAPSED_KEY)
  .then((stored) => {
    uiCollapsed = stored === true;
  })
  .catch(() => {
    uiCollapsed = false;
  })
  .then(() => {
    applyUiSize();
    postUiCollapseState();
    figma.ui.show();
  });
sendStatus();

figma.on("selectionchange", () => {
  sendStatus();
});

figma.ui.onmessage = async (message: UiMessage) => {
  if (message.type === "ui-ready") {
    sendStatus();
    return;
  }

  if (message.type === "request-ui-state") {
    // The panel may mount after the initial status. It needs the file key to connect.
    sendStatus();
    postUiCollapseState();
    return;
  }

  if (message.type === "set-ui-collapsed") {
    uiCollapsed = message.collapsed === true;
    applyUiSize();
    figma.clientStorage.setAsync(UI_COLLAPSED_KEY, uiCollapsed).catch(() => {
      // Persisting the preference is best-effort; the window is already resized.
    });
    return;
  }

  if (message.type === "jump-to-node") {
    try {
      await jumpToNode(message.nodeId);
      figma.ui.postMessage({ type: "jump-result" } satisfies PluginMessage);
    } catch (err) {
      figma.ui.postMessage({
        type: "jump-result",
        error: err instanceof Error ? err.message : "Unable to jump to this node.",
      } satisfies PluginMessage);
    }
    return;
  }

  if (message.type === "server-request") {
    const response = await dispatch(message.payload, getFileKey());
    try {
      figma.ui.postMessage(response);
    } catch (err) {
      figma.ui.postMessage({
        type: response.type,
        requestId: response.requestId,
        error: err instanceof Error ? err.message : String(err),
      } satisfies PluginMessage);
    }
  }
};
