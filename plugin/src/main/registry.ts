import { getVariableDefs } from "./variables/collections";

/**
 * - `read`: inspects the document; allowed everywhere.
 * - `session`: changes only the user's selection or viewport; allowed in Dev Mode.
 * - `write`: changes the document; blocked in Dev Mode.
 */
export type Access = "read" | "session" | "write";

export type OperationInput = {
  nodeIds: string[];
  params: Record<string, unknown>;
};

export type Operation = {
  access: Access;
  run: (input: OperationInput) => unknown;
};

export const registry = {
  get_variable_defs: { access: "read", run: getVariableDefs },
} satisfies Record<string, Operation>;

export type RequestType = keyof typeof registry;

export const isRequestType = (type: string): type is RequestType =>
  Object.prototype.hasOwnProperty.call(registry, type);
