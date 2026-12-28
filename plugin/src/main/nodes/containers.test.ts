import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { createFrame } from "./containers";

const frame = (id: string) => ({
  id,
  name: "Frame",
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
  },
});

const appendChild = mock(() => {});
const createAsset = mock(() => frame("1:1"));

beforeEach(() => {
  appendChild.mockClear();
  createAsset.mockClear();
  Object.assign(globalThis, {
    figma: {
      editorType: "buzz",
      currentPage: { id: "0:1" },
      getCanvasGrid: () => [],
      buzz: { createFrame: createAsset },
      createFrame: () => frame("1:2"),
      getNodeByIdAsync: async () => ({ type: "FRAME", appendChild }),
    },
  });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

test("creates a grid asset for an implicit or explicit current page in Buzz", async () => {
  for (const parentId of [undefined, "0:1"]) {
    const params = { parentId, name: "Story", width: 1080, height: 1920 };
    expect(await createFrame({ nodeIds: [], params })).toMatchObject({
      nodeId: "1:1",
      nodeName: "Story",
      width: 1080,
      height: 1920,
    });
  }
  expect(appendChild).not.toHaveBeenCalled();
});

test("rejects grid pixel coordinates before creating a frame", async () => {
  await expect(createFrame({ nodeIds: [], params: { x: 0 } })).rejects.toThrow("omit x and y");
  expect(createAsset).not.toHaveBeenCalled();
});

test("uses normal frames and positions inside an asset and in other editors", async () => {
  const params = { x: 10, y: 20 };
  expect(await createFrame({ nodeIds: [], params: { ...params, parentId: "1:1" } })).toMatchObject({
    nodeId: "1:2",
    ...params,
  });
  expect(appendChild).toHaveBeenCalledTimes(1);
  for (const editorType of ["figma", "figjam"]) {
    Object.assign(figma, { editorType });
    expect(await createFrame({ nodeIds: [], params })).toMatchObject({ nodeId: "1:2", ...params });
  }
  expect(createAsset).not.toHaveBeenCalled();
});

test("removes a new Buzz asset if the host rejects its size", async () => {
  const remove = mock(() => {});
  Object.assign(figma.buzz, {
    createFrame: () => ({
      ...frame("1:3"),
      resize() {
        throw new Error("size limit");
      },
      remove,
    }),
  });
  await expect(createFrame({ nodeIds: [], params: { width: 100000 } })).rejects.toThrow(
    "size limit"
  );
  expect(remove).toHaveBeenCalledTimes(1);
});

test("removes the new nested frame if a Buzz template rejects insertion", async () => {
  const remove = mock(() => {});
  Object.assign(figma, {
    createFrame: () => ({ ...frame("1:3"), remove }),
    getNodeByIdAsync: async () => ({
      type: "INSTANCE",
      appendChild() {
        throw new Error("locked");
      },
    }),
  });
  await expect(createFrame({ nodeIds: [], params: { parentId: "1:1" } })).rejects.toThrow("locked");
  expect(remove).toHaveBeenCalledTimes(1);
});
