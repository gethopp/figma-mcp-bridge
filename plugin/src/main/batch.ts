type BatchFailure = { nodeId: string; error: string };

/**
 * Applies `apply` to each node. A single node returns its result or throws;
 * a batch keeps going past failures and reports them per node.
 */
export const runBatch = async <T extends object>(
  toolName: string,
  nodeIds: string[],
  apply: (nodeId: string) => Promise<T>
) => {
  if (nodeIds.length === 0) {
    throw new Error(`nodeIds is required for ${toolName}`);
  }
  if (nodeIds.length === 1) {
    return apply(nodeIds[0]);
  }
  const results: Array<T | BatchFailure> = [];
  for (const nodeId of nodeIds) {
    try {
      results.push(await apply(nodeId));
    } catch (error) {
      results.push({ nodeId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const failedCount = results.filter((result) => "error" in result).length;
  return { updatedCount: results.length - failedCount, failedCount, results };
};
