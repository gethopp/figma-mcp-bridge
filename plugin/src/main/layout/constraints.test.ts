import { afterEach, describe, expect, test } from "bun:test";
import { setNodeConstraints } from "./constraints";

type FakeParent = { id: string; type: string; layoutMode?: string; parent: FakeParent | null };

const page: FakeParent = { id: "0:1", type: "PAGE", parent: null };
const frame: FakeParent = { id: "1:1", type: "FRAME", layoutMode: "NONE", parent: page };
const autoLayoutFrame: FakeParent = {
  id: "1:2",
  type: "FRAME",
  layoutMode: "VERTICAL",
  parent: page,
};
const group: FakeParent = { id: "1:3", type: "GROUP", parent: frame };

const child = (id: string, parent: FakeParent, extra: object = {}) => ({
  id,
  name: `Layer ${id}`,
  type: "RECTANGLE",
  parent,
  constraints: { horizontal: "MIN", vertical: "MIN" },
  ...extra,
});

/** A node whose constraints setter fails once, as Figma can mid-batch. */
const rejectingChild = (id: string, parent: FakeParent) => {
  let constraints = { horizontal: "MIN", vertical: "MIN" };
  let rejected = false;
  return {
    id,
    name: `Layer ${id}`,
    type: "RECTANGLE",
    parent,
    get constraints() {
      return constraints;
    },
    set constraints(next) {
      if (!rejected) {
        rejected = true;
        throw new Error("Figma rejected the constraints");
      }
      constraints = next;
    },
  };
};

const installFigma = (nodes: { id: string }[], editorType = "figma") =>
  Object.assign(globalThis, {
    figma: {
      editorType,
      getNodeByIdAsync: async (id: string) => nodes.find((node) => node.id === id) ?? null,
    },
  });

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

describe("set_node_constraints", () => {
  test("sets the given axis, keeps the other and reports both states", async () => {
    installFigma([child("2:1", group)]);
    expect(
      await setNodeConstraints({ nodeIds: ["2:1"], params: { horizontal: "STRETCH" } })
    ).toEqual({
      nodeId: "2:1",
      nodeName: "Layer 2:1",
      previous: { horizontal: "MIN", vertical: "MIN" },
      constraints: { horizontal: "STRETCH", vertical: "MIN" },
    });
  });

  test("preflights the whole batch before writing anything", async () => {
    const first = child("2:1", frame);
    installFigma([first, child("2:2", autoLayoutFrame)]);
    await expect(
      setNodeConstraints({ nodeIds: ["2:1", "2:2"], params: { vertical: "MAX" } })
    ).rejects.toThrow(
      "Constraints are not effective for auto-layout children unless layoutPositioning is ABSOLUTE: 2:2"
    );
    expect(first.constraints).toEqual({ horizontal: "MIN", vertical: "MIN" });
  });

  test("accepts absolutely positioned auto-layout children", async () => {
    installFigma([child("2:2", autoLayoutFrame, { layoutPositioning: "ABSOLUTE" })]);
    expect(
      await setNodeConstraints({ nodeIds: ["2:2"], params: { vertical: "CENTER" } })
    ).toMatchObject({ constraints: { horizontal: "MIN", vertical: "CENTER" } });
  });

  test("rolls earlier nodes back when Figma rejects a later one", async () => {
    const first = child("2:1", frame);
    installFigma([first, rejectingChild("2:2", frame)]);
    await expect(
      setNodeConstraints({ nodeIds: ["2:1", "2:2"], params: { horizontal: "CENTER" } })
    ).rejects.toThrow("Figma rejected the constraints");
    expect(first.constraints).toEqual({ horizontal: "MIN", vertical: "MIN" });
  });

  test("rejects nodes outside a frame and invalid values", async () => {
    installFigma([child("2:9", page)]);
    await expect(
      setNodeConstraints({ nodeIds: ["2:9"], params: { horizontal: "MIN" } })
    ).rejects.toThrow("Constraints require a containing frame: 2:9");
    await expect(
      setNodeConstraints({ nodeIds: ["2:9"], params: { horizontal: "LEFT" } })
    ).rejects.toThrow("Invalid horizontal constraint: LEFT");
  });

  test("is not available in FigJam", async () => {
    installFigma([], "figjam");
    await expect(
      setNodeConstraints({ nodeIds: ["2:1"], params: { horizontal: "MIN" } })
    ).rejects.toThrow("set_node_constraints is not available in FigJam");
  });
});
