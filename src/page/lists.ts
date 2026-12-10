/**
 * The page module's list state, pure so the tests can drive it: how a page of rows joins the rows
 * a feed already has, and the trim to the feed's caps.
 *
 * The order of a page is decided by its content, never by the clock. Instagram's GraphQL cursors
 * travel in POST bodies the tap does not see, and the site fetches pages of its own (prefetch,
 * scroll restore), so "an answer soon after `more`" says nothing reliable:
 * - an empty list takes the page as it is;
 * - a page whose request carried a cursor (`max_id`, `after`, …) goes below;
 * - a page that holds the list's first row is a newer first page and goes on top;
 * - any other page, overlapping further down or not at all, goes below, merged in place.
 */

export type Row = { key: string; value: unknown };
export type Way = "top" | "append" | "replace";

export interface ListState {
  rows: Row[];
  complete: boolean | undefined;
}

/** Where a page of `fresh` rows goes in a list that holds `have`. */
export function wayOf(have: readonly Row[], fresh: readonly Row[], cursor = false): Way {
  if (!have.length) return "replace";
  if (cursor) return "append";
  const head = have[0]!.key;
  return fresh.some(row => row.key === head) ? "top" : "append";
}

/**
 * `have` with `fresh` joined `way`: `replace` takes `fresh` alone; `append` replaces rows it has in
 * place and adds the others below; `top` puts `fresh` first and keeps the rest below it.
 */
export function joined(have: readonly Row[], fresh: readonly Row[], way: Way): Row[] {
  const byKey = new Map(fresh.map(row => [row.key, row]));
  if (way === "replace") return [...byKey.values()];
  if (way === "append") {
    const rows = have.map(row => byKey.get(row.key) ?? row);
    const kept = new Set(rows.map(row => row.key));
    return rows.concat([...byKey.values()].filter(row => !kept.has(row.key)));
  }
  return [...byKey.values(), ...have.filter(row => !byKey.has(row.key))];
}

const encoder = new TextEncoder();

/** The first rows within `max` rows and `bytes` bytes of JSON, as the feed record holds them. */
export function trimmed(rows: readonly Row[], max: number, bytes: number): Row[] {
  let total = 2;
  const kept: Row[] = [];
  for (const row of rows) {
    total += encoder.encode(JSON.stringify({ key: row.key, value: row.value })).length + 1;
    if (kept.length >= max || total > bytes) break;
    kept.push(row);
  }
  return kept;
}

/**
 * The post order of the feed list the page module filled last, for `reveal`: where a post the
 * site has taken off its page lies, above or below the articles it still shows.
 */
let feedOrder: readonly string[] = [];
export const setFeedOrder = (keys: readonly string[]) => { feedOrder = keys; };
export const feedOrderOf = () => feedOrder;
