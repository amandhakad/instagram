/**
 * The write commands. `act({ action, code | user, on, id?, dryRun? })` likes, saves or follows by
 * clicking Instagram's own control in this document, and `comment({ code, text, id?, dryRun? })`
 * posts through its own comment box; never a request of the applet's own.
 *
 * They fail closed. A post's control is clicked only when exactly one article proves by its own
 * permalink that it shows the post, and exactly one control of that article matches; a follow
 * only when the profile's header (or one row) shows exactly one follow button. The click selects
 * the proven control by a mark set on it alone, and the write then waits for Instagram's tapped
 * answer (`mutations.ts`); `actResult` hands it to the caller.
 *
 * `dryRun: true` reports what it would click and the state it shows, and clicks nothing. Reports
 * hold codes, ids, counts and states, never page text.
 */
import type { CommandSteps } from "hacklet/sdk/page";
import { ORIGIN, postRef, userOf, validCode, validUser } from "../model.ts";
import { buttonLabel, commentKey, commentRow, replyButton, clean, permalinkOf, personRow } from "../adapter/read.ts";
import { expect, resultOf, takeRoots } from "./mutations.ts";
import { feedOrderOf } from "./lists.ts";

export type ActAction = "like" | "save" | "follow";
export type ActStatus = "would-click" | "satisfied" | "not-found" | "ambiguous" | "no-control" | "busy" | "bad-args";

export interface ActReport {
  dryRun: boolean;
  status: ActStatus;
  action: string | null;
  target: string | null;
  on: boolean | null;
  path: string;
  /** Places that prove they show the target, and controls found there. */
  proven: number;
  controls: number;
  state: "on" | "off" | "unknown";
  wouldClick: string[];
  /** For a comment: where the proven box is, in the post's article or on its comments page. */
  matched?: "article" | "comments-page";
  reason?: string;
}

/** How long a write waits for Instagram's answer; past it the outcome is unknown. */
export const WRITE_MS = 8000;
const CONFIRM_MS = 6000;
const MARK = "data-hacklet-act";
/** The icon labels of a post's controls, while off and while on. */
const ICONS = { like: { off: "Like", on: "Unlike" }, save: { off: "Save", on: "Remove" } } as const;
const BUTTONS = "button, [role=button]";
const DIALOG = '[role="dialog"]';
const FOLLOW = /^(Follow|Follow Back)$/;
const FOLLOWING = /^(Following|Requested)$/;

let tokens = 0;
let lastToken = "";
function tokenOf(write: unknown) {
  return typeof write === "string" && /^[a-f0-9-]{36}$/.test(write) ? write : undefined;
}

const pathOf = (doc: Document) => doc.location?.pathname ?? "";

/** The articles that prove they show post `code`: their permalink, or a post page's only article. */
export function articlesOf(doc: Document, code: string): Element[] {
  const articles = [...doc.querySelectorAll("article")];
  const proven = articles.filter(article => permalinkOf(article)?.code === code);
  if (proven.length) return proven;
  const main = [...doc.querySelectorAll("main article")];
  if (postRef(pathOf(doc))?.code !== code || main.length !== 1) return [];
  // During a same-document navigation the previous article can outlive its URL.
  for (const link of main[0].querySelectorAll("a[href]")) {
    const ref = postRef(link.getAttribute("href"));
    if (ref && ref.code !== code) return [];
  }
  return main;
}

/** The innermost buttons of `scope` around an icon labelled `label`. */
function iconButtons(scope: Element, label: string): Element[] {
  const icons = scope.querySelectorAll('[aria-label="' + label + '" i]');
  const buttons = new Set<Element>();
  for (const icon of icons) {
    const button = icon.closest(BUTTONS);
    if (button && scope.contains(button)) buttons.add(button);
  }
  return [...buttons];
}

/** A post's like or save control, in its action bar (its first section), and the state it shows. */
export function postControl(article: Element, action: "like" | "save"): { element: Element | null; state: ActReport["state"]; count: number } {
  const bar = article.querySelector("section");
  if (!bar) return { element: null, state: "unknown", count: 0 };
  return iconControl(bar, action);
}

