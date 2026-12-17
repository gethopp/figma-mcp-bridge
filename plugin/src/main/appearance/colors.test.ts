import { describe, expect, test } from "bun:test";
import { parseHexColor, toHex } from "./colors";

describe("parseHexColor", () => {
  test("parses six-digit hex with or without #", () => {
    expect(parseHexColor("#FF8000")).toEqual({ r: 1, g: 128 / 255, b: 0 });
    expect(parseHexColor("ff8000")).toEqual({ r: 1, g: 128 / 255, b: 0 });
  });

  test("expands three-digit shorthand", () => {
    expect(parseHexColor("#f80")).toEqual(parseHexColor("#ff8800"));
  });

  test("ignores surrounding whitespace", () => {
    expect(parseHexColor("  #000  ")).toEqual({ r: 0, g: 0, b: 0 });
  });

  test("rejects other lengths and non-hex digits", () => {
    for (const hex of ["", "#ff", "#ffff", "#ff00ff00", "#ggg", "#12345z"]) {
      expect(() => parseHexColor(hex)).toThrow(`Invalid hex color: ${hex}`);
    }
  });
});

describe("toHex", () => {
  test("rounds each channel to the nearest byte", () => {
    expect(toHex({ r: 0.5, g: 0.2, b: 1 })).toBe("#8033ff");
  });

  test("clamps channels outside 0–1", () => {
    expect(toHex({ r: 1.2, g: -0.1, b: 0 })).toBe("#ff0000");
  });

  test("round-trips parsed colors", () => {
    expect(toHex(parseHexColor("#1a2b3c"))).toBe("#1a2b3c");
  });
});
