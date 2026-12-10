// A story ring always opens something, or says it could not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openRing } from "../src/ui/stories.ts";

const deps = (openStory, navigate = () => {}) => {
  const seen = [];
  return { seen, openStory, navigate: to => { seen.push(to.url); navigate(to); }, viewWebsite: context => seen.push(`view:${context}`) };
};

test("a ring the page no longer shows opens the story's own page", async () => {
  const off = deps(async () => { throw new Error("This story isn't on the page"); });
  assert.equal(await openRing(off, "test.friend", "primary"), true);
  assert.deepEqual(off.seen, ["https://www.instagram.com/stories/test.friend/", "view:primary"]);
  const failed = deps(async () => ({ outcome: "failed" }));
  assert.equal(await openRing(failed, "test.friend", "primary"), true);
  const on = deps(async () => ({ outcome: "observed" }));
  assert.equal(await openRing(on, "test.friend", "primary"), true);
  assert.deepEqual(on.seen, ["view:primary"]);
  const none = deps(async () => { throw new Error("x"); }, () => { throw new Error("guard"); });
  assert.equal(await openRing(none, "test.friend", "primary"), false);
});
