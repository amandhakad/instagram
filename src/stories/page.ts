import { cssPath } from "../page/reels.ts";
import type { CommandSteps } from "hacklet/sdk/page";
import { expect, resultOf, expectSend, sendResult, takeRoots } from "../page/mutations.ts";

/**
 * The page module's side of the native story viewer (decision-0020). The viewer draws the stories
 * from Instagram's own answers; the website's viewer behind it shows the same item, so Instagram
 * marks it seen, and its controls carry the likes and replies. Every command here proves that the
 * website shows the item the person acted on, and fails closed otherwise.
 */

type Result = CommandSteps | { satisfied: true } | { status: string };

const STORY_PATH = /^\/stories\/([A-Za-z0-9._]{1,30})\/(\d{1,30})\/?$/;
const GATE = 'div[role="button"], button';
const PAUSE = 'svg[aria-label="Pause"]';
const PLAY = 'svg[aria-label="Play"]';
const LIKE = '[aria-label="Like" i]';
const UNLIKE = '[aria-label="Unlike" i]';
const REPLY = 'textarea[placeholder^="Reply to"], textarea[placeholder^="Send message"]';

const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** The story item the website's viewer shows, from its URL: `{ user, item }`, or null. */
export function storyHere(doc: Document): { user: string; item: string } | null {
  const found = STORY_PATH.exec(doc.location.pathname);
  return found ? { user: found[1]!, item: found[2]! } : null;
}

function itemArg(args: Record<string, unknown> | undefined): string {
  const item = args?.item;
  if (typeof item !== "string" || !/^\d{1,30}$/.test(item)) throw new Error("Not a story item");
  return item;
}

/** The website shows `item`, or the command fails: a write never lands on another story. */
function proveItem(doc: Document, item: string) {
  if (storyHere(doc)?.item !== item) throw new Error("The website shows another story");
}

/**
 * A story's own page asks for a tap on "View story" before it plays (and before Instagram counts
 * the view); this taps it. Satisfied when the page shows no such button.
 */
export function storyView(doc: Document): Result {
  const gate = [...doc.querySelectorAll(GATE)].find(element => clean(element.textContent) === "View story");
  if (!gate) return { satisfied: true };
  return { steps: [{ op: "click", target: { css: GATE, text: "View story", exact: true } }], until: now => ![...now.querySelectorAll(GATE)].some(element => clean(element.textContent) === "View story"), deadlineMs: 5000 };
}

/** Pauses or resumes the website's viewer, so its own timer does not run ahead of the native one. */
export function storyPause(doc: Document, args?: Record<string, unknown>): Result {
  const paused = args?.paused !== false;
  const want = paused ? PLAY : PAUSE;
  const control = paused ? PAUSE : PLAY;
  if (doc.querySelector(want)) return { satisfied: true };
  if (!doc.querySelector(control)) throw new Error("The website shows no story controls");
  return { steps: [{ op: "click", target: { css: control } }], until: now => now.querySelector(want) !== null, deadlineMs: 3000 };
}

/** Never borrow a heart from Home behind the story or another dialog. */
function storyControls(doc: Document, item: string) {
  const exact = storyHere(doc)?.item === item;
  const gate = exact && [...doc.querySelectorAll(GATE)].some(node => clean(node.textContent) === "View story");
  const excluded = 'article, [role="article"], [aria-hidden="true"], [hidden], nav, [role="navigation"]';
  const replies = [...doc.querySelectorAll<HTMLTextAreaElement>(REPLY)].filter(box =>
    !box.disabled && !box.readOnly && !box.closest(excluded) && box.getBoundingClientRect().height > 0);
  const hearts = new Map<Element, boolean>();
  let conflict = false;
  for (const icon of doc.querySelectorAll(LIKE + "," + UNLIKE)) {
    const button = icon.closest('button,[role="button"]');
    if (!button || button.closest(excluded)) continue;
    const liked = icon.matches(UNLIKE);
    if (hearts.has(button) && hearts.get(button) !== liked) conflict = true;
    hearts.set(button, liked);
  }
  const heart = hearts.size === 1 && !conflict ? [...hearts.keys()][0] : null;
  const dialogs = [...doc.querySelectorAll('[role="dialog"],[role="alertdialog"]')];
  const scope = heart?.closest('[role="dialog"]') ?? replies[0]?.closest('[role="dialog"]') ?? doc;
  const blocked = dialogs.some(dialog => dialog !== scope);
  const has = (selector: string) => [...scope.querySelectorAll(selector)].some(node => !node.closest(excluded));
  const reply = exact && !gate && !blocked && replies.length === 1 && scope.contains(replies[0]);
  const viewer = reply || has([PLAY, PAUSE].join(",")) ||
    has('[aria-label="Close"]') && has('[aria-label="Direct"]') &&
    has('[aria-label="Toggle audio"], [aria-label="Menu"]');
  const reason = !exact ? "item" : gate ? "gate" : blocked ? "dialog" : !viewer ? "viewer"
    : !hearts.size ? "missing" : !heart ? "ambiguous" : "ready";
  const liked = reason === "ready" && heart ? hearts.get(heart)! : null;
  return { heart, report: { liked, gate, reply, reason, controls: hearts.size } };
}

