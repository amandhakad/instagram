// The hidden page's videos stay still unless the person started them on the website; the feed's
// load-more scrolls past the last post, not to the page's end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { quietVideos, stopsVideo, TOUCH_MS } from "../src/page/quiet.ts";
import { stepTo } from "../src/adapter/pages.ts";

/** A document that records its listeners, so the test can send it events. */
function fakeDoc(path = "/") {
  const listeners = new Map();
  return {
    location: { pathname: path },
    addEventListener(type, listener) { listeners.set(type, [...(listeners.get(type) ?? []), listener]); },
    querySelectorAll: () => [],
    send(type, event) { for (const listener of listeners.get(type) ?? []) listener(event); },
  };
}
const video = () => ({ muted: false, paused: false, pauses: 0, pause() { this.paused = true; this.pauses++; } });

test("a video that starts on its own in the hidden page is muted and paused", () => {
  const doc = fakeDoc("/");
  let now = 1_000_000;
  quietVideos(doc, () => now);
  const v = video();
  doc.send("play", { target: v });
  assert.equal(v.pauses, 1);
  assert.equal(v.muted, true);
});

test("a video the person started on the shown website plays", () => {
  const doc = fakeDoc("/p/abc/");
  let now = 1_000_000;
  quietVideos(doc, () => now);
  doc.send("pointerdown", { isTrusted: true });
  now += 1000;
  const v = video();
  doc.send("play", { target: v });
  assert.equal(v.pauses, 0);
  // A script's synthetic press does not count as the person's.
  now += TOUCH_MS;
  doc.send("pointerdown", { isTrusted: false });
  const w = video();
  doc.send("play", { target: w });
  assert.equal(w.pauses, 1);
});

test("Reels and stories keep Instagram's own player", () => {
  assert.equal(stopsVideo("/reels/", -Infinity, 0), false);
  assert.equal(stopsVideo("/stories/someone/1/", -Infinity, 0), false);
  assert.equal(stopsVideo("/reel/abc/", -Infinity, 0), true);
  assert.equal(stopsVideo("/", -Infinity, 0), true);
});

/** A page whose last article ends at `bottom` (in view coordinates) with the page scrolled to `y`. */
function layout({ bottom, y = 0, height = 800, scrollHeight = 10_000, articles = 3 }) {
  const items = Array.from({ length: articles }, (_, i) => ({ getBoundingClientRect: () => ({ height: 600, bottom: i === articles - 1 ? bottom : bottom - 600 }) }));
  return { querySelectorAll: () => items, defaultView: { innerHeight: height, scrollY: y }, scrollingElement: { scrollHeight } };
}

test("load more scrolls just past the last post, not to the end", () => {
  assert.equal(stepTo(layout({ bottom: 3000 }), "main article"), 3000);
  assert.equal(stepTo(layout({ bottom: 1000, y: 2000 }), "main article"), 3000);
  // Never past the end the page can scroll to.
  assert.equal(stepTo(layout({ bottom: 9900, scrollHeight: 10_000 }), "main article"), 9200);
  // Already past the last post: the end, as before.
  assert.equal(stepTo(layout({ bottom: -10, y: 4000 }), "main article"), null);
  assert.equal(stepTo({ querySelectorAll: () => [], defaultView: null }, "main article"), null);
});