function iconControl(bar: Element, action: "like" | "save") {
  const off = iconButtons(bar, ICONS[action].off);
  const on = iconButtons(bar, ICONS[action].on);
  const all = [...off, ...on];
  const state: ActReport["state"] = on.length && !off.length ? "on" : off.length && !on.length ? "off" : "unknown";
  return { element: all.length === 1 ? all[0] : null, state, count: all.length };
}

/** The follow buttons for `user`: the profile header's on their profile, else their rows'. */
export function followControls(doc: Document, user: string): Element[] {
  const lower = user.toLowerCase();
  const onProfile = pathOf(doc).split("/")[1]?.toLowerCase() === lower;
  const isFollow = (button: Element) => FOLLOW.test(buttonLabel(button)) || FOLLOWING.test(buttonLabel(button));
  if (onProfile) {
    const header = [...doc.querySelectorAll("main header")].flatMap(scope => [...scope.querySelectorAll(BUTTONS)])
      .filter(button => isFollow(button) && !button.querySelector(BUTTONS));
    const owned = header.filter(button => ownsButton(button, lower));
    if (header.length) return owned.length ? owned : header;
  }
  const rows = [...doc.querySelectorAll(`img[alt="${user}'s profile picture"]`)].map(avatar => personRow(avatar).closest("[data-pressable-container]") ?? personRow(avatar));
  return [...new Set(rows)].flatMap(row => [...row.querySelectorAll(BUTTONS)].filter(isFollow))
    .filter(button => !button.querySelector(BUTTONS));
}

const PICTURE = /^(.+)'s profile picture$/;

/**
 * Whether `button` belongs to `user` (lower case): the nearest ancestor that holds a profile
 * picture holds theirs. After a follow, Instagram shows suggested accounts with their own Follow
 * buttons beside the header's; each sits with its account's picture.
 */
function ownsButton(button: Element, user: string): boolean {
  for (let node = button.parentElement; node; node = node.parentElement) {
    const owners = [...node.querySelectorAll("img[alt]")].map(img => PICTURE.exec(img.getAttribute("alt") ?? "")?.[1]?.toLowerCase()).filter(Boolean);
    if (owners.length) return owners.includes(user);
  }
  return true;
}

const followState = (button: Element | null): ActReport["state"] =>
  !button ? "unknown" : FOLLOWING.test(buttonLabel(button)) ? "on" : FOLLOW.test(buttonLabel(button)) ? "off" : "unknown";

function clearMark(doc: Document, mark?: string) {
  for (const marked of doc.querySelectorAll(mark ? `[${MARK}="${mark}"]` : `[${MARK}]`)) marked.removeAttribute(MARK);
}

// Match exact, unshared URLs from the clips response, including posters for blob players.
// A shared file is ambiguous, and a conflicting permalink vetoes the match.
const playerFiles = new Map<string, string | null>();
const playerPosters = new Map<string, string | null>();
export function rememberPlayer(code: string, file: string, poster = false) {
  const files = poster ? playerPosters : playerFiles;
  const prior = files.get(file);
  files.set(file, prior === undefined || prior === code ? code : null);
  if (files.size > 360) files.delete(files.keys().next().value!);
}

// Response order guides scrolling only. Never infer the target of a click from position.
const playerIds = new Map<string, string>();
const playerAuthors = new Map<string, string>();
export function rememberAuthor(code: string, user: string, id?: string | null) {
  if (id && /^\d+$/.test(id)) {
    playerIds.set(id, code);
    if (playerIds.size > 120) playerIds.delete(playerIds.keys().next().value!);
  }
  if (!validUser(user)) return;
  playerAuthors.set(code, user.toLowerCase());
  if (playerAuthors.size > 120) playerAuthors.delete(playerAuthors.keys().next().value!);
}

