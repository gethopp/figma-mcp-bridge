import { afterEach, beforeEach, expect, test } from "bun:test";
import { setImageFill } from "./image";

let nodes: Map<string, { id: string; type: string; name: string; [field: string]: unknown }>;
let createdImages: number;

beforeEach(() => {
  createdImages = 0;
  nodes = new Map([
    ["1:1", { id: "1:1", type: "RECTANGLE", name: "Avatar", fills: [] }],
    ["1:2", { id: "1:2", type: "GROUP", name: "Group" }],
  ]);
  Object.assign(globalThis, {
    figma: {
      getNodeByIdAsync: async (id: string) => nodes.get(id) ?? null,
      base64Decode: (value: string) => {
        if (value === "!") throw new Error("bad base64");
        return new Uint8Array([1, 2, 3]);
      },
      createImage: () => {
        createdImages++;
        return { hash: "hash-1" };
      },
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("set_image_fill uploads the image once and fills every node with it", async () => {
  const result = await setImageFill({
    nodeIds: ["1:1", "1:2"],
    params: { imageBase64: "AAA", scaleMode: "FIT" },
  });
  expect(createdImages).toBe(1);
  expect(nodes.get("1:1")?.fills).toEqual([
    { type: "IMAGE", imageHash: "hash-1", scaleMode: "FIT" },
  ]);
  expect(result).toMatchObject({
    updatedCount: 1,
    failedCount: 1,
    results: [
      { nodeId: "1:1", previousFills: [], imageHash: "hash-1", scaleMode: "FIT", verified: true },
      { nodeId: "1:2", error: "Node does not support fills: 1:2 (GROUP)" },
    ],
  });
});

test("set_image_fill validates its input before decoding", async () => {
  await expect(
    setImageFill({ nodeIds: ["1:1"], params: { imageBase64: "AAA", scaleMode: "STRETCH" } })
  ).rejects.toThrow("set_image_fill: scaleMode must be one of FILL, FIT, CROP, TILE");
  await expect(setImageFill({ nodeIds: ["1:1"], params: { imageBase64: "!" } })).rejects.toThrow(
    "Invalid base64 image payload"
  );
  expect(createdImages).toBe(0);
});
