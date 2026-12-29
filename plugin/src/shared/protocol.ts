/** A tool call relayed from the MCP server by the UI's WebSocket; `dispatch` checks it. */
export type ServerRequest = {
  /** Absent on older leaders, null when the caller omitted the key. */
  buzzFileKey?: string | null;
  type: string;
  requestId: string;
  nodeIds?: unknown;
  params?: unknown;
};

export type PluginResponse = {
  type: string;
  requestId: string;
  data?: unknown;
  error?: string;
};

export type PluginStatus = {
  fileName: string;
  fileKey: string;
  selectionCount: number;
};

/** Messages the UI posts to the plugin sandbox. */
export type UiMessage =
  | { type: "jump-to-node"; nodeId: string }
  | { type: "ui-ready" }
  | { type: "request-ui-state" }
  | { type: "set-ui-collapsed"; collapsed: boolean }
  | { type: "server-request"; payload: ServerRequest };

/** Messages the plugin sandbox posts to the UI. */
export type PluginMessage =
  | { type: "plugin-status"; payload: PluginStatus }
  | { type: "ui-collapse-state"; payload: { collapsed: boolean } }
  | { type: "jump-result"; error?: string }
  | PluginResponse;