export function playerDistance(doc: Document, to: string, swipe: number) {
  const middle = doc.documentElement.clientHeight / 2;
  let from: string | undefined;
  for (const video of doc.querySelectorAll("video")) {
    const rect = video.getBoundingClientRect();
    if (rect.top >= middle || rect.bottom <= middle) continue;
    const parent = video.closest("[data-media-id], [data-shortcode]");
    const id = parent?.getAttribute("data-media-id")?.split("_")[0];
    from = playerFiles.get(video.currentSrc || video.src) ?? playerPosters.get(video.poster)
      ?? parent?.getAttribute("data-shortcode") ?? (id ? playerIds.get(id) : undefined);
    break;
  }
  // A stale route must not turn the second and third swipes into jumps of two and three.
  if (!from && swipe) return swipe;
  from ??= postRef(pathOf(doc))?.code;
  const order = [...playerAuthors.keys()];
  const a = from ? order.indexOf(from) : -1;
  const b = order.indexOf(to);
  return a < 0 || b < 0 ? 0 : Math.max(-4, Math.min(4, b - a));
}

function activeGroup(doc: Document, code: string) {
  const user = playerAuthors.get(code);
  if (!user || postRef(pathOf(doc))?.code !== code) return null;
  // Some players have no group role. The single-video boundary still
  // separates their action rail and author from the next reel.
  const candidates: Element[] = [];
  for (const video of doc.querySelectorAll("video")) {
    let scope: Element | null = null;
    for (let node: Element | null = video.parentElement; node && node !== doc.body; node = node.parentElement) {
      if (node.tagName === "MAIN" || node.querySelectorAll("video").length !== 1) break;
      scope = node;
      if (node.tagName === "ARTICLE") break;
    }
    if (scope) candidates.push(scope);
  }
  const matches = candidates.filter(group => {
    const video = group.querySelector("video");
    if (!video || group.querySelectorAll("video").length !== 1) return false;
    const shares = group.querySelectorAll('[aria-label^="Share post by " i], [aria-label^="Share reel by " i]');
    if (shares.length > 1 || shares.length === 1 && shares[0].getAttribute("aria-label")?.trim().toLowerCase()
        .replace(/^share (post|reel) by @?/, "") !== user) return false;
    if (![...group.querySelectorAll("a[href]")].some(link => {
      try {
        const url = new URL(link.getAttribute("href")!, ORIGIN);
        const label = (link.getAttribute("aria-label") ?? link.textContent ?? "").trim().toLowerCase();
        return url.origin === ORIGIN && (label === user + " reels" ||
          url.pathname.toLowerCase() === "/" + user + "/" || url.pathname.toLowerCase() === "/" + user + "/reels/");
      } catch { return false; }
    })) return false;
    if (!shares.length) {
      const owners = new Set([...group.querySelectorAll("a[href]")].map(link => userOf(link.getAttribute("href"))?.toLowerCase()).filter(Boolean));
      if (postRef(pathOf(doc))?.code !== code || owners.size !== 1 || !owners.has(user)) return false;
    }
    const rect = video.getBoundingClientRect();
    const height = doc.documentElement.clientHeight;
    return height > 0 && rect.top < height / 2 && rect.bottom > height / 2 &&
      Math.min(rect.bottom, height) - Math.max(rect.top, 0) >= height / 2;
  });
  // Nested wrappers can describe the same player.
  return new Set(matches.map(group => group.querySelector("video"))).size === 1 ? matches[0] : null;
}

