/**
 * Instagram's answers to writes, tapped as its own page receives them. `act` registers the one
 * write it started (`expect`) and its steps wait here for the answer that confirms it (`resultOf`).
 *
 * An answer that names an id (the v1 URLs name the media or the user) answers the oldest waiting
 * write of that action, direction and id. One that names none (most GraphQL answers) answers a write
 * only while that write is the one of its action and direction waiting, and started moments ago
 * (`UNNAMED_MS`); otherwise its outcome stays unknown rather than another write's answer being taken
 * for it. A write started without an id is answered by a named answer only while it is the one
 * waiting. While a write waits, the root names of answers no reader knew are kept (`noteRoots`), so
 * the app can log the names a new write answer uses. Nothing here reads the DOM.
 */
import type { Mutation } from "../shared/feeds.ts";

export interface Expected {
  token: string;
  action: Mutation["action"];
  on: boolean;
  /** The media or user id the write is about, when the caller knows it. */
  id: string | null;
  since: number;
  result: Mutation | null;
}

/** How long a started write waits for its answer before no answer is matched to it. */
const EXPECT_MS = 20_000;
/** How recently a write must have started for an answer naming no id to be taken as its answer. */
const UNNAMED_MS = 8_000;
/** At most this many unknown root names are kept between two reads. */
const ROOTS_MAX = 12;

let expected: Expected[] = [];

const prune = (now: number) => {
  expected = expected.filter(write => now - write.since < EXPECT_MS);
};

export function expect(write: Omit<Expected, "since" | "result">, now = Date.now()): void {
  prune(now);
  expected.push({ ...write, since: now, result: null });
}

/** The answer to write `token`, or null while none came. */
export const resultOf = (token: string): Mutation | null => expected.find(write => write.token === token)?.result ?? null;

/** The waiting write an answer belongs to. Pure, for the tests. */
export function answerOf(writes: readonly Expected[], action: Mutation["action"], on: boolean, named: string | null, now = Date.now()): Expected | null {
  const waiting = writes.filter(write => write.result === null && write.action === action && write.on === on);
  if (named !== null) {
    const exact = waiting.find(write => write.id === named);
    if (exact) return exact;
    // A write whose id the caller did not know is answered only when it is the one waiting.
    const unknown = waiting.filter(write => write.id === null);
    return unknown.length === 1 && waiting.length === 1 ? unknown[0] : null;
  }
  // An answer that names no id confirms only the one write of its kind started moments ago.
  return waiting.length === 1 && now - waiting[0]!.since < UNNAMED_MS ? waiting[0]! : null;
}

/** Files an answer: matches it to a waiting write and returns the record for the feed. */
export function answer(mutation: Mutation): Mutation {
  prune(mutation.at);
  const write = answerOf(expected, mutation.action, mutation.on, mutation.id, mutation.at);
  if (write) write.result = mutation;
  return mutation;
}

let roots: string[] = [];

/** Keeps the root names of a non-GET answer no reader knew, while a write waits. Names only. */
export function noteRoots(names: readonly string[], now = Date.now()): void {
  if (now >= sendSince + EXPECT_MS && !expected.some(write => write.result === null && now - write.since < EXPECT_MS)) return;
  for (const name of names) if (!roots.includes(name) && roots.length < ROOTS_MAX) roots.push(name.slice(0, 80));
}

/** The names kept since the last call, and forgets them. */
export function takeRoots(): string[] {
  const taken = roots;
  roots = [];
  return taken;
}

/** Instagram's answers to comment likes, newest last: kept apart from the post writes above. */
interface CommentLike { id: string | null; on: boolean; ok: boolean; at: number }
let commentLikes: CommentLike[] = [];

export function noteCommentLike(like: CommentLike): void {
  commentLikes = [...commentLikes.filter(old => like.at - old.at < EXPECT_MS), like].slice(-12);
}

export function commentEvidence(since: number) {
  const recent = commentLikes.filter(like => like.at >= since);
  return { responses: recent.length, named: recent.filter(like => like.id !== null).length };
}

/** A synthetic DOM key cannot identify a server response. */
export function commentLikeOf(id: string, on: boolean, since: number): CommentLike | null {
  return commentLikes.find(like => like.at >= since && like.on === on && like.id === id) ?? null;
}

/** A message the website sent (a story reply goes as a direct message): when, and whether it took. */
let sends: { ok: boolean; at: number }[] = [];
let sendSince = -Infinity;

/** A message write the page started: its answer is looked for from now. */
export function expectSend(now = Date.now()): void {
  sendSince = now;
}

export function noteSend(ok: boolean, at = Date.now()): void {
  sends = [...sends.filter(send => at - send.at < EXPECT_MS), { ok, at }].slice(-6);
}

/** The first message answer since the send started, or null. */
export const sendResult = (): { ok: boolean } | null => sends.find(send => send.at >= sendSince) ?? null;

/** Forget every waiting write when the account changes. */
export function resetExpected() {
  expected = [];
  roots = [];
  commentLikes = [];
  sends = [];
  sendSince = -Infinity;
}
