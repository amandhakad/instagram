/**
 * Instagram's answers to writes, tapped as its own page receives them. `act` registers the one
 * write it started (`expect`) and its steps wait here for the answer that confirms it (`resultOf`).
 *
 * An answer that names an id (the v1 URLs name the media or the user) answers the oldest waiting
 * write of that action, direction and id. One that names none answers no write: its outcome stays
 * unknown rather than another write's answer, or a read's, being taken for it. A write started
 * without an id is answered by a named answer only while it is the one waiting. Nothing here reads
 * the DOM.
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
export function answerOf(writes: readonly Expected[], action: Mutation["action"], on: boolean, named: string | null): Expected | null {
  const waiting = writes.filter(write => write.result === null && write.action === action && write.on === on);
  if (named !== null) {
    const exact = waiting.find(write => write.id === named);
    if (exact) return exact;
    // A write whose id the caller did not know is answered only when it is the one waiting.
    const unknown = waiting.filter(write => write.id === null);
    return unknown.length === 1 && waiting.length === 1 ? unknown[0] : null;
  }
  // An answer that names no id confirms nothing: a read can share a write's words.
  return null;
}

/** Files an answer: matches it to a waiting write and returns the record for the feed. */
export function answer(mutation: Mutation): Mutation {
  prune(mutation.at);
  const write = answerOf(expected, mutation.action, mutation.on, mutation.id);
  if (write) write.result = mutation;
  return mutation;
}

/** For the tests: forgets every waiting write. */
export function resetExpected() {
  expected = [];
}