// The tab can mount several players at once. A URL or the first visible video alone
// cannot identify the control. Stop at the smallest single-player action group.
function reelGroups(doc: Document, code: string, action: ActAction) {
  const groups = new Set<Element>();
  const path = pathOf(doc);
  const tabCode = path.startsWith("/reels/") ? postRef(path)?.code : undefined;
  const active = tabCode === code ? activeGroup(doc, code) : null;
  for (const video of doc.querySelectorAll<HTMLVideoElement>("video")) {
    const fileCode = playerFiles.get(video.currentSrc || video.src);
    const posterCode = playerPosters.get(video.poster);
    let group: Element | null = null;
    let scope: Element | null = null;
    const codes = new Set<string>();
    if (fileCode) codes.add(fileCode);
    const matched = active?.contains(video);
    if (posterCode) codes.add(posterCode);
    for (let node = video.parentElement; node && node !== doc.body; node = node.parentElement) {
      if (node.querySelectorAll("video").length !== 1) break;
      if (node.tagName === "MAIN") break;
      scope = node;
      if (!group && node.querySelector('[aria-label="Like" i], [aria-label="Unlike" i]') &&
          (action !== "save" || node.querySelector('[aria-label="Save" i], [aria-label="Remove" i]')) &&
          (action !== "follow" || [...node.querySelectorAll(BUTTONS)].some(button => followState(button) !== "unknown"))) group = node;
      if (node.tagName === "ARTICLE" || (group && node.matches('[role="group"]') && (!matched || node.contains(active!)))) break;
    }
    if (!scope || !group) continue;
    for (const node of [scope, ...scope.querySelectorAll("[data-media-id], [data-shortcode]")]) {
      const short = node.getAttribute("data-shortcode");
      if (validCode(short)) codes.add(short);
      const id = node.getAttribute("data-media-id")?.split("_")[0];
      if (id) codes.add(playerIds.get(id) ?? "unrecognized");
    }
    if (!fileCode) {
      for (const image of scope.querySelectorAll<HTMLImageElement>("img")) {
        const poster = playerPosters.get(image.currentSrc || image.src);
        if (poster) codes.add(poster);
      }
    }
    for (const link of scope.querySelectorAll("a[href]")) {
      let url: URL;
      try { url = new URL(link.getAttribute("href")!, ORIGIN); } catch { continue; }
      const ref = url.origin === ORIGIN && postRef(url.pathname);
      if (ref) codes.add(ref.code);
    }
    // A stale tab URL must never override a mounted player's own evidence.
    // With no media evidence, require both the active route and a unique owner.
    if (!codes.size && matched && [...playerAuthors.values()].filter(name => name === playerAuthors.get(code)).length === 1) codes.add(code);
    if (codes.size === 1 && codes.has(code) && (!posterCode || posterCode === code)) groups.add(action === "follow" ? scope : group);
  }
  return [...groups];
}

function reelFollows(group: Element, user: string) {
  return [...group.querySelectorAll(BUTTONS)].filter(button => {
    if (button.querySelector(BUTTONS) || followState(button) === "unknown") return false;
    for (let row = button.parentElement; row && group.contains(row); row = row.parentElement) {
      const owners = new Set([...row.querySelectorAll("a[href]")].map(link => userOf(link.getAttribute("href"))?.toLowerCase()).filter(Boolean));
      if (owners.size) return owners.size === 1 && owners.has(user.toLowerCase());
    }
    return false;
  });
}

interface ActArgs { parent?: unknown; reel?: unknown; write?: unknown; action?: unknown; code?: unknown; user?: unknown; on?: unknown; id?: unknown; dryRun?: unknown; text?: unknown }

const report = (base: Partial<ActReport> & Pick<ActReport, "status" | "dryRun" | "path">): ActReport => ({
  action: null, target: null, on: null, proven: 0, controls: 0, state: "unknown", wouldClick: [], ...base,
});

