// One video plays at a time, and a released one holds no source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { claim, release } from "../src/ui/video.ts";

const fake = () => {
  const video = { paused: false, src: "https://scontent.cdninstagram.com/v.mp4", loads: 0 };
  video.pause = () => { video.paused = true; };
  video.removeAttribute = name => { if (name === "src") video.src = null; };
  video.load = () => { video.loads += 1; };
  return video;
};

test("starting a video pauses the one before; releasing frees it", () => {
  const a = fake(), b = fake();
  claim(a);
  claim(b);
  assert.equal(a.paused, true);
  assert.equal(b.paused, false);
  release(b);
  assert.equal(b.src, null);
  assert.equal(b.loads, 1);
  claim(a);
  assert.equal(b.paused, true);
});
