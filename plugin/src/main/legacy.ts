import type { PluginResponse, ServerRequest } from "../shared/protocol";

export const handleRequest = async (request: ServerRequest): Promise<PluginResponse> => {
  try {
    switch (request.type) {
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