/** Finds the control and proves it. Exported for the tests. */
export function locate(doc: Document, args: ActArgs): { report: ActReport; control: Element | null } {
  const dryRun = args?.dryRun === true;
  const path = pathOf(doc);
  const action = args?.action === "like" || args?.action === "save" || args?.action === "follow" ? args.action : null;
  const on = typeof args?.on === "boolean" ? args.on : null;
  const target = action === "follow" ? (validUser(args?.user) ? args.user : null) : validCode(args?.code) ? args.code : null;
  if (!action || on === null || !target) {
    return { report: report({ status: "bad-args", dryRun, path, action, target, on, reason: "needs an action, a code or user, and a boolean on" }), control: null };
  }
  const base = { dryRun, path, action, target, on };
  if (!dryRun && doc.querySelector(DIALOG)) return { report: report({ ...base, status: "busy", reason: "a dialog is open" }), control: null };
  let element: Element | null = null;
  let state: ActReport["state"] = "unknown";
  let proven = 0;
  let controls = 0;
  let groups: Element[] | undefined;
  if (args.reel !== undefined) {
    if (!validCode(args.reel) || (action !== "follow" && target !== args.reel)) {
      return { report: report({ ...base, status: "bad-args" }), control: null };
    }
    groups = reelGroups(doc, args.reel, action);
    if (!groups.length) groups = [...doc.querySelectorAll("article")].filter(article => !article.querySelector("video") && permalinkOf(article)?.code === args.reel);
    if (groups.length !== 1) return { report: report({ ...base, status: groups.length ? "ambiguous" : "not-found", proven: groups.length }), control: null };
  }
  if (!groups && action !== "follow" && postRef(path)?.code === target && !doc.querySelector("article")) {
    // Individual reel pages can have a standalone action rail instead of an article.
    groups = reelGroups(doc, target, action);
  }
  if (action === "follow") {
    const found = groups ? reelFollows(groups[0], target) : followControls(doc, target);
    proven = found.length ? 1 : 0;
    controls = found.length;
    element = found.length === 1 ? found[0] : null;
    state = followState(element);
    if (!found.length) return { report: report({ ...base, status: "not-found", reason: "no follow button for this account here" }), control: null };
    if (found.length > 1) return { report: report({ ...base, status: "ambiguous", proven, controls, reason: "several follow buttons for this account" }), control: null };
  } else {
    const articles = groups ?? articlesOf(doc, target);
    proven = articles.length;
    if (!articles.length) return { report: report({ ...base, status: "not-found", reason: "no article here proves it is this post" }), control: null };
    if (articles.length > 1) return { report: report({ ...base, status: "ambiguous", proven, reason: "several articles prove they are this post" }), control: null };
    const found = groups && !!groups[0].querySelector("video") ? iconControl(groups[0], action) : postControl(articles[0], action);
    element = found.element;
    state = found.state;
    controls = found.count;
  }
  if (element && state === (on ? "on" : "off")) return { report: report({ ...base, status: "satisfied", proven, controls, state }), control: null };
  if (!element || state === "unknown") return { report: report({ ...base, status: "no-control", proven, controls, state, reason: "no single control for this here" }), control: null };
  const confirm = action === "follow" && !on ? ['dialog "Unfollow"'] : [];
  return { report: report({ ...base, status: "would-click", proven, controls, state, wouldClick: [`[${MARK}]`, ...confirm] }), control: element };
}

export function postStates(doc: Document) {
  const codes = new Set([...doc.querySelectorAll("article")].map(article => permalinkOf(article)?.code));
  const path = pathOf(doc);
  codes.add(postRef(path)?.code);
  const states: { code: string; action: "like" | "save"; on: boolean }[] = [];
  for (const code of [...codes].slice(-24)) {
    if (!code) continue;
    for (const action of ["like", "save"] as const) {
      const { report } = locate(doc, { code, action, on: true, reel: path.startsWith("/reels/") ? code : undefined });
      if (report.controls === 1 && report.state !== "unknown") states.push({ code, action, on: report.state === "on" });
    }
  }
  return states;
}

