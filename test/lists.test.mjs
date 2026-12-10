// The page module's list state: where a page goes is decided by its content, never by the clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { joined, settle, trimmed, wayOf } from "../src/page/lists.ts";

const rows = (...keys) => keys.map(key => ({ key, value: { key } }));
const keys = list => list.map(row => row.key);

test("the DOM's first page stays when the first tapped answer is page 2", () => {
  const dom = rows("a", "b", "c");
  const page2 = rows("d", "e");
  // No cursor seen (GraphQL sends it in the body), and no clock: the content says "below".
  assert.equal(wayOf(dom, page2), "append");
  assert.deepEqual(keys(joined(dom, page2, wayOf(dom, page2))), ["a", "b", "c", "d", "e"]);
});

test("a page holding the list's first row is a newer first page and goes on top", () => {
  const have = rows("a", "b", "c", "d");
  const fresh = rows("n", "a", "b");
  assert.equal(wayOf(have, fresh), "top");
  assert.deepEqual(keys(joined(have, fresh, "top")), ["n", "a", "b", "c", "d"]);
});

test("a cursor appends, an empty list replaces, overlaps merge in place", () => {
  assert.equal(wayOf(rows("a"), rows("a", "b"), true), "append");
  assert.equal(wayOf([], rows("a")), "replace");
  const merged = joined(rows("a", "b", "c"), [{ key: "b", value: { key: "b", fresh: true } }, ...rows("d")], "append");
  assert.deepEqual(keys(merged), ["a", "b", "c", "d"]);
  assert.equal(merged[1].value.fresh, true);
});

test("the trim keeps the first rows within the row and byte caps", () => {
  const list = rows("a", "b", "c", "d");
  assert.deepEqual(keys(trimmed(list, 2, 1_000_000)), ["a", "b"]);
  const big = [{ key: "a", value: "x".repeat(50) }, { key: "b", value: "y".repeat(50) }];
  assert.deepEqual(keys(trimmed(big, 10, 90)), ["a"]);
});

test("a list is published again only when a row, the order or complete changed", () => {
  const state = { rows: rows("a", "b"), complete: undefined };
  assert.equal(settle(state, 10, 100_000), true);
  // The same rows read again from the page, as new objects: nothing to publish.
  state.rows = rows("a", "b");
  assert.equal(settle(state, 10, 100_000), false);
  state.rows = [{ key: "a", value: { key: "a", liked: true } }, ...rows("b")];
  assert.equal(settle(state, 10, 100_000), true);
  state.rows = [state.rows[1], state.rows[0]];
  assert.equal(settle(state, 10, 100_000), true);
  state.complete = true;
  assert.equal(settle(state, 10, 100_000), true);
  assert.equal(settle(state, 10, 100_000), false);
});

test("settle trims as trimmed does and marks a cut list incomplete", () => {
  const state = { rows: rows("a", "b", "c", "d"), complete: true };
  assert.equal(settle(state, 2, 100_000), true);
  assert.deepEqual(keys(state.rows), keys(trimmed(rows("a", "b", "c", "d"), 2, 100_000)));
  assert.equal(state.complete, false);
});
