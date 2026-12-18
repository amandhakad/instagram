import { cssPath } from "../page/reels.ts";
import { value, type CommandSteps } from "hacklet/sdk/page";
import { ORIGIN, postRef, validCode, validUser } from "../model.ts";
import {
  accountOf, activityAnchors, activityKey, buttonLabel, activityRow, AVATAR, clean, commentKey, commentRow, failureText, GRID, gridKey, MESSAGE, messageKey, navOf,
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
export const followsReady = (doc: Document) =>
  check(doc) && (doc.querySelector(`main ${AVATAR}`) !== null || /No (followers|users)|isn't following anyone/i.test(doc.querySelector("main")?.textContent ?? ""));

/** Explore, once the grid shows. */
export const exploreReady = (doc: Document) => check(doc) && doc.querySelector(`main :is(${GRID})`) !== null;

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
export const inboxReady = (doc: Document) =>
  check(doc) && (doc.querySelector(THREAD) !== null || /Chats will appear here|No messages/i.test(doc.body?.textContent ?? ""));

/** A chat, once its message box shows. */
export const threadReady = (doc: Document) => check(doc) && !!doc.querySelector("h2") && !!doc.querySelector(BOX + ", " + MESSAGE);

/** The account evidence, as the router wants it: the username, `false` signed out, `null` unknown. */
export function accountEvidence(doc: Document): string | false | null {
  const found = accountOf(doc);
  return found === null ? null : found === false ? false : found.user;
}

// ---- Value readers ----------------------------------------------------------------------------

/** The page title (`h1`), such as a hashtag on a keyword page. */
export const title = value(doc => clean(doc.querySelector("main h1")?.textContent, 80) || null, { root: "main" });

/** The search box's text, so the screen can show what the website searched for. */
export const query = value(doc => doc.querySelector<HTMLInputElement>('input[placeholder="Search"]')?.value ?? null, { root: 'input[placeholder="Search"]', fields: true });

// ---- Commands ---------------------------------------------------------------------------------

/**
 * Where `loadMore` scrolls: just past the last item, so it leaves the view, as does every item
 * above it, and Instagram's loader below it comes in. Never the document's very end, where
 * Instagram keeps autoplaying a video for nobody. Null (the end) when the page has no layout to
 * measure or already stands past its last item.
 */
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

/** A missing layout permits a later measurement. Only the feed proves growth. */
export function loadMore(doc: Document, args?: Record<string, unknown>): CommandSteps | { layout: false } {
  if (args?.list) {
    const route = path(doc);
    const list = args.list;
    const matches = list === "comments" ? /\/comments\/?$/.test(route)
      : list === "people" ? /\/(followers|following)\/?$/.test(route)
      : list === "threads" && /^\/direct\/inbox\/?$/.test(route);
    if (!matches) return { layout: false };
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
  // Instagram can leave a gap after its last mounted article. Bring the
  // loading indicator itself into view without scrolling past it.
  if (!args?.grid && path(doc) === "/") {
    const last = [...doc.querySelectorAll("main article")].at(-1);
    const indicator = [...doc.querySelectorAll('main [role="progressbar"]')].find(node =>
      last && !last.contains(node) && (last.compareDocumentPosition(node) & 4) &&
      node.querySelector('svg[aria-label="Loading..."], svg[aria-label="Loading…"]'));
    const view = doc.defaultView;
    const rect = indicator?.getBoundingClientRect();
    if (view && rect && rect.height > 0 && rect.bottom > view.innerHeight) {
      const y = Math.ceil(view.scrollY + rect.bottom - view.innerHeight / 2);
      return { steps: [{ op: "scroll", to: { y } }] };
    }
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

const CREATE = 'a[href="#"]:has(svg)';
const CREATE_MENU = '[role="dialog"]:has(svg[aria-label="Post"])';
/** The desktop layout's Create opens a small menu with a "Post" entry, or the "Create new post" dialog. */
const DESKTOP_CREATE = ':is([role="dialog"], [role="menu"]):has(svg[aria-label="Post"], svg[aria-label="New post"])';
const createShown = (doc: Document) =>
  doc.querySelector(CREATE_MENU) !== null || doc.querySelector(DESKTOP_CREATE) !== null
  || [...doc.querySelectorAll('[role="dialog"] h1, [role="dialog"] [role="heading"]')].some(heading => clean(heading.textContent, 40) === "Create new post");
/** The desktop side bar's other `#` links, by their icons' labels. */
const OTHER_LINKS = ["Notifications", "Settings", "Search", "More", "Threads", "Also from Meta"].map(label => `svg[aria-label="${label}"]`).join(", ");

/**
 * Opens the Post and Story menu of the "+" in Home's top bar. Instagram links it to `#` and labels
 * its icon "Home", so the locator is the one `#` link with an icon. A wide window (landscape) gets
 * the desktop layout, whose side bar also links Notifications and Settings (and at times Search)
 * to `#`, each with its labelled icon: Create is the one `#` link left, and when more than one is
 * left nothing is clicked. The link is scrolled into view first, and the desktop Create surface (its
 * menu or the "Create new post" dialog) counts as open as well as the mobile menu. Home shows the
 * website either way, so a Create that can't be driven still leaves the person on the real page.
 */
export function openCreate(doc: Document): CommandResult {
  if (createShown(doc)) return { satisfied: true };
  const links = [...doc.querySelectorAll(CREATE)];
  const left = links.filter(link => !link.querySelector(OTHER_LINKS));
  const nth = left.length === 1 ? links.indexOf(left[0]!) : -1;
  if (nth < 0) throw new Error("This page has no single create button");
  // The desktop side bar can put Create below the fold on a short landscape screen.
  return {
    steps: [{ op: "scroll", target: { css: CREATE, nth }, to: "intoView" }, { op: "click", target: { css: CREATE, nth } }],
    until: createShown,
    deadlineMs: 5000,
  };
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
  const rows = [...doc.querySelectorAll(THREAD)];
  const keys = threadKeys(rows);
  const index = rows.findIndex(row => keys.get(row) === key);
  if (!key || index < 0) throw new Error("This chat isn't in the inbox");
  return { steps: [{ op: "click", target: { css: THREAD, nth: index } }],
    guard: element => element === rows[index] && threadKeys([...doc.querySelectorAll(THREAD)]).get(element!) === key,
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