/** `act`: a report (dry run, refusal, satisfied), or the steps that click and wait for the answer. */
export function act(doc: Document, args: ActArgs): ActReport | CommandSteps {
  const { report: found, control } = locate(doc, args);
  if (found.dryRun || found.status !== "would-click" || !control) return found;
  clearMark(doc);
  const token = lastToken = tokenOf(args.write) ?? `act.${++tokens}`;
  control.setAttribute(MARK, token);
  const id = typeof args?.id === "string" && /^\d{1,30}$/.test(args.id) ? args.id : null;
  expect({ token, action: found.action as ActAction, on: found.on!, id });
  setTimeout(() => clearMark(doc, token), WRITE_MS + CONFIRM_MS);
  const unfollow = found.action === "follow" && !found.on;
  if (unfollow && tokenOf(args.write)) {
    const path = pathOf(doc);
    const previous = new Set(doc.querySelectorAll(CONFIRM));
    // Keep the optional dialog under the same live call and grant. A direct
    // withdrawal may answer without a dialog. Read that answer on timeout.
    return {
      guard: (element, completed) => {
        if (!completed) return element === control && control.isConnected && locate(doc, args).control === control;
        if (completed !== 1 || !element || lastToken !== token || resultOf(token) ||
            pathOf(doc) !== path || element !== unfollowButton(doc)) return false;
        const dialog = element.closest(CONFIRM);
        if (!dialog || previous.has(dialog)) return false;
        const user = found.target!.toLowerCase();
        const owners = [...dialog.querySelectorAll("a[href]")].map(a => userOf(a.getAttribute("href"))).filter(Boolean);
        if (owners.some(name => name!.toLowerCase() !== user)) return false;
        // The profile sheet often has no profile link. In that case require
        // the very button that opened it, still marked in this document.
        return owners.length > 0 || (control.isConnected && control.getAttribute(MARK) === token &&
          !dialog.contains(control) && (path.toLowerCase() === "/" + user + "/" ||
            [...dialog.querySelectorAll("img[alt]")].some(img =>
              PICTURE.exec(img.getAttribute("alt") ?? "")?.[1]?.toLowerCase() === user) ||
            (dialog.textContent ?? "").toLowerCase().includes("@" + user + "?")));
      },
      steps: [
        { op: "click", target: { css: `[${MARK}="${token}"]`, strict: true } },
        { op: "click", target: { css: `${CONFIRM} :is(${BUTTONS})`, text: "Unfollow", exact: true, strict: true }, timeoutMs: CONFIRM_MS },
      ],
      until: () => resultOf(token) !== null,
      deadlineMs: WRITE_MS + CONFIRM_MS,
    };
  }
  const settled = (now: Document) => {
    const answer = resultOf(token);
    const done = answer !== null;
    if (done) clearMark(now, token);
    // Unfollowing asks to confirm in a dialog; withdrawing a request often does not. Either ends
    // this click, and `confirmUnfollow` clicks the dialog's button when there is one.
    return done || (unfollow && unfollowButton(now) !== null);
  };
  // A sticky header can cover a control whose center is technically
  // inside the viewport. Move it clear before asking for the guarded click.
  const target = { css: "[" + MARK + '="' + token + '"]', strict: true };
  const steps: CommandSteps["steps"] = [];
  if (pathOf(doc) === "/" && found.action !== "follow" && doc.elementFromPoint) {
    const rect = control.getBoundingClientRect();
    const y = rect.top + rect.height / 2;
    const hit = doc.elementFromPoint(rect.left + rect.width / 2, y);
    if (hit && !control.contains(hit) && rect.height > 0) {
      steps.push({ op: "scroll", to: { by: { y: Math.round(y - doc.documentElement.clientHeight / 2) } } });
    }
  }
  steps.push({ op: "click", target, timeoutMs: 750 });
  return {
    guard: (element, completed) => {
      if (!control.isConnected || !(steps.length === 2 && completed === 0 || element === control)) return false;
      const live = locate(doc, args);
      return live.control === control && live.report.state === found.state && live.report.status === "would-click";
    },
    steps,
    until: settled,
    deadlineMs: WRITE_MS,
  };
}

/**
 * Where Unfollow asks: a dialog, or the profile's Following sheet, which the website draws in a
 * `role="presentation"` layer with Unfollow among its rows.
 */
const CONFIRM = ':is([role="dialog"], [role="presentation"])';

/** The Unfollow button of the confirm dialog or sheet, when exactly one shows. */
function unfollowButton(doc: Document): Element | null {
  const found = [...doc.querySelectorAll(`${CONFIRM} :is(${BUTTONS})`)].filter(button => buttonLabel(button) === "Unfollow" && !button.querySelector(BUTTONS));
  return found.length === 1 ? found[0]! : null;
}

/**
 * After an unfollow's click: confirms in the dialog when it asks, and waits for Instagram's answer.
 * A report when the answer came already (`answered`) or no dialog asks (`no-dialog`): a withdrawn
 * request ends without one, and its outcome is the tapped answer (`actResult`).
 */
