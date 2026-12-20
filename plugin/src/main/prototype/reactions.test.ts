import { afterEach, beforeEach, expect, test } from "bun:test";
import type { OperationInput } from "../registry";
import { setReactions } from "./reactions";

type Reaction = OperationInput<"set_reactions">["params"]["reactions"][number];
type Action = Reaction["actions"][number];

type FakeNode = { id: string; type: string; name: string; parent: FakeNode | null };

let nodes: Map<string, FakeNode>;
let source: FakeNode & {
  reactions: unknown[];
  setReactionsAsync(reactions: unknown[]): Promise<void>;
};
let rejectWith: Error | null;

const add = (id: string, type: string, parent: FakeNode | null) => {
  const node = { id, type, name: `${type} ${id}`, parent };
  nodes.set(id, node);
  return node;
};

const navigate = (
  destinationId: string,
  navigation: "NAVIGATE" | "CHANGE_TO" = "NAVIGATE"
): Action => ({
  type: "NODE",
  destinationId,
  navigation,
  transition: null,
});

beforeEach(() => {
  nodes = new Map();
  rejectWith = null;
  const page = add("0:1", "PAGE", null);
  add("1:1", "FRAME", page);
  const set = add("2:0", "COMPONENT_SET", page);
  add("2:1", "COMPONENT", set);
  source = {
    ...add("3:1", "INSTANCE", page),
    reactions: [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] }],
    setReactionsAsync: async (reactions) => {
      if (rejectWith) throw rejectWith;
      source.reactions = reactions;
    },
  };
  nodes.set(source.id, source);
  Object.assign(globalThis, {
    figma: {
      editorType: "figma",
      getNodeByIdAsync: async (id: string) => nodes.get(id) ?? null,
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("writes reactions read back from get_prototype_connections without the resolved fields", async () => {
  const reactions: Reaction[] = [
    {
      trigger: { type: "ON_CLICK" },
      actions: [{ ...navigate("1:1"), destination: { status: "resolved", id: "1:1" } }],
    },
  ];
  const result = await setReactions({ nodeIds: ["3:1"], params: { reactions } });
  expect(result).toMatchObject({
    nodeId: "3:1",
    previousReactions: [{ trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] }],
  });
  expect(source.reactions).toEqual([{ trigger: { type: "ON_CLICK" }, actions: [navigate("1:1")] }]);
});

test("accepts CHANGE_TO to a variant", async () => {
  const reactions: Reaction[] = [
    { trigger: { type: "ON_HOVER" }, actions: [navigate("2:1", "CHANGE_TO")] },
  ];
  await setReactions({ nodeIds: ["3:1"], params: { reactions } });
  expect(source.reactions).toEqual(reactions);
});

test("rejects missing destinations and CHANGE_TO to a non-variant before writing", async () => {
  const write = (action: Action) =>
    setReactions({
      nodeIds: ["3:1"],
      params: { reactions: [{ trigger: { type: "ON_CLICK" }, actions: [action] }] },
    });
  await expect(write(navigate("9:9"))).rejects.toThrow("set_reactions: destination 9:9 not found");
  await expect(write(navigate("1:1", "CHANGE_TO"))).rejects.toThrow(
    "CHANGE_TO needs a variant as destination, but 1:1 is a FRAME"
  );
  expect(source.reactions).toEqual([
    { trigger: { type: "ON_CLICK" }, actions: [{ type: "BACK" }] },
  ]);
});

test("adds the node and a hint to Figma's validation error", async () => {
  rejectWith = new Error('Property "reactions" failed validation');
  const reactions: Reaction[] = [{ trigger: { type: "ON_CLICK" }, actions: [navigate("1:1")] }];
  await expect(setReactions({ nodeIds: ["3:1"], params: { reactions } })).rejects.toThrow(
    'set_reactions on 3:1: Property "reactions" failed validation. Figma rejects unknown keys'
  );
});

test("is not available in FigJam", async () => {
  Object.assign(globalThis, { figma: { editorType: "figjam" } });
  await expect(setReactions({ nodeIds: ["3:1"], params: { reactions: [] } })).rejects.toThrow(
    "set_reactions is not available in FigJam"
  );
});
