import { pageTitle } from "../shared/title.ts";
export { pageTitle } from "../shared/title.ts";
import { cssPath } from "../page/reels.ts";
import { value, type CommandSteps } from "hacklet/sdk/page";
import { ORIGIN, postRef, validCode, validUser } from "../model.ts";
import {
  connections, connectionsRoot, directList, inboxScroller, listIndex, accountOf, activityAnchors, activityKey, buttonLabel, activityRow, AVATAR, clean, commentKey, commentRow, failureText, GRID, gridKey, MESSAGE, messageKey, navOf,
  ownProfile, permalinkOf, personKey, personRow, readActivity, readComment, readGridItem, readMessage, readPerson, readPost, readProfile,
  readStory, readTag, readThread, readThreadHeader, storyKey, THREAD, threadKeys,
} from "./read.ts";

/**
 * instagram.com's pages. Instagram is a single-page app: right after a navigation the page can still
 * show the previous page, so pages whose URL names their subject (a post, a profile) wait for that
 * subject. Instagram's own failure text becomes the route's error.
 */

export type CommandResult = CommandSteps | { satisfied: true };

function check(doc: Document) {
  if (doc.readyState === "loading") return false;
  const failure = failureText(doc);
  if (failure) throw new Error(failure);
  return true;
}

const path = (doc: Document) => doc.location.pathname;

// ---- Ready readers ----------------------------------------------------------------------------

/** A Following or Favorites feed that shows its empty-state heading and no post. */
export const emptyVariant = (doc: Document, main: Element) => new URLSearchParams(doc.location.search).has("variant")
  && main.querySelector("article") === null && main.querySelector("h3") !== null;

/** Home: once the feed shows a post, or a Following or Favorites feed shows its empty-state heading. */
export const feedReady = (doc: Document) => {
  if (!check(doc)) return false;
  const main = doc.querySelector("main");
  return main !== null && (main.querySelector("article") !== null || emptyVariant(doc, main));
};

/** A post, once the page shows the post its URL names. */
export function postReady(doc: Document) {
  if (!check(doc)) return false;
  const code = postRef(path(doc))?.code;
  return [...doc.querySelectorAll("article")].some(article => permalinkOf(article)?.code === code)
    || (doc.querySelector("main article") !== null && doc.querySelectorAll("main article").length === 1 && doc.querySelector(`main a[href*="/${code}/"]`) !== null);
}

/** Comments, once the page shows the comment box or a comment. */
export const commentsReady = (doc: Document) =>
  check(doc) && (doc.querySelector("main time") !== null || doc.querySelector('textarea[aria-label^="Add a comment"]') !== null);

/** A profile, once the header names the profile in the URL. */
export function profileReady(doc: Document) {
  if (!check(doc)) return false;
  const user = path(doc).split("/")[1]?.toLowerCase();
  const name = clean(doc.querySelector("main header h2")?.textContent ?? doc.querySelector("main header h1")?.textContent, 40).toLowerCase();
  return (name !== "" && name === user) || (user !== undefined && ownProfile(doc.querySelector("main"), user) !== null);
}

