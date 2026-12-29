import type { PluginResponse, ServerRequest } from "../shared/protocol";
import { isBuzz, requireWritableEditor } from "./figma/editor";
import { isRecord } from "./params";
import { isRequestType, registry } from "./registry";

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

/** Runs a server request and wraps its result or error in the response envelope. */
export const dispatch = async (
  request: ServerRequest,
  currentFileKey?: string
): Promise<PluginResponse> => {
  const { type, requestId, nodeIds = [], params = {} } = request;
  try {
    if (!isRequestType(type)) {
      throw new Error(`Unknown request type: ${type}`);
    }
    if (isBuzz()) {
      // Shared tools like duplicate_nodes also exist on leaders that cannot route a resize.
      if (request.buzzFileKey === undefined) {
        throw new Error(
          `${type}: the connected MCP server lacks Buzz support. Update and restart all bridge processes, then reopen the plugin.`
        );
      }
      if (!request.buzzFileKey || request.buzzFileKey !== currentFileKey) {
        throw new Error(
          `${type}: Buzz requires the intended fileKey from list_files on every call, even with one file connected.`
        );
      }
    }
    const operation = registry[type];
    if (operation.access === "write") {
      requireWritableEditor(type);
    }
    if (!isStringList(nodeIds) || !isRecord(params)) {
      throw new Error(`${type}: malformed request (nodeIds must be strings, params an object)`);
    }
    // The server validates params against this tool's schema before sending them.
    const run = operation.run as (input: { nodeIds: string[]; params: unknown }) => unknown;
    const data = await run({ nodeIds, params });
    return { type, requestId, data };
  } catch (error) {
    return { type, requestId, error: error instanceof Error ? error.message : String(error) };
  }
};
