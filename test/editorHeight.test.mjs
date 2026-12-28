import assert from "node:assert/strict";
import { test } from "node:test";
import { watchForDocumentHeightChanges } from "../dist/editor/acfBlockDecoupledPreview.js";

test("the first preview reports its height even when animation frames are suspended", (t) => {
  const root = {
    childElementCount: 0,
    scrollHeight: 0,
    offsetHeight: 0,
    offsetTop: 0,
    getBoundingClientRect: () => ({ top: 0, bottom: root.offsetHeight }),
    querySelectorAll: () => [],
  };
  let mutate;
  class Observer {
    observe() {}
    disconnect() {}
  }
  const stubs = {
    document: Object.assign(new EventTarget(), {
      documentElement: {},
      getElementById: (id) => (id === "root" ? root : null),
    }),
    window: Object.assign(new EventTarget(), {
      innerHeight: 500,
      innerWidth: 900,
    }),
    ResizeObserver: Observer,
    MutationObserver: class extends Observer {
      constructor(callback) {
        super();
        mutate = callback;
      }
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  Object.assign(globalThis, stubs);
  t.after(() => {
    for (const name in stubs) delete globalThis[name];
  });

  const heights = [];
  const observer = watchForDocumentHeightChanges({
    previewKey: "block_1",
    targetOrigin: "https://wp.localhost",
    onHeightChange: (height) => heights.push(height),
  });
  try {
    mutate(); // An unrelated DOM change already queued a frame.
    assert.deepEqual(heights, []);
    root.childElementCount = 1;
    root.offsetHeight = 420;
    mutate();
    assert.deepEqual(heights, [420]);
    root.offsetHeight = 440;
    mutate();
    assert.deepEqual(heights, [420], "later mutations stay batched");
  } finally {
    observer.disconnect();
  }
});