/** Followers and following, once a row or the empty text shows. */
export function followsReady(doc: Document) {
  const root = connectionsRoot(doc);
  return check(doc) && !!root && (connections(root, 1).rows.length > 0 || /No (followers|users)|isn't following anyone/i.test(root.textContent ?? ""));
}

/** Explore, once the grid shows. */
export const EXPLORE_TILES = 'a[href^="/p/"], a[href^="/reel/"]';
export const exploreReady = (doc: Document) => check(doc) && /^\/explore\/?$/.test(path(doc)) &&
  !doc.querySelector('main header a[href$="/followers/"], main a[href$="/tagged/"]') &&
  !!doc.querySelector(`main :is(${EXPLORE_TILES})`);

/** Search, once the search box shows. */
export const searchReady = (doc: Document) => check(doc) && doc.querySelector('input[placeholder="Search"]') !== null;

/** Keyword and hashtag results, once the grid or the "No results" text shows. */
export const keywordReady = (doc: Document) =>
  check(doc) && (doc.querySelector(`main :is(${GRID})`) !== null || /No results|No posts/i.test(doc.querySelector("main")?.textContent ?? ""));

/** Notifications, once a row or the empty text shows. */
export const activityReady = (doc: Document) =>
  check(doc) && (activityAnchors(doc).length > 0 || /Activity on your posts|No notifications/i.test(doc.body?.textContent ?? "")
    || doc.querySelector("h4") !== null);

/** The inbox, once it shows a chat or Instagram's empty text. */
export function inboxReady(doc: Document) {
  if (!check(doc) || !/^\/direct\/(inbox|requests)\/?$/.test(path(doc))) return false;
  const list = directList(doc, path(doc).includes("/requests"));
  return list.empty || list.rows.length > 0;
}

/** A chat, once its message box shows. */
export const threadReady = (doc: Document) => check(doc) && !!doc.querySelector("h2") && !!doc.querySelector(BOX + ", " + MESSAGE);

/** The account evidence, as the router wants it: the username, `false` signed out, `null` unknown. */
export function accountEvidence(doc: Document): string | false | null {
  const found = accountOf(doc);
  return found === null ? null : found === false ? false : found.user;
}

// ---- Value readers ----------------------------------------------------------------------------

/** The page title (`h1`), such as a hashtag on a keyword page. */
export const title = value(doc => clean(pageTitle(doc.querySelector("main h1")?.textContent ?? ""), 80) || null, { root: "main" });

/** The search box's text, so the screen can show what the website searched for. */
export const query = value(doc => doc.querySelector<HTMLInputElement>('input[placeholder="Search"]')?.value ?? null, { root: 'input[placeholder="Search"]', fields: true });

// ---- Commands ---------------------------------------------------------------------------------

/** A grid can stop at its last tile. Home has virtual spacers after mounted articles. */
export function stepTo(doc: Document, selector: string): number | null {
  const items = doc.querySelectorAll(selector);
  const last = items[items.length - 1];
  const view = doc.defaultView;
  if (!last || !view || typeof last.getBoundingClientRect !== "function") return null;
  const rect = last.getBoundingClientRect();
  const height = view.innerHeight || 0;
  const end = Math.max(0, (doc.scrollingElement?.scrollHeight ?? 0) - height);
  if (!(rect.height > 0) || !(height > 0)) return null;
  const below = Math.round(rect.bottom + view.scrollY);
  // Already there, and nothing came: the end it is, as before.
  if (view.scrollY >= below - 1) return null;
  return Math.max(0, Math.min(below, end));
}

const homeSteps = new WeakMap<Document, { href: string; y: number }>();

/** Compare both offsets with the last target, and the current viewport with the live bottom. */
export function homePosition(doc: Document) {
  const previous = homeSteps.get(doc);
  const view = doc.defaultView;
  if (!previous || previous.href !== doc.location.href || path(doc) !== "/" || !view || !doc.scrollingElement) return { measured: false };
  const bottom = Math.max(0, doc.scrollingElement.scrollHeight - (doc.scrollingElement.clientHeight || view.innerHeight));
  const offsetDelta = Math.round(view.scrollY - previous.y);
  return { measured: true, offsetDelta, bottomDelta: bottom - previous.y, drifted: bottom - view.scrollY > 2 || offsetDelta < -2 };
}

/** A late delivery can replace every mounted article after a paging step. */
export function pastHomeStep(doc: Document) {
  const step = homeSteps.get(doc);
  return !!step && step.href === doc.location.href && step.y > 0 && (doc.defaultView?.scrollY ?? 0) >= step.y - 2;
}

/** A missing layout permits a later measurement. Only the feed proves growth. */
export function loadMore(doc: Document, args?: Record<string, unknown>): CommandSteps | { layout: false; reason?: string } {
  if (args?.list) {
    const route = path(doc);
    const list = args.list;
    const matches = list === "comments" ? /\/comments\/?$/.test(route)
      : list === "people" ? /\/(followers|following)\/?$/.test(route)
      : list === "messages" ? /^\/direct\/t\/[^/]+\/?$/.test(route)
      : list === "threads" && /^\/direct\/inbox\/?$/.test(route);
    if (!matches) return { layout: false };
    if (list === "messages") {
      // A chat scrolls in a column-reverse box, so its oldest end is the most negative offset, which
      // the browser clamps to. Instagram fetches the earlier messages there and mounts them first.
      const first = () => {
        const messages = listIndex(doc, null).messages();
        return messages.rows[0] ? messages.key(messages.rows[0]) : null;
      };
      const before = first();
      const row = doc.querySelector(MESSAGE);
      const box = row && inboxScroller(doc, row);
      if (!before || !box || box === doc.scrollingElement) return { layout: false };
      // `newest` returns to offset 0, the newest end, where Instagram shows what arrives and what
      // the person sends.
      if (args.newest === true) {
        if (box.scrollTop > -2) return { layout: false, reason: "newest" };
        return { steps: [{ op: "scroll", target: { css: cssPath(box), strict: true }, to: { y: 0 } }], until: () => box.scrollTop > -2, deadlineMs: 5_000 };
      }
      return { steps: [{ op: "scroll", target: { css: cssPath(box), strict: true }, to: { y: -box.scrollHeight } }], until: () => first() !== before, deadlineMs: 10_000 };
    }
    if (list === "threads") {
      const last = directList(doc, false).rows.at(-1);
      const box = last && inboxScroller(doc, last);
      if (box && box !== doc.scrollingElement) {
        return { steps: [{ op: "scroll", target: { css: cssPath(box), strict: true }, to: { y: box.scrollHeight } }] };
      }
    }
    if (list === "comments") {
      let box = [...doc.querySelectorAll("main time")].at(-1)?.parentElement;
      while (box && box !== doc.body) {
        if (box.scrollHeight > box.clientHeight && /auto|scroll/.test(doc.defaultView?.getComputedStyle(box).overflowY ?? "")) {
          return { steps: [{ op: "scroll", target: { css: cssPath(box), strict: true }, to: { y: box.scrollHeight } }] };
        }
        box = box.parentElement;
      }
    }
    const page = doc.scrollingElement;
    return page ? { steps: [{ op: "scroll", to: { y: page.scrollHeight } }] } : { layout: false };
  }
  if (!args?.grid) {
    if (path(doc) !== "/") return { layout: false, reason: "route" };
    const blocked = () => doc.querySelector('[role="dialog"],[role="alertdialog"]') !== null;
    if (blocked()) return { layout: false, reason: "dialog" };
    const view = doc.defaultView;
    const page = doc.scrollingElement;
    if (!page || !view?.innerHeight) return { layout: false, reason: "viewport" };
    if (!doc.querySelector("main article")) return { layout: false, reason: "articles" };
    // Virtual spacers can grow after the last article mounts. Measure again
    // on each quiet boundary, without ever stepping away from the spinner.
    // Let the browser clamp the scroll to its limit. Remember the reachable offset.
    const height = page.scrollHeight;
    const y = Math.max(0, height - (page.clientHeight || view.innerHeight));
    const href = doc.location.href;
    homeSteps.set(doc, { href, y });
    return { steps: [{ op: "scroll", to: { y: height } }], guard: () => doc.location.href === href && !blocked() };
  }
  const y = stepTo(doc, args?.grid ? `main :is(${GRID})` : "main article");
  if (y === null) return { layout: false };
  return { steps: [{ op: "scroll", to: { y } }] };
}

/** Opens a story from the tray on the page behind, which counts the view; the native viewer shows it (decision-0020). */
export function openStory(doc: Document, args?: Record<string, unknown>): CommandResult {
  const user = args?.user;
  if (!validUser(user)) throw new Error("Not an account");
  const ring = `div[role="button"][aria-label^="Story by ${user},"]`;
  if (!doc.querySelector(ring)) throw new Error("This story isn't on the page");
  return { steps: [{ op: "click", target: { css: ring } }], navigates: true };
}

/** Opens the chat with the profile shown, through the header's Message button. */
export function message(doc: Document): CommandResult {
  const button = [...doc.querySelectorAll("main header [role=button], main header button")].find(element => clean(element.textContent, 20) === "Message");
  if (!button) throw new Error("This profile shows no Message button");
  return { steps: [{ op: "click", target: { css: "main header :is([role=button], button)", text: "Message", exact: true } }], navigates: true };
}

const CREATE = ':is(header, nav, [role=navigation]) :is(button, [role=button], a):has(svg[aria-label="Create"])';
const CREATE_MENU = '[role="dialog"]:has(svg[aria-label="Post"]):has(svg[aria-label="Story"])';
const POST_FILE = 'form input[type=file][accept="image/jpeg"]:not([multiple])';

export function openCreate(doc: Document): CommandResult {
  if (doc.querySelector(CREATE_MENU)) return { satisfied: true };
  if (path(doc) !== "/" || doc.querySelectorAll(CREATE).length !== 1) throw new Error("No unique Create control");
  return {
    steps: [{ op: "click", target: { css: CREATE, strict: true } }],
    until: now => !!now.querySelector(CREATE_MENU),
    deadlineMs: 4000,
  };
}

/** The mobile editor can replace the menu with a routed photo preview. */
export function photoEditor(doc: Document) {
  if (doc.location.origin !== ORIGIN) return false;
  if (/^\/create\/style\/?$/.test(path(doc)) &&
      [...doc.querySelectorAll('h1,h2,header,[role="heading"],span')].some(node =>
        /^new photo post$/i.test(clean(node.textContent, 60)))) return true;
  return !doc.querySelector(CREATE_MENU) && [...doc.querySelectorAll('[role="dialog"], main')].some(editor =>
    !!editor.querySelector('canvas, img[src^="blob:"], img[src^="data:image/"]') &&
    [...editor.querySelectorAll('button,[role="button"]')].some(button => buttonLabel(button) === "Next"));
}

// One selection belongs to one document, account and picked file.
const selections = new WeakMap<Document, { account: string; file: string; input: Element }>();

export function choosePost(doc: Document, args?: Record<string, unknown>) {
  selections.delete(doc);
  const account = accountEvidence(doc);
  const file = args?.file;
  const menus = doc.querySelectorAll(CREATE_MENU);
  const menu = menus[0];
  const options = menu?.querySelectorAll('svg[aria-label="Post"]');
  const post = options?.length === 1 ? options[0].closest('button,[role="button"],a,[role="menuitem"]') : null;
  const files = doc.querySelectorAll(POST_FILE);
  if (path(doc) !== "/" || typeof account !== "string" || account.toLowerCase() !== args?.account ||
      typeof file !== "string" || menus.length !== 1 || !post || !menu.contains(post) ||
      post.querySelector('svg[aria-label="Story"]') || files.length !== 1) return { status: "unavailable" };
  if (args?.dryRun) return { status: "located" };
  return {
    steps: [{ op: "click", gesture: "tap", target: { css: cssPath(post), strict: true } }],
    guard: element => path(doc) === "/" && accountEvidence(doc) === account && element === post &&
      menu.isConnected && menu.contains(post) && post.contains(options[0]) && doc.querySelectorAll(CREATE_MENU).length === 1,
    until: now => {
      if (now !== doc || !files[0].isConnected || doc.querySelectorAll(POST_FILE).length !== 1) return false;
      selections.set(doc, { account, file, input: files[0] });
      return true;
    },
    deadlineMs: 1500,
  } satisfies CommandSteps;
}

export function attachPost(doc: Document, args?: Record<string, unknown>) {
  const choice = selections.get(doc);
  selections.delete(doc);
  if (!choice || choice.file !== args?.file || choice.account.toLowerCase() !== args.account || args.dryRun)
    return { status: "unavailable" };
  return {
    steps: [{ op: "attachFiles", target: { css: POST_FILE, strict: true }, files: [choice.file], via: "input" }],
    guard: element => path(doc) === "/" && accountEvidence(doc) === choice.account &&
      element === choice.input && doc.querySelectorAll(POST_FILE).length === 1,
    // The editor may still be mounting when the file events finish.
    // The caller checks create.editor independently of event dispatch.
  } satisfies CommandSteps;
}

/** Types a search into the website's search box; the results follow the box. */
export function search(doc: Document, args?: Record<string, unknown>): CommandResult {
  const text = typeof args?.q === "string" ? args.q.slice(0, 100) : "";
  if (args?.people && !/\/(followers|following)\/?$/.test(path(doc))) throw new Error("Not on a connections list");
  const box = args?.people ? 'input[aria-label="Search input"]' : 'input[placeholder="Search"]';
  if (!doc.querySelector(box)) throw new Error("This page has no search box");
  return { steps: [{ op: "fill", target: { css: box }, value: text }], until: now => now.querySelector<HTMLInputElement>(box)?.value === text };
}

const BOX = 'div[role="textbox"][contenteditable="true"]';

/** Opens a chat from the inbox by its row key (`threadKey`). */
export function openThread(doc: Document, args?: Record<string, unknown>): CommandResult {
  const key = typeof args?.key === "string" ? args.key : "";
  const requests = path(doc).includes("/requests");
  const rows = directList(doc, requests).rows;
  const keys = threadKeys(rows);
  const index = rows.findIndex(row => keys.get(row) === key);
  if (!key || index < 0) throw new Error("This chat isn't in the inbox");
  return { steps: [{ op: "click", target: { css: cssPath(rows[index]), strict: true } }],
    guard: element => element === rows[index] && threadKeys(directList(doc, requests).rows).get(element!) === key,
    navigates: true };
}

/** What `sendMessage` reports instead of sending: a dry run, or a refusal. Ids and counts, never text. */
export interface SendReport {
  accountMatch?: boolean;
  dryRun: boolean;
  status: "would-send" | "not-found" | "no-control" | "busy" | "bad-args";
  thread: string | null;
  path: string;
  /** Message boxes found on the page. */
  controls: number;
  reason?: string;
}

/** The thread id of a chat path (`/direct/t/<id>/`), or null. */
export const threadOf = (pathname: string) => /^\/direct\/t\/([A-Za-z0-9_-]{1,80})\/?$/.exec(pathname)?.[1] ?? null;

/**
 * Sends a message through the chat's own message box: types it and presses Enter. It types only
 * once the page proves it is the chat `thread` names (its id in the URL) and shows exactly one
 * message box, and the box is empty or holds this very text. `dryRun: true` locates the box and
 * reports `would-send`, and types nothing. The box empties and the chat shows one more message once
 * sent; Direct's answers come over a socket the tap does not see, so that is the evidence.
 */
export function sendMessage(doc: Document, args?: Record<string, unknown>): CommandResult | SendReport {
  const dryRun = args?.dryRun === true;
  const pathname = path(doc) ?? "";
  const thread = typeof args?.thread === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(args.thread) ? args.thread : null;
  const text = typeof args?.text === "string" ? args.text.trim() : "";
  const report = (status: SendReport["status"], controls = 0, reason?: string): SendReport =>
    ({ dryRun, status, thread, path: pathname, controls, ...(reason ? { reason } : {}) });
  if (!thread || !text || text.length > 1000) return report("bad-args", 0, "needs a thread and 1 to 1000 characters");
  if (threadOf(pathname) !== thread) return report("not-found", 0, "this page is not the chat");
  const boxes = doc.querySelectorAll(BOX);
  if (boxes.length !== 1) return report("no-control", boxes.length, "needs one message box");
  const box = boxes[0]!;
  const held = clean(box.textContent, 2000);
  if (held && held !== clean(text, 2000)) return report("busy", 1, "the message box holds other text");
  if (dryRun) {
    const live = accountEvidence(doc);
    return { ...report("would-send", 1), accountMatch: typeof live === "string" && live.toLowerCase() === args?.account };
  }
  const count = doc.querySelectorAll(MESSAGE).length;
  return {
    guard: element => threadOf(path(doc) ?? "") === thread && box.isConnected &&
      doc.querySelectorAll(BOX).length === 1 && element === box,
    steps: [
      { op: "click", target: { css: BOX } },
      ...(held ? [] : [{ op: "type" as const, target: { css: BOX }, text }]),
      { op: "press", target: { css: BOX }, key: "Enter" },
    ],
    until: now => threadOf(now.location.pathname) === thread && clean(now.querySelector(BOX)?.textContent) === "" && now.querySelectorAll(MESSAGE).length > count,
    deadlineMs: 15_000,
  };
}
