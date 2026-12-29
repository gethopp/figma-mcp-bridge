import type { ParamlessToolName, PluginParamsMap, PluginToolName } from "./schema.js";
import type { BridgeResponse, ConnectedFile, RPCRequest, RPCResponse } from "./types.js";

/**
 * Follower proxies MCP tool calls to the leader via HTTP /rpc.
 */
export class Follower {
  constructor(private leaderUrl: string) {}

  send(
    requestType: ParamlessToolName,
    nodeIds?: string[],
    fileKey?: string
  ): Promise<BridgeResponse> {
    return this.request(requestType, nodeIds, undefined, fileKey);
  }

  sendWithParams<K extends PluginToolName>(
    requestType: K,
    nodeIds: string[] | undefined,
    params: PluginParamsMap[K],
    fileKey?: string
  ): Promise<BridgeResponse> {
    return this.request(requestType, nodeIds, params, fileKey);
  }

  private async request(
    requestType: PluginToolName,
    nodeIds?: string[],
    params?: Record<string, unknown>,
    fileKey?: string
  ): Promise<BridgeResponse> {
    const rpcReq: RPCRequest = { tool: requestType };
    // Forward [] too: the leader re-validates, and set_selection requires nodeIds ([] clears).
    if (nodeIds) rpcReq.nodeIds = nodeIds;
    if (params && Object.keys(params).length > 0) rpcReq.params = params;
    if (fileKey) rpcReq.fileKey = fileKey;

    const response = await fetch(`${this.leaderUrl}/rpc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(rpcReq),
      signal: AbortSignal.timeout(210_000),
    });

    if (!response.ok) {
      // The leader answers validation failures with a 400 whose body names the
      // offending field — surface it instead of a bare status code (#35).
      const body = (await response.json().catch(() => null)) as RPCResponse | null;
      if (requestType.includes("buzz") && body?.error === `Unknown tool: ${requestType}`) {
        throw new Error(
          `${requestType}: the active bridge leader lacks Buzz support. Update and restart all bridge processes, then reopen the plugin.`
        );
      }
      throw new Error(body?.error ?? `Leader returned status ${response.status}`);
    }

    const rpcResp = (await response.json()) as RPCResponse;

    if (rpcResp.error) {
      throw new Error(rpcResp.error);
    }

    return {
      type: requestType,
      requestId: "",
      data: rpcResp.data,
    };
  }

  async listConnectedFiles(): Promise<ConnectedFile[]> {
    const response = await fetch(`${this.leaderUrl}/rpc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tool: "list_files" } as RPCRequest),
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) {
      throw new Error(`Leader returned status ${response.status}`);
    }

    const rpcResp = (await response.json()) as RPCResponse;
    if (rpcResp.error) {
      throw new Error(rpcResp.error);
    }

    return (rpcResp.data as ConnectedFile[]) ?? [];
  }

  async ping(): Promise<boolean> {
    try {
      const response = await fetch(`${this.leaderUrl}/ping`, {
        signal: AbortSignal.timeout(2_000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
