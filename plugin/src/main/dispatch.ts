import type { PluginResponse, ServerRequest } from "../shared/protocol";
import { requireWritableEditor } from "./figma/editor";
import { isRequestType, registry } from "./registry";
import type { Operation } from "./registry";

/** Runs a server request and wraps its result or error in the response envelope. */
export const dispatch = async (request: ServerRequest): Promise<PluginResponse> => {
  const { type, requestId } = request;
  try {
    if (!isRequestType(type)) {
      throw new Error(`Unknown request type: ${type}`);
    }
    const operation: Operation = registry[type];
    if (operation.access === "write") {
      requireWritableEditor(type);
    }
    const data = await operation.run({
      nodeIds: request.nodeIds ?? [],
      params: request.params ?? {},
    });
    return { type, requestId, data };
  } catch (error) {
    return { type, requestId, error: error instanceof Error ? error.message : String(error) };
  }
};
