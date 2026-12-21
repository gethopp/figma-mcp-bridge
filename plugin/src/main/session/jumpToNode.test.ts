import { afterEach, expect, test } from "bun:test";
import { jumpToNode } from "./jumpToNode";

afterEach(() => {
  Reflect.deleteProperty(globalThis, "figma");
});

function setup() {
  type Page = { id: string; type: string; selection: unknown[] };
  const original: Page = { id: "1:1", type: "PAGE", selection: ["original"] };
  const target: Page = { id: "2:1", type: "PAGE", selection: [] };
  const node = { type: "RECTANGLE", parent: { type: "FRAME", parent: target } };
  const events: string[] = [];
  const api = {
    currentPage: original,
    async getNodeByIdAsync(id: string) {
      events.push(id);
      if (id === "2:1") return target;
      return id === "2:2" ? node : null;
    },
    async setCurrentPageAsync(page: Page) {
      await Promise.resolve();
      api.currentPage = page;
      events.push("switch");
    },
    viewport: {
      scrollAndZoomIntoView(nodes: unknown[]) {
        expect(api.currentPage).toBe(target);
        expect(target.selection).toEqual([node]);
        expect(nodes).toEqual([node]);
        events.push("zoom");
      },
    },
  };
  Object.assign(globalThis, { figma: api });
  return { api, original, target, events };
}

test("switches to a nested node's page before selecting and zooming", async () => {
  const { events } = setup();
  await jumpToNode(" 2-2 ");
  expect(events).toEqual(["2:2", "switch", "zoom"]);
  await jumpToNode("2:2");
  expect(events).toEqual(["2:2", "switch", "zoom", "2:2", "zoom"]);
});

test("invalid IDs, missing nodes and pages leave the session unchanged", async () => {
  const { api, original, target, events } = setup();
  for (const id of ["", "abc", "2:2:3", "2-"]) {
    await expect(jumpToNode(id)).rejects.toThrow("Enter a node ID");
  }
  for (const id of ["9:9", "2:1"]) {
    await expect(jumpToNode(id)).rejects.toThrow("Node not found");
  }
  expect(events).toEqual(["9:9", "2:1"]);
  expect(api.currentPage).toBe(original);
  expect(original.selection).toEqual(["original"]);
  expect(target.selection).toEqual([]);
});
