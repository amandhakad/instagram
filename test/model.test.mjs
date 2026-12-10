// The URL guards of the model: only Instagram's and Facebook's CDN hosts pass.
import { test } from "node:test";
import assert from "node:assert/strict";
import { imageUrl, postsShowNone, videoUrl } from "../src/model.ts";

test("imageUrl accepts the CDN hosts and their subdomains only", () => {
  assert.equal(imageUrl("https://scontent.cdninstagram.com/a.jpg"), "https://scontent.cdninstagram.com/a.jpg");
  assert.equal(imageUrl("https://scontent-xx.fbcdn.net/a.jpg"), "https://scontent-xx.fbcdn.net/a.jpg");
  assert.equal(imageUrl("https://instagram.com/a.jpg"), "https://instagram.com/a.jpg");
  assert.equal(imageUrl("https://notinstagram.com/a.jpg"), null);
  assert.equal(imageUrl("https://evilcdninstagram.com/a.jpg"), null);
  assert.equal(imageUrl("https://fbcdn.net.example.com/a.jpg"), null);
  assert.equal(imageUrl("http://scontent.cdninstagram.com/a.jpg"), null);
  assert.equal(videoUrl("https://xfbcdn.net/v.mp4"), null);
});

test("a profile whose header counts no posts shows no posts, not a loading grid", () => {
  assert.equal(postsShowNone("0", ""), true);
  assert.equal(postsShowNone(" 0 ", ""), true);
  assert.equal(postsShowNone("12", ""), false);
  assert.equal(postsShowNone(null, ""), false);
  assert.equal(postsShowNone("0", "reels/"), false);
  assert.equal(postsShowNone("0", "tagged/"), false);
});
