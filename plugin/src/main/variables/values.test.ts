import { describe, expect, test } from "bun:test";
import { serializeValuesByMode, serializeVariableValue } from "./values";

describe("serializeVariableValue", () => {
  test("passes primitives through", () => {
    expect(serializeVariableValue(8)).toBe(8);
    expect(serializeVariableValue("Inter")).toBe("Inter");
    expect(serializeVariableValue(false)).toBe(false);
  });

  test("keeps the target id of an alias and adds its name when known", () => {
    expect(serializeVariableValue({ type: "VARIABLE_ALIAS", id: "VariableID:1:2" })).toEqual({
      type: "VARIABLE_ALIAS",
      id: "VariableID:1:2",
    });
    expect(
      serializeVariableValue({ type: "VARIABLE_ALIAS", id: "VariableID:1:2" }, (id) =>
        id === "VariableID:1:2" ? "color/accent/primary" : undefined
      )
    ).toEqual({ type: "VARIABLE_ALIAS", id: "VariableID:1:2", aliasName: "color/accent/primary" });
  });

  test("tags colors and defaults RGB alpha to 1", () => {
    expect(serializeVariableValue({ r: 1, g: 0.5, b: 0 })).toEqual({
      type: "COLOR",
      r: 1,
      g: 0.5,
      b: 0,
      a: 1,
    });
    expect(serializeVariableValue({ r: 0, g: 0, b: 0, a: 0.25 })).toEqual({
      type: "COLOR",
      r: 0,
      g: 0,
      b: 0,
      a: 0.25,
    });
  });
});

test("serializeValuesByMode keeps mode ids as keys", () => {
  expect(
    serializeValuesByMode({
      "1:0": { r: 1, g: 1, b: 1 },
      "1:1": { type: "VARIABLE_ALIAS", id: "VariableID:9:9" },
    })
  ).toEqual({
    "1:0": { type: "COLOR", r: 1, g: 1, b: 1, a: 1 },
    "1:1": { type: "VARIABLE_ALIAS", id: "VariableID:9:9" },
  });
});
