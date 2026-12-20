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
 *
 * A chat is read only from its DOM, where Instagram keeps a moving window of messages, and often
 * its newest few beside an earlier group it shows. A read is not one unbroken run, so it joins
 * `span`: each new row goes next to the rows the read shows it beside, and no row is dropped.
 */

import type { CommentView } from "../model.ts";

export type Row = { key: string; value: unknown };
export type Way = "top" | "append" | "replace" | "span";

export interface ListState {
  rows: Row[];
  complete: boolean | undefined;
  /** Each kept row's value and its JSON as last published, by key, so a pass stringifies only new values. */
  texts?: Map<string, { value: unknown; text: string; bytes: number }>;
  /** The keys and `complete` last published. */
  shape?: string;
  retired?: Set<string>;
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
 * place and adds the others below; `top` puts `fresh` first and keeps the rest below it; `span`
 * replaces rows it has in place and puts each new one before the next row both hold, or after the
 * last one. A row `fresh` lacks may only be unmounted on the site, so `span` keeps it. Without a
 * shared key the two runs cannot be ordered, so `span` takes `fresh` alone.
 */
export function joined(have: readonly Row[], fresh: readonly Row[], way: Way): Row[] {
  const byKey = new Map(fresh.map(row => [row.key, row]));
  if (way === "replace") return [...byKey.values()];
  if (way === "span") {
    const known = new Set(have.map(row => row.key));
    const before = new Map<string, Row[]>();
    let waiting: Row[] = [];
    let anchor: string | null = null;
    for (const row of byKey.values()) {
      if (!known.has(row.key)) { waiting.push(row); continue; }
      if (waiting.length) before.set(row.key, waiting);
      waiting = [];
      anchor = row.key;
    }
    if (anchor === null) return [...byKey.values()];
    return have.flatMap(row => [...before.get(row.key) ?? [], byKey.get(row.key) ?? row, ...row.key === anchor ? waiting : []]);
  }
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
 * Trims `state.rows` to `max` rows and `bytes` bytes of JSON, as `trimmed` does, and says whether
 * the list differs from what was last published: a row's JSON, the order, or `complete`. A row
 * whose value is the same object as before is not stringified again. The caller publishes only
 * when this returns true.
 */
export function settle(state: ListState, max: number, bytes: number, keepTail = false): boolean {
  const before = state.texts ?? new Map<string, { value: unknown; text: string; bytes: number }>();
  const texts = new Map<string, { value: unknown; text: string; bytes: number }>();
  let changed = state.texts === undefined;
  let total = 2;
  const kept: Row[] = [];
  for (const row of keepTail ? state.rows.slice().reverse() : state.rows) {
    let entry = before.get(row.key);
    if (!entry || entry.value !== row.value) {
      const text = JSON.stringify({ key: row.key, value: row.value });
      entry = { value: row.value, text, bytes: entry?.text === text ? entry.bytes : encoder.encode(text).length };
    }
    if (entry.bytes > 48_000) continue;
    total += entry.bytes + 1;
    if (kept.length >= max || total > bytes) break;
    kept.push(row);
    if (before.get(row.key)?.text !== entry.text) changed = true;
    texts.set(row.key, entry);
  }
  if (keepTail) kept.reverse();
  if (kept.length < state.rows.length) {
    state.rows = kept;
    if (!keepTail) state.complete = false;
  }
  const shape = `${state.complete}\u0000${kept.map(row => row.key).join("\u0000")}`;
  if (shape !== state.shape) changed = true;
  state.shape = shape;
  state.texts = texts;
  return changed;
}

/**
 * The post order of the feed list the page module filled last, for `reveal`: where a post the
 * site has taken off its page lies, above or below the articles it still shows.
 */
let feedOrder: readonly string[] = [];
export const setFeedOrder = (keys: readonly string[]) => {
  const cut = keys.length ? feedOrder.indexOf(keys[0]) : -1;
  feedOrder = cut > 0 ? [...feedOrder.slice(0, cut), ...keys].slice(-150) : keys;
};
export const feedOrderOf = () => feedOrder;

/** Only the latest comments list in this document may resolve a missing DOM id. */
const comments = new WeakMap<Document, { code: string; rows: readonly Row[] }>();
export function setCommentRows(doc: Document, code: string, rows: readonly Row[]) {
  if (rows.length) comments.set(doc, { code, rows });
  else comments.delete(doc);
}

export function commentSource(doc: Document, code: string, id: string) {
  const list = comments.get(doc);
  if (list?.code !== code) return null;
  const comment = list.rows.find(row => row.key === id)?.value as CommentView | undefined;
  if (!comment?.dateTime || !comment.parts.length) return null;
  const time = Date.parse(comment.dateTime);
  const body = (item: CommentView) => item.parts.map(part => part.text).join("").replace(/\s+/g, " ").trim();
  const text = body(comment);
  if (!Number.isFinite(time) || !text || text.length >= 2200) return null;
  const matches = (item: CommentView) => item.user.toLowerCase() === comment.user.toLowerCase() &&
    Date.parse(item.dateTime ?? "") === time && body(item) === text;
  // A DOM seed can coexist with the server record for that same comment.
  return list.rows.some(row => row.key !== id && /^\d+$/.test(row.key) && matches(row.value as CommentView)) ? null : { time, matches };
}