export function storyHeart(doc: Document, args?: Record<string, unknown>) {
  return storyControls(doc, itemArg(args)).report;
}

/** Toggle only the unique control on this exact story. */
export function storyLike(doc: Document, args?: Record<string, unknown>): Result {
  const item = itemArg(args);
  proveItem(doc, item);
  const on = args?.on !== false;
  const { heart, report: { liked: state } } = storyControls(doc, item);
  if (state === on) return { satisfied: true };
  if (state === null || !heart) return { status: "no-control" };
  if (args?.dryRun) return { status: "would-click" };
  const token = String(args?.write);
  expect({ token, action: "like", on, id: item });
  return {
    guard: element => {
      const live = storyControls(doc, item);
      return element === heart && live.heart === heart && live.report.liked === state;
    },
    steps: [{ op: "click", target: { css: cssPath(heart), strict: true } }],
    until: now => resultOf(token) !== null || now === doc && storyControls(now, item).report.liked === on,
    deadlineMs: 6000,
  };
}

/** Replies to the story item the website shows, when it is `item`, through its own reply box. */
export function storyReply(doc: Document, args?: Record<string, unknown>): Result {
  const item = itemArg(args);
  const text = typeof args?.text === "string" ? args.text.trim() : "";
  if (!text || text.length > 1000) throw new Error("A reply needs 1 to 1000 characters");
  proveItem(doc, item);
  const boxes = doc.querySelectorAll<HTMLTextAreaElement>(REPLY);
  if (boxes.length !== 1 || !storyHeart(doc, args).reply) throw new Error("The website shows no one reply box");
  if (clean(boxes[0]!.value) && clean(boxes[0]!.value) !== clean(text)) throw new Error("The reply box holds other text");
  if (args?.dryRun) return { status: "would-send" };
  expectSend();
  return {
    guard: element => element === boxes[0] && storyHere(doc)?.item === item && doc.querySelectorAll(REPLY).length === 1,
    steps: [
      { op: "click", target: { css: REPLY } },
      ...(clean(boxes[0]!.value) ? [] : [{ op: "type" as const, target: { css: REPLY }, text }]),
      { op: "press", target: { css: REPLY }, key: "Enter" },
    ],
    // Instagram's answer to the message, or its own "Sent" notice; the box empties before either.
    until: now => sendResult() !== null || sentNotice(now),
    deadlineMs: 15_000,
  };
}

/** The website's "Sent" notice after a reply. */
function sentNotice(doc: Document) {
  const sent = (element: Element) => !element.children.length && clean(element.textContent) === "Sent";
  const hasSent = (region: Element) => [...region.querySelectorAll("span")].some(sent);
  for (const region of doc.querySelectorAll('[role="alert"], [role="status"], [aria-live]')) {
    if (sent(region) || hasSent(region)) return true;
  }
  const dialog = doc.querySelector(REPLY)?.closest('[role="dialog"]');
  return !!dialog && hasSent(dialog);
}

/**
 * The outcome of the last reply: `sent` when Instagram answered it or showed "Sent", `refused` when
 * it answered with a failure, else `unknown`. `roots` are answer names no reader knew, for the log.
 */
export function storyReplyResult(doc: Document): { outcome: "sent" | "refused" | "unknown"; roots: string[] } {
  const answer = sendResult();
  const outcome = answer ? (answer.ok ? "sent" : "refused") : sentNotice(doc) ? "sent" : "unknown";
  return { outcome, roots: takeRoots() };
}