export function confirmUnfollow(doc: Document, user?: unknown, write?: unknown): { status: "answered" | "no-dialog" } | CommandSteps {
  const token = tokenOf(write) ?? lastToken;
  if (!token || token !== lastToken || resultOf(token) !== null) return { status: "answered" };
  const control = unfollowButton(doc);
  const dialog = control?.closest(CONFIRM);
  const owns = () => typeof user === "string" && !!user && !!dialog && dialog.isConnected &&
    doc.location.pathname.toLowerCase() === "/" + user.toLowerCase() + "/" &&
    [...dialog.querySelectorAll("a[href]")].some(link => link.getAttribute("href")?.toLowerCase() === doc.location.pathname.toLowerCase()) &&
    unfollowButton(doc) === control;
  if (user !== undefined && !owns() || !control) return { status: "no-dialog" };
  return {
    guard: target => target === control && owns(),
    steps: [{ op: "click", target: { css: `${CONFIRM} :is(${BUTTONS})`, text: "Unfollow", exact: true }, timeoutMs: CONFIRM_MS }],
    until: () => resultOf(token) !== null,
    deadlineMs: WRITE_MS,
  };
}

const BOX = ':is(textarea[aria-label^="Add a comment"], form textarea[placeholder^="Add a comment"])';

/**
 * The comment box for post `code`: the one inside the one article that proves by its permalink
 * that it shows the post, or, on the post's own comments page with no article at all (a post shown
 * before cannot linger there), the page's one box. Exported for the tests.
 */
export function commentBoxes(doc: Document, code: string): { boxes: HTMLTextAreaElement[]; matched: "article" | "comments-page" | null; proven: number } {
  const articles = [...doc.querySelectorAll("article")].filter(article => permalinkOf(article)?.code === code);
  if (articles.length > 1) return { boxes: [], matched: null, proven: articles.length };
  if (articles.length === 1) return { boxes: [...articles[0]!.querySelectorAll<HTMLTextAreaElement>(BOX)], matched: "article", proven: 1 };
  const onComments = /\/comments\/?$/.test(pathOf(doc)) && postRef(pathOf(doc).replace(/comments\/?$/, ""))?.code === code;
  if (onComments && !doc.querySelector("article")) return { boxes: [...doc.querySelectorAll<HTMLTextAreaElement>(BOX)], matched: "comments-page", proven: 1 };
  return { boxes: [], matched: null, proven: 0 };
}

/**
 * `comment`: posts through the comment box of the post `code`, once an article proves by its
 * permalink that it shows the post (or the post's comments page shows no article at all); the path
 * alone is no proof, since Instagram's route changes before the previous post leaves the page.
 */
