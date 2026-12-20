import { challenged, CHECK_DIALOGS, CHECK_HEADINGS } from "./shared/checkpoint.ts";
import { accountDialog } from "./account/page.ts";
import { definePageModule, feed, value, type Command, type CommandSteps } from "hacklet/sdk/page";
import {
  accountEvidence, activityReady, commentsReady, exploreReady, feedReady, followsReady, homePosition, inboxReady, keywordReady, loadMore, message,
  attachPost, choosePost, photoEditor, openCreate, openStory, openThread, postReady, profileReady, query, search, searchReady, sendMessage, threadReady, title,
} from "./adapter/pages.ts";
import { act, actResult, comment, locate, postStates, reveal } from "./page/act.ts";
import { quietMotion } from "./page/quiet.ts";
import { startPage } from "./page/start.ts";
import { storyHeart, storyLike, storyPause, storyReply, storyReplyResult, storyView } from "./stories/page.ts";
import { FEEDS, MESSAGES_MAX, MUTATIONS_MAX, POSTS_MAX, STORY_MEDIA_MAX } from "./shared/feeds.ts";
import { ORIGIN } from "./model.ts";
import { MUSIC_FEEDS, MUSIC_WRITES_MAX } from "./shared/music.ts";
import { isMusicPage, musicCommand, startMusic } from "./page/music/index.ts";
import { commentState, goReels, likeComment, likeCommentResult, moreReels, reelLimit, restartableReels, startReels } from "./page/reels.ts";
import { REELS_FEEDS, REELS_MAX } from "./shared/reels.ts";

/**
 * A reader with evidence on instagram.com only: the music contexts (decision-0017) run this module
 * too, and their pages match Instagram's routes by path, so there they tell the router nothing.
 */
const onInstagram = <T>(read: (doc: Document) => T) => (doc: Document): T | null =>
  doc.location?.origin === ORIGIN ? read(doc) : null;

/**
 * The sign-in hosts the origins name so a music service's sign-in can run in its context
 * (decision-0017). The module reads and does nothing there: `start` returns at once, and every
 * command refuses before it looks at the page.
 */
const SIGN_IN = new Set(["https://accounts.spotify.com", "https://accounts.google.com", "https://accounts.youtube.com", "https://consent.youtube.com"]);
const signIn = (doc: Document | undefined) => SIGN_IN.has(doc?.location?.origin ?? "");
const scoped = new Set(["act", "comment", "sendMessage", "comments.like", "storyLike", "storyReply"]);
function sameAccount(doc: Document, args: unknown) {
  const owner = (args as { account?: unknown } | null)?.account;
  const live = accountEvidence(doc);
  return doc.location.origin === ORIGIN && typeof live === "string" && live.toLowerCase() === owner;
}
const notOnSignIn = (commands: Record<string, Command>): Record<string, Command> =>
  Object.fromEntries(Object.entries(commands).map(([name, command]) => [name, (context, args) => {
    if (signIn(context.document)) throw new Error("Nothing runs on a sign-in page");
    const plan = command(context, args);
    if (!plan || typeof plan !== "object" || !("steps" in plan)) return plan;
    const previous = (plan as CommandSteps).guard;
    return { ...plan, guard: (element: Element | null, completed: number) =>
      !challenged(context.document) && (!scoped.has(name) || sameAccount(context.document, args)) && (!previous || previous(element, completed)) };

  }]));

/**
 * The page module. `start` (`src/page/start.ts`) publishes the feeds from Instagram's own API and
 * GraphQL answers, tapped as its page receives them, and from the page's DOM where no answer was
 * tapped; Direct and the session are always read from the page. The value readers left tell the
 * router when a page is ready and whether an account is signed in.
 *
 * Every write clicks or types into instagram.com's own controls, which carry the account's
 * session: `act` and `comment` prove their target first and fail closed (`src/page/act.ts`).
 */
