// One video plays at a time, and a released one holds no source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BLANK_POSTER, claim, posterOf, release } from "../src/ui/video.ts";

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

test("a video with no picture gets a blank poster, so WebView draws no play glyph over it", () => {
  assert.equal(posterOf(null), BLANK_POSTER);
  assert.equal(posterOf(""), BLANK_POSTER);
  assert.match(BLANK_POSTER, /^data:image\/gif;base64,/);
  assert.equal(posterOf("https://scontent.cdninstagram.com/p.jpg"), "https://scontent.cdninstagram.com/p.jpg");
});
