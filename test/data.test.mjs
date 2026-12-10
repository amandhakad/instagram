// What the data layer lets reach the disk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { persisted } from "../src/data/index.ts";

test("only public or own profiles and grids persist, never activity", () => {
  const known = user => user === "test.public" || user === "test.me";
  assert.equal(persisted("primary", "profile", "test.public", known), true);
  assert.equal(persisted("primary", "profile", "test.private", known), false);
  assert.equal(persisted("primary", "grid", "posts:test.me", known), true);
  assert.equal(persisted("primary", "grid", "posts:test.private", known), false);
  assert.equal(persisted("primary", "grid", "saved:test.me", known), false);
  assert.equal(persisted("primary", "activity", undefined, known), false);
  assert.equal(persisted("direct", "messages", "1", known), false);
  assert.equal(persisted("explore", "profile", "test.public", known), false);
  assert.equal(persisted("primary", "home", "foryou", known), true);
  assert.equal(persisted("primary", "home", "following", known), false);
});

test("the store list closes only stores no screen holds", async () => {
  const { held, evictable } = await import("../src/data/index.ts");
  let closed = 0;
  const raw = () => ({ watch: null, getSnapshot: () => null, subscribe: () => () => {}, close: () => { closed += 1; } });
  const a = held(raw()), b = held(raw()), c = held(raw());
  const offA = a.subscribe(() => {});
  const open = new Map([["a", a], ["b", b], ["c", c]]);
  // Over the cap by one: the oldest free one goes, not the held one before it.
  assert.equal(evictable(open, 2, "c"), "b");
  assert.equal(evictable(open, 3, "c"), undefined);
  b.subscribe(() => {});
  assert.equal(evictable(open, 2, "c"), null);
  offA();
  offA();
  assert.equal(a.holders, 0);
  assert.equal(evictable(open, 2, "c"), "a");
  a.close();
  assert.equal(closed, 1);
});
