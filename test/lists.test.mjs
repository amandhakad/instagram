// The page module's list state: where a page goes is decided by its content, never by the clock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { joined, trimmed, wayOf } from "../src/page/lists.ts";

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