export function comment(doc: Document, args: ActArgs): ActReport | CommandSteps {
  const dryRun = args?.dryRun === true;
  const path = pathOf(doc);
  const code = validCode(args?.code) ? args.code : null;
  const text = typeof args?.text === "string" ? args.text.trim() : "";
  const base = { dryRun, path, action: "comment", target: code, on: true };
  if (!code || !text || text.length > 2200) return report({ ...base, status: "bad-args", reason: "needs a code and 1 to 2200 characters" });
  if (postRef(path.replace(/comments\/$/, ""))?.code !== code) return report({ ...base, status: "not-found", reason: "this page is not the post" });
  if (doc.querySelector(DIALOG)) return report({ ...base, status: "busy" });
  const found = commentBoxes(doc, code);
  if (found.proven > 1) return report({ ...base, status: "ambiguous", proven: found.proven, reason: "several articles prove they are this post" });
  if (!found.matched) return report({ ...base, status: "not-found", reason: "no article here proves it is this post" });
  const boxes = found.boxes;
  if (boxes.length !== 1) return report({ ...base, status: boxes.length ? "ambiguous" : "no-control", proven: 1, controls: boxes.length, matched: found.matched, reason: "needs one comment box" });
  if (clean(boxes[0]!.value, 2200)) return report({ ...base, status: "busy", proven: 1, controls: 1, matched: found.matched, reason: "the comment box holds text" });
  // The mark goes on the box's section: Instagram draws the box again once it holds text, and the
  // comments page puts its Post button beside the form, not in it.
  const holder = boxes[0]!.closest("section") ?? boxes[0]!.closest("form");
  if (!holder) return report({ ...base, status: "no-control", proven: 1, controls: 1, matched: found.matched, reason: "the comment box has no section or form" });
  const parents = args.parent ? [...doc.querySelectorAll("main time")].filter(time => commentKey(time) === args.parent) : [];
  const reply = parents.length === 1 ? replyButton(commentRow(parents[0]!)) : null;
  if (args.parent && !reply) return report({ ...base, status: "no-control", reason: "Reply is unavailable. Choose a mention instead." });
  const out = report({ ...base, status: "would-click", proven: 1, controls: 1, matched: found.matched, wouldClick: [BOX, 'section button "Post"'] });
  if (dryRun) return out;
  clearMark(doc);
  const token = lastToken = tokenOf(args.write) ?? `act.${++tokens}`;
  holder.setAttribute(MARK, token);
  reply?.setAttribute(MARK, token + ".reply");
  setTimeout(() => clearMark(doc, token), 15_000);
  const id = typeof args?.id === "string" && /^\d{1,30}$/.test(args.id) ? args.id : null;
  expect({ token, action: "comment", on: true, id });
  const scope = `[${MARK}="${token}"]`;
  return {
    guard: (element, completed) => !!element && holder.isConnected &&
      (reply && !completed ? element === reply && commentKey(parents[0]!) === args.parent : holder.contains(element)) &&
      postRef(doc.location.pathname.replace(/comments\/$/, ""))?.code === code,
    steps: [
      ...(reply ? [{ op: "click" as const, target: { css: '[' + MARK + '="' + token + '.reply"]', strict: true } }] : []),
      { op: "fill", target: { css: `${scope} ${BOX}`, strict: true }, value: text },
      { op: "click", target: { css: `${scope} :is(button, [role=button])`, text: "Post", exact: true }, timeoutMs: 3000 },
    ],
    until: () => resultOf(token) !== null,
    deadlineMs: 15_000,
  };
}

export interface RevealReport {
  status: "shown" | "not-found" | "bad-args";
  /** Which way the page would scroll, or did: -1 up, 1 down. */
  direction?: -1 | 1;
  reason?: string;
}

/** How far one `reveal` scrolls, as a share of the viewport. */
const REVEAL_SHARE = 0.8;

/**
 * `reveal({ code })`: brings the article of post `code` back onto the page when the site has taken
 * it off (it keeps a few articles of a long feed). The feed's order (`feedOrderOf`) says whether
 * it lies above or below the articles shown; one step scrolls that way and waits for its
 * permalink. Only a mounted permalink permits a fresh guarded lookup.
 */
export function reveal(doc: Document, args: { code?: unknown } | undefined, order: readonly string[] = feedOrderOf()): RevealReport | CommandSteps {
  const code = validCode(args?.code) ? args.code : null;
  if (!code) return { status: "bad-args", reason: "needs a code" };
  if (articlesOf(doc, code).length) return { status: "shown" };
  const at = order.indexOf(code);
  const anchors = [...doc.querySelectorAll("article")].map(article => ({
    index: order.indexOf(permalinkOf(article)?.code ?? ""), rect: article.getBoundingClientRect(),
  })).filter(anchor => anchor.index >= 0);
  if (at < 0 || !anchors.length) return { status: "not-found", reason: "the feed does not place this post" };
  const nearest = anchors.reduce((a, b) => Math.abs(a.index - at) < Math.abs(b.index - at) ? a : b);
  const height = doc.defaultView?.innerHeight || 800;
  const stride = nearest.rect.height || height * REVEAL_SHARE;
  const y = nearest.rect.top + (at - nearest.index) * stride;
  return {
    steps: [{ op: "scroll", to: { by: { y: Math.round(y) } } }],
    until: now => articlesOf(now, code).length === 1,
    deadlineMs: 1250,
  };
}

/** The answer to the last write started, and clears any mark left. */
export function actResult(doc: Document, write?: unknown) {
  const token = tokenOf(write) ?? lastToken;
  if (token) clearMark(doc, token);
  return { token, mutation: token ? resultOf(token) : null, roots: takeRoots() };
}
