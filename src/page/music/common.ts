/**
 * What the Spotify and YouTube Music page modules share (decision-0017): JSON probing, a feed that
 * publishes only what changed, a DOM reader paced by the page's own changes, and the log of the
 * sites' answers to adds. Never a request of the applet's own: everything comes from the page's
 * DOM and from responses its own page receives.
 */
import type { FeedHandle, PageRuntime, Step } from "hacklet/sdk/page";
import { MUSIC_WRITES_MAX, type MusicWrite } from "../../shared/music.ts";

export type Json = Record<string, unknown>;

export const obj = (value: unknown): Json | null => (value !== null && typeof value === "object" && !Array.isArray(value) ? value as Json : null);
export const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const str = (value: unknown, max = 300): string | null => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
  return text || null;
};
export const num = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};
export const https = (value: unknown): string | null => {
  const text = str(value, 2000);
  if (!text) return null;
  const full = text.startsWith("//") ? `https:${text}` : text;
  return full.startsWith("https://") ? full : null;
};

/** The first of several dotted paths that holds a value; a number part indexes an array. */
export function at(root: unknown, ...paths: string[]): unknown {
  for (const path of paths) {
    let node: unknown = root;
    for (const part of path.split(".")) {
      node = Array.isArray(node) && /^\d+$/.test(part) ? node[Number(part)] : obj(node)?.[part];
      if (node === undefined || node === null) break;
    }
    if (node !== undefined && node !== null) return node;
  }
  return undefined;
}

/** The text of an element, white space collapsed, at most `max` characters. */
export const textOf = (element: Element | null | undefined, max = 200) => str(element?.textContent ?? "", max) ?? "";

export function parseJson(body: string): unknown {
  try { return JSON.parse(body); } catch { return null; }
}

/** A value feed that sets only a value whose JSON changed. */
export function valueFeed<T>(page: PageRuntime, name: string): { set(value: T | null): void; get(): T | null } {
  const handle: FeedHandle = page.feed(name);
  let last = "";
  let current: T | null = null;
  return {
    set(value) {
      const json = JSON.stringify(value);
      if (json === last) return;
      last = json;
      current = value;
      handle.set(value as never);
    },
    get: () => current,
  };
}

/**
 * Runs `read` after the page's DOM changed and settled for `quietMs`, and at each document. Paced
 * so a busy page reads at most once per `quietMs` × 4.
 */
export function onDom(page: PageRuntime, read: (doc: Document) => void, quietMs = 250): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let observer: MutationObserver | null = null;
  let first = 0;
  const run = (doc: Document) => {
    timer = null;
    first = 0;
    try { read(doc); } catch { /* a page the readers do not know: nothing to publish */ }
  };
  const schedule = (doc: Document) => {
    const now = Date.now();
    if (!first) first = now;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => run(doc), now - first > quietMs * 4 ? 0 : quietMs);
  };
  page.onDocument(doc => {
    observer?.disconnect();
    if (typeof MutationObserver === "function" && doc.body) {
      observer = new MutationObserver(() => schedule(doc));
      observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-checked", "aria-pressed", "src", "aria-label"] });
    }
    schedule(doc);
  });
}

// ---- Marks -------------------------------------------------------------------------------------

/** The attribute that names the one control a command clicks. */
export const MARK = "data-hacklet-music";

export function clearMark(doc: Document, token?: string): void {
  for (const marked of doc.querySelectorAll(token ? `[${MARK}="${token}"]` : `[${MARK}]`)) marked.removeAttribute(MARK);
}

/** A trusted tap on the element marked `token`, which must still match `extra`. */
export function tapMarked(token: string, extra = "", timeoutMs = 3000): Step {
  return { op: "click", target: { css: `[${MARK}="${token}"]${extra}`, strict: true }, input: "trusted", timeoutMs };
}

const tokens = new Map<string, number>();
export function nextToken(prefix: string): string {
  const n = (tokens.get(prefix) ?? 0) + 1;
  tokens.set(prefix, n);
  return `${prefix}.${n}`;
}
export const lastToken = (prefix: string) => (tokens.has(prefix) ? `${prefix}.${tokens.get(prefix)}` : null);

// ---- The answers to adds -----------------------------------------------------------------------

/** What a tapped response says of an add: ok, a duplicate, or why it failed. */
export interface AddAnswer { ok: boolean; duplicate?: boolean; error?: string | null; weak?: boolean }

interface Expected { token: string; since: number; result: MusicWrite | null }

/** How long a started add may wait for its response before a response is no longer matched to it. */
const EXPECT_MS = 20_000;

/**
 * The log of the site's answers to adds, published as the `music.writes` feed. An answer answers an
 * add only when exactly one waits; with two or more, none is answered and each stays unknown.
 */
export function createWriteLog(page: PageRuntime, name: string) {
  const handle = page.feed(name);
  const log: MusicWrite[] = [];
  let seq = 0;
  let expected: Expected[] = [];
  const prune = (now: number) => { expected = expected.filter(write => now - write.since < EXPECT_MS); };
  const publish = () => handle.publish(log.map(write => ({ key: `${write.at}-${write.seq}`, value: write as never })));
  return {
    expect(token: string) {
      const now = Date.now();
      prune(now);
      expected.push({ token, since: now, result: null });
    },
    resultOf: (token: string) => expected.find(write => write.token === token)?.result ?? null,
    /**
     * The add's command ended and its outcome was read: it waits no more, so a later answer is
     * never logged against an add the person was told was not confirmed.
     */
    end(token: string) {
      expected = expected.filter(write => write.token !== token || write.result !== null);
    },
    waiting: () => expected.filter(write => write.result === null).length,
    receive(answer: AddAnswer, now = Date.now()) {
      prune(now);
      const waiting = expected.filter(write => write.result === null);
      const target = waiting.length === 1 ? waiting[0]! : null;
      if (answer.weak && !target) return;
      const record: MusicWrite = {
        seq: ++seq, at: now, token: target?.token ?? null, ok: answer.ok,
        ...(answer.duplicate ? { duplicate: true } : {}),
        ...(answer.ok ? {} : { error: answer.error ?? "failed" }),
      };
      if (target) target.result = record;
      log.push(record);
      while (log.length > MUSIC_WRITES_MAX) log.shift();
      publish();
    },
    /** The page itself shows the add done (a toast, a switched control) while no response answered it. */
    settle(token: string, answer: AddAnswer, now = Date.now()) {
      const write = expected.find(item => item.token === token);
      if (!write || write.result) return write?.result ?? null;
      write.result = { seq: ++seq, at: now, token, ok: answer.ok, ...(answer.duplicate ? { duplicate: true } : {}), ...(answer.ok ? {} : { error: answer.error ?? "failed" }) };
      log.push(write.result);
      while (log.length > MUSIC_WRITES_MAX) log.shift();
      publish();
      return write.result;
    },
  };
}

export type WriteLog = ReturnType<typeof createWriteLog>;

/** How long an add waits for the site's answer; past it the outcome is unknown. */
export const ADD_MS = 9000;
