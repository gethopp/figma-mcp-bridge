import type { OperationInput } from "./registry";

export const runScript = async ({ params }: OperationInput) => {
  const code = params.code;
  if (typeof code !== "string" || code.trim() === "") {
    throw new Error("code is required for run_script");
  }
  // Cheap guard against accidental deletions; not a security boundary.
  if (/\.remove\s*(?:\?\.)?\s*\(/.test(code) && params.allowRemove !== true) {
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
  return { result: serialized === undefined ? null : JSON.parse(serialized) };
};
