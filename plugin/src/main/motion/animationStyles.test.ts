import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { applyAnimationStyle, readAnimationStyleData } from "./animationStyles";

let applied: { styleId: string; data: unknown }[];
let figmaError: string | null;

beforeEach(() => {
  applied = [];
  figmaError = null;
  const node = {
    id: "1:1",
    type: "FRAME",
    animationStyles: [],
    applyAnimationStyle(styleId: string, data: unknown) {
      if (figmaError) throw new Error(figmaError);
      applied.push({ styleId, data });
      return "applied-1";
    },
  };
  Object.assign(globalThis, {
    figma: {
      editorType: "figma",
      getNodeByIdAsync: async (id: string) => (id === node.id ? node : null),
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

describe("readAnimationStyleData", () => {
  test("keeps preset options under props and drops unset fields", () => {
    expect(
      readAnimationStyleData({
        duration: 0.4,
        timelineOffset: 0.08,
        props: { direction: "up", distance: 24 },
      })
    ).toEqual({ duration: 0.4, timelineOffset: 0.08, props: { direction: "up", distance: 24 } });
    expect(readAnimationStyleData({ type: "CUSTOM", timelineOffset: 1 })).toEqual({
      type: "CUSTOM",
      timelineOffset: 1,
    });
    expect(readAnimationStyleData(undefined)).toBeUndefined();
  });

  test("points preset options at props and the preset at styleId", () => {
    expect(() => readAnimationStyleData({ direction: "up" })).toThrow(
      "apply_animation_style: unexpected animationStyleData field direction"
    );
    expect(() => readAnimationStyleData({ type: "fadeIn" })).toThrow(
      'animationStyleData.type must be "FIGMA" or "CUSTOM", not "fadeIn"; choose the preset with styleId'
    );
    expect(() => readAnimationStyleData({ type: "CUSTOM", duration: 1 })).toThrow(
      "a CUSTOM animation style accepts only timelineOffset"
    );
    expect(() => readAnimationStyleData({ duration: -1 })).toThrow(
      "animationStyleData.duration must be a non-negative number"
    );
  });
});

describe("apply_animation_style", () => {
  test("passes the narrowed configuration to Figma", async () => {
    await applyAnimationStyle({
      nodeIds: ["1:1"],
      params: { styleId: "fade", animationStyleData: { props: { direction: "up" } } },
    });
    expect(applied).toEqual([{ styleId: "fade", data: { props: { direction: "up" } } }]);
  });

  test("names the tool, the node and the expected shape when Figma rejects it", async () => {
    figmaError = "Expected .props.distance to be a number";
    await expect(
      applyAnimationStyle({
        nodeIds: ["1:1"],
        params: { styleId: "fade", animationStyleData: { props: { distance: "far" } } },
      })
    ).rejects.toThrow(
      "apply_animation_style failed on 1:1: Expected .props.distance to be a number. animationStyleData is"
    );
  });
});