export default definePageModule({
  readers: {
    [FEEDS.home]: feed({ keyed: true, max: POSTS_MAX }),
    [FEEDS.stories]: feed({}),
    [FEEDS.storyMedia]: feed({ max: STORY_MEDIA_MAX }),
    [FEEDS.post]: feed({ shape: "value", keyed: true }),
    "people.search": feed({ shape: "value", keyed: true }),
    "people.results": feed({ keyed: true }),
    caption: feed({ shape: "value", keyed: true }),
    [FEEDS.comments]: feed({ keyed: true }),
    [FEEDS.commentCount]: feed({ shape: "value", keyed: true }),
    [FEEDS.preview]: feed({ shape: "value", keyed: true, persist: true }),
    "profile.links": feed({ shape: "value", keyed: true }),
    [FEEDS.profile]: feed({ shape: "value", keyed: true }),
    [FEEDS.grid]: feed({ keyed: true }),
    [FEEDS.people]: feed({ keyed: true }),
    [FEEDS.search]: feed({ shape: "value", keyed: true }),
    "search.recent": feed({ shape: "value", keyed: true }),
    [FEEDS.activity]: feed(),
    requests: feed(),
    "ready.requests": value(onInstagram(inboxReady), { root: "body" }),
    [FEEDS.threads]: feed(),
    [FEEDS.messages]: feed({ keyed: true, max: MESSAGES_MAX }),
    [FEEDS.thread]: feed({ shape: "value", keyed: true }),
    checkpoint: feed({ shape: "value" }),
    [FEEDS.session]: feed({ shape: "value" }),
    [FEEDS.mutations]: feed({ max: MUTATIONS_MAX }),
    [FEEDS.badges]: feed({ shape: "value" }),
    // The native Reels (decision-0021, `src/page/reels.ts`).
    [REELS_FEEDS.reels]: feed({ keyed: true, max: REELS_MAX }),
    [REELS_FEEDS.audio]: feed({ shape: "value", keyed: true }),
    "ready.feed": value(onInstagram(feedReady), { root: 'main' }),
    "ready.post": value(onInstagram(postReady), { root: 'main' }),
    "ready.comments": value(onInstagram(commentsReady), { root: 'main' }),
    "ready.profile": value(onInstagram(profileReady), { root: 'main' }),
    "ready.follows": value(onInstagram(followsReady), { root: "body" }),
    "ready.explore": value(onInstagram(exploreReady), { root: 'main' }),
    "ready.search": value(onInstagram(searchReady), { root: 'input[placeholder="Search"]' }),
    "ready.keyword": value(onInstagram(keywordReady), { root: 'main' }),
    "ready.activity": value(onInstagram(activityReady), { root: 'main, [role="main"]' }),
    "ready.inbox": value(onInstagram(inboxReady), { root: "body" }),
    "ready.thread": value(onInstagram(threadReady), { root: 'div[role="textbox"][contenteditable="true"]', dependsOn: ["h2"] }),
    account: value(onInstagram(doc => challenged(doc) ? null : accountEvidence(doc)), {
      root: 'nav, [role="navigation"], a[href="/explore/"], form, a[href^="/accounts/login"]',
      dependsOn: ['img[alt$="profile picture"]', CHECK_DIALOGS, CHECK_HEADINGS],
    }),
    query,
    title,
    // The music services' pages (decision-0017, `src/page/music/`).
    [MUSIC_FEEDS.account]: feed({ shape: "value" }),
    [MUSIC_FEEDS.tracks]: feed({ shape: "value" }),
    [MUSIC_FEEDS.track]: feed({ shape: "value" }),
    [MUSIC_FEEDS.playlists]: feed({ shape: "value" }),
    [MUSIC_FEEDS.writes]: feed({ max: MUSIC_WRITES_MAX }),
  },
  allowCommand(doc, name, args) {
    if (doc.location.origin === ORIGIN && challenged(doc)) return false;
    return !scoped.has(name) || sameAccount(doc, args) || (args as { dryRun?: unknown } | null)?.dryRun === true;
  },
  commands: notOnSignIn({
    act: ({ document }, args) => act(document, args),
    comment: ({ document }, args) => comment(document, args),
    "post.state": ({ document }, args) => {
      if (!sameAccount(document, args) || document.querySelector('[role="dialog"]') ||
          (args.action !== "like" && args.action !== "save")) return null;
      const { report } = locate(document, { code: args.code, action: args.action, on: true,
        reel: document.location.pathname.startsWith("/reels/") ? args.code : undefined });
      return report.controls === 1 && report.state !== "unknown" ? { on: report.state === "on" } : null;
    },
    "follow.state": ({ document }, args) => {
      if (!sameAccount(document, args) || !profileReady(document) ||
          document.location.pathname.toLowerCase().replace(/\/$/, "") !== "/" + args?.user || document.querySelector('[role="dialog"]')) return null;
      const { report, control } = locate(document, { action: "follow", user: args.user, on: false });
      if (report.controls !== 1 || report.state === "unknown") return null;
      return { on: report.state === "on", requested: control?.textContent?.trim() === "Requested" };
    },
    actResult: ({ document }, args) => actResult(document, args?.write),
    reveal: ({ document }, args) => reveal(document, args),
    /** Dry-runs `act` and reports, for the self-checks; clicks nothing. */
    "media.target": ({ document }, args) => {
      const { status, controls, proven } = locate(document, { action: "like", code: args.code, on: args.on }).report;
      return { status, controls, proven };
    },
    locate: ({ document }, args) => locate(document, { ...args, dryRun: true }).report,
    "page.motion": ({ document }, args) => {
      if (document.location.origin !== ORIGIN) return [];
      quietMotion(document, args?.covered === true);
      return args?.covered && sameAccount(document, args) ? postStates(document) : [];
    },
    "home.position": ({ document }) => homePosition(document),
    loadMore: ({ document }, args) => loadMore(document, args),
    openStory: ({ document }, args) => openStory(document, args),
    // The native story viewer's website side (decision-0020, `src/stories/page.ts`).
    storyView: ({ document }) => storyView(document),
    storyPause: ({ document }, args) => storyPause(document, args),
    "story.heart": ({ document }, args) => ({ ...storyHeart(document, args), accountMatch: sameAccount(document, args) }),
    storyLike: ({ document }, args) => storyLike(document, args),
    storyReply: ({ document }, args) => storyReply(document, args),
    storyReplyResult: ({ document }) => storyReplyResult(document),
    "accounts.open": ({ document }, args) => accountDialog(document, "open", args),
    "accounts.read": ({ document }, args) => accountDialog(document, "read", args),
    "accounts.add": ({ document }, args) => accountDialog(document, "add", args),
    "accounts.switch": ({ document }, args) => accountDialog(document, "switch", args),
    "create.editor": ({ document }) => photoEditor(document),
    "create.post": ({ document }, args) => choosePost(document, args),
    "create.attach": ({ document }, args) => attachPost(document, args),
    openCreate: ({ document }) => openCreate(document),
    message: ({ document }) => message(document),
    search: ({ document }, args) => search(document, args),
    openThread: ({ document }, args) => openThread(document, args),
    sendMessage: ({ document }, args) => sendMessage(document, args),
    "reels.restartable": ({ document }) => restartableReels(document),
    "reels.limit": ({ document }) => reelLimit(document),
    "reels.more": ({ document }, args) => moreReels(document, args?.key, args?.back === true),
    "reels.go": ({ document }, args) => goReels(document, args),
    "comments.state": ({ document }, args) => sameAccount(document, args) ? commentState(document, args) : null,
    "comments.like": ({ document }, args) => likeComment(document, args),
    "comments.likeResult": ({ document }, args) => sameAccount(document, args) ? likeCommentResult(document, args) : null,
    "music.openAdd": musicCommand("openAdd"),
    "music.add": musicCommand("add"),
    "music.like": musicCommand("like"),
    "music.result": musicCommand("result"),
    "music.close": musicCommand("close"),
  }),
  // Instagram's own `start` on instagram.com, the music module on a service's page, nothing on a sign-in page.
  start: page => {
    if (SIGN_IN.has(page.location.origin)) return;
    if (page.location.origin === ORIGIN) {
      startPage(page, startReels(page));
    }
    else if (isMusicPage(page.location.href)) startMusic(page);
  },
});
