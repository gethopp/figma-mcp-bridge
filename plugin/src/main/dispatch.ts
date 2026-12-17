import type { PluginResponse, ServerRequest } from "../shared/protocol";
import { requireWritableEditor } from "./figma/editor";
import { handleRequest as handleLegacyRequest } from "./legacy";
import { isRequestType, registry } from "./registry";
import type { Operation } from "./registry";

export const dispatch = async (request: ServerRequest): Promise<PluginResponse> => {
  const { type, requestId } = request;
  if (!isRequestType(type)) {
    return handleLegacyRequest(request);
  }
  try {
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
