// The notifications (decision-0015): the pure detector, the count readers and the settings. The
// rows and answers are made up in the shapes Instagram's pages use.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { alertId, createDetector, EMPTY_MARKS, GAP_MS, HOUR_MAX, HOUR_MS, IDS_MAX, igUrl, kindOf, marksOf } from "../src/alerts/detect.ts";
import { badgeCount, countsOfAnswer, joinBadges, kindsIn, navBadges, NO_BADGES } from "../src/page/badges.ts";
import { unreadMark } from "../src/adapter/read.ts";
import { DEFAULT_SETTINGS, settingsOf } from "../src/settings.ts";

const dom = parseHTML("<html></html>");
globalThis.Node ??= dom.Node;
globalThis.Element ??= dom.Element;

const ALL = { on: true, messages: true, likes: true, comments: true, follows: true, mentions: true };
const AWAY = { activity: false, messages: false };
const T0 = 1_800_000_000_000;

const row = (id, text, { user = "someone", at = null, url = null } = {}) => ({
  id, period: null, parts: [{ text }], user, avatar: null, thumb: null, url, time: null, at, button: null,
});
/** An inbox row; Instagram marks it unread unless `unread` says otherwise. */
const chat = (title, preview, unread = true) => ({ title, avatar: null, verified: false, preview, time: null, unread });
/** An older chat that stays in the inbox below the new ones. */
const OLD = chat("Z", "older");
const badges = (patch) => ({ ...NO_BADGES, ...patch });

function detector(prefs = ALL, marks = EMPTY_MARKS) {
  const d = createDetector({ marks, prefs });
  d.account("me");
  return d;
}

test("the first copy of each list is the baseline, never notified", () => {
  const d = detector();
  d.activity([row("1", "someone liked your post.", { at: T0 })], AWAY);
  d.threads([chat("A", "hi")], AWAY);
  d.counts("primary", badges({ activity: 3, activityFrom: "dom", dm: 2, dmFrom: "dom" }), AWAY);
  assert.deepEqual(d.take(T0), []);
  assert.equal(d.nextAt(), null);
});

test("a new activity past the mark notifies once, with its kind, text and link", () => {
  const d = detector();
  d.activity([row("1", "someone liked your post.", { at: T0 })], AWAY);
  const next = [row("2", "someone commented: nice", { at: T0 + 5000, url: "https://www.instagram.com/p/abcde/" }), row("1", "someone liked your post.", { at: T0 })];
  d.activity(next, AWAY);
  d.activity(next, AWAY);
  const out = d.take(T0 + 6000);
  assert.equal(out.length, 1);
  assert.equal(out[0].title, "New comment");
  assert.equal(out[0].body, "someone commented: nice");
  assert.equal(out[0].url, "https://www.instagram.com/p/abcde/");
  assert.match(out[0].id, /^ig-a-[A-Za-z0-9._-]+$/);
  assert.deepEqual(d.take(T0 + 120_000), []);
});

test("rows without a time are new only above the first row seen", () => {
  const d = detector();
  d.activity([row("b", "x started following you."), row("a", "y liked your post.")], AWAY);
  // More rows load further down: old, not news.
  d.activity([row("b", "x started following you."), row("a", "y liked your post."), row("z", "z liked your post.")], AWAY);
  assert.deepEqual(d.take(T0), []);
  d.activity([row("c", "w started following you."), row("b", "x started following you.")], AWAY);
  const out = d.take(T0);
  assert.equal(out.length, 1);
  assert.equal(out[0].title, "New follower");
});

test("the account's own actions and the kinds turned off never notify", () => {
  const d = detector({ ...ALL, likes: false });
  d.activity([row("1", "base", { at: T0 })], AWAY);
  d.activity([row("3", "me commented on a post", { user: "Me", at: T0 + 2 }), row("2", "someone liked your post.", { at: T0 + 1 }), row("1", "base", { at: T0 })], AWAY);
  assert.deepEqual(d.take(T0), []);
  d.threads([chat("A", "hi")], AWAY);
  d.threads([chat("A", "You: hello"), chat("B", "old")], AWAY);
  assert.deepEqual(d.take(T0), []);
});

test("nothing is notified for the screen in view, and what waited for it is dropped", () => {
  const d = detector();
  d.threads([chat("A", "one"), OLD], AWAY);
  d.threads([chat("A", "two"), OLD], { activity: false, messages: true });
  assert.deepEqual(d.take(T0), []);
  d.threads([chat("A", "three"), OLD], AWAY);
  d.look({ activity: false, messages: true });
  assert.deepEqual(d.take(T0), []);
  d.threads([chat("A", "four"), OLD], AWAY);
  const out = d.take(T0);
  assert.equal(out.length, 1);
  assert.equal(out[0].title, "New message");
  assert.equal(out[0].body, "A: four");
  assert.equal(out[0].url, "https://www.instagram.com/direct/inbox/");
});

test("count rises notify; sources are compared on their own and not added up", () => {
  const d = detector();
  d.counts("primary", badges({ dm: 1, dmFrom: "dom" }), AWAY);
  d.counts("direct", badges({ dm: 1, dmFrom: "api" }), AWAY);
  d.counts("primary", badges({ dm: 3, dmFrom: "dom" }), AWAY);
  d.counts("direct", badges({ dm: 3, dmFrom: "api" }), AWAY);
  const out = d.take(T0);
  assert.deepEqual(out.map(a => [a.id, a.title]), [["ig-messages", "2 new messages"]]);
  // A fall (read elsewhere) is no news; the next rise counts from it.
  d.counts("primary", badges({ dm: 0, dmFrom: "dom" }), AWAY);
  d.counts("primary", badges({ dm: 1, dmFrom: "dom" }), AWAY);
  assert.deepEqual(d.take(T0 + GAP_MS).map(a => a.title), ["1 new message"]);
});

test("activity counts by kind count only the kinds turned on", () => {
  const d = detector({ ...ALL, likes: false });
  const kinds = (likes, follows) => badges({ activity: likes + follows, activityFrom: "api", kinds: { likes, comments: 0, follows, mentions: 0 } });
  d.counts("primary", kinds(0, 0), AWAY);
  d.counts("primary", kinds(5, 0), AWAY);
  assert.deepEqual(d.take(T0), []);
  d.counts("primary", kinds(5, 2), AWAY);
  assert.deepEqual(d.take(T0).map(a => [a.id, a.title]), [["ig-activity", "2 new notifications"]]);
});

test("bursts collapse into one summary, at most one a minute and twelve an hour", () => {
  const d = detector();
  d.threads([chat("A", "0"), OLD], AWAY);
  d.threads([chat("A", "1"), OLD], AWAY);
  assert.equal(d.take(T0).length, 1);
  d.threads([chat("B", "x"), chat("A", "1"), OLD], AWAY);
  d.threads([chat("C", "y"), chat("B", "x"), chat("A", "1"), OLD], AWAY);
  assert.deepEqual(d.take(T0 + 1000), []);
  assert.equal(d.nextAt(), T0 + GAP_MS);
  assert.deepEqual(d.take(T0 + GAP_MS).map(a => a.title), ["2 new messages"]);
  let now = T0 + GAP_MS;
  for (let i = 2; i < HOUR_MAX; i++) {
    now += GAP_MS;
    d.threads([chat("A", `m${i}`), OLD], AWAY);
    assert.equal(d.take(now).length, 1);
  }
  now += GAP_MS;
  d.threads([chat("A", "over"), OLD], AWAY);
  assert.deepEqual(d.take(now), []);
  assert.equal(d.nextAt(), T0 + HOUR_MS);
  assert.equal(d.take(T0 + HOUR_MS).length, 1);
});

test("marks hold ids and times only, restore across runs and reset for another account", () => {
  const d = detector();
  d.activity([row("1", "someone liked your post.", { at: T0 })], AWAY);
  d.threads([chat("Someone", "a private line")], AWAY);
  const { marks, changed } = d.marks();
  assert.equal(changed, true);
  assert.equal(d.marks().changed, false);
  assert.equal(marks.account, "me");
  assert.equal(marks.notice, T0);
  assert.doesNotMatch(JSON.stringify(marks), /Someone|private|liked/);
  // A restart: the same rows are not news, and the first copy is the baseline anyway.
  const again = createDetector({ marks: marksOf(JSON.parse(JSON.stringify(marks))), prefs: ALL });
  again.account("me");
  again.activity([row("2", "someone liked your post.", { at: T0 + 1 }), row("1", "x", { at: T0 })], AWAY);
  assert.deepEqual(again.take(T0), []);
  again.account("other");
  assert.deepEqual(again.marks().marks, { account: "other", notice: 0, ids: [] });
});

test("marksOf takes only well-formed fields and keeps at most IDS_MAX ids", () => {
  assert.deepEqual(marksOf(null), { account: null, notice: 0, ids: [] });
  assert.deepEqual(marksOf({ account: 3, notice: -1, ids: "x" }), { account: null, notice: 0, ids: [] });
  const ids = Array.from({ length: IDS_MAX + 10 }, (_, i) => `a:${i}`);
  assert.equal(marksOf({ account: "me", notice: 5, ids }).ids.length, IDS_MAX);
});

test("ids, links and kinds", () => {
  assert.equal(alertId("ig-a", "1/2 3"), "ig-a-1_2_3");
  assert.ok(alertId("ig-a", "x".repeat(100)).length <= 64);
  assert.equal(igUrl("/p/abc/"), "https://www.instagram.com/p/abc/");
  assert.equal(igUrl("https://example.com/"), null);
  assert.equal(kindOf("someone liked your comment"), "likes");
  assert.equal(kindOf("someone commented: hi"), "comments");
  assert.equal(kindOf("someone started following you."), "follows");
  assert.equal(kindOf("someone mentioned you in a comment"), "mentions");
  assert.equal(kindOf("Suggested for you"), null);
});

test("badge readers: labels, leaf digits and missing links", () => {
  const { document } = parseHTML(`<html><body>
    <a href="/notifications/"><svg aria-label="Notifications"></svg><span>3</span></a>
    <a href="/direct/inbox/" aria-label="Direct messaging - 12 new notifications link"></a>
  </body></html>`);
  assert.deepEqual(navBadges(document), { activity: 3, dm: 12 });
  const empty = parseHTML(`<html><body><a href="/notifications/"><span>Notifications</span></a></body></html>`).document;
  assert.deepEqual(navBadges(empty), { activity: 0, dm: null });
  assert.equal(badgeCount([]), null);
});

test("count answers: Direct, the badge payload and the activity inbox", () => {
  assert.deepEqual(countsOfAnswer("/direct_v2/get_badge_count/", { badge_count: 4, status: "ok" }, null), { dm: 4, dmFrom: "api" });
  const payload = { badge_payload: { "42": { likes: 2, comment_likes: 1, comments: 1, relationships: 1, usertags: 0 } } };
  assert.deepEqual(countsOfAnswer("/notifications/badge/", payload, "42"), { activity: 5, kinds: { likes: 3, comments: 1, follows: 1, mentions: 0 }, activityFrom: "api" });
  assert.deepEqual(countsOfAnswer("/news/inbox/", { counts: { activities: 7 } }, null), { activity: 7, kinds: null, activityFrom: "api" });
  assert.equal(countsOfAnswer("/feed/timeline/", {}, null), null);
  assert.equal(kindsIn({ other: 1 }), null);
});

test("joinBadges keeps an answer's count over the badge's and returns the same value when unchanged", () => {
  const api = joinBadges(NO_BADGES, { dm: 2, dmFrom: "api" }, "api");
  assert.equal(api.dm, 2);
  assert.equal(joinBadges(api, { dm: 9 }, "dom"), api);
  assert.equal(joinBadges(api, { dm: 2 }, "api"), api);
  const dom = joinBadges(NO_BADGES, { activity: 1, dm: null }, "dom");
  assert.deepEqual(dom, { ...NO_BADGES, activity: 1, activityFrom: "dom" });
});

test("settingsOf keeps the defaults for missing or damaged fields", () => {
  assert.deepEqual(settingsOf(undefined), DEFAULT_SETTINGS);
  assert.equal(DEFAULT_SETTINGS.notify, false);
  assert.deepEqual(settingsOf({ notify: true, notifyLikes: "no", extra: 1 }), { ...DEFAULT_SETTINGS, notify: true });
});

test("a chat whose preview changed without an unread mark is no message on its own", () => {
  const d = detector();
  d.threads([chat("A", "hi", null), OLD], AWAY);
  // A reaction, a "Seen" line or a message read on another device changes the preview.
  d.threads([chat("A", "Liked a message", null), OLD], AWAY);
  d.threads([chat("A", "Seen", false), OLD], AWAY);
  assert.deepEqual(d.take(T0), []);
  assert.equal(d.nextAt(), null);
});

test("a rise of the Direct count is named by the chat that changed with it", () => {
  const d = detector();
  d.counts("direct", badges({ dm: 0, dmFrom: "dom" }), AWAY);
  d.threads([chat("A", "hi", null), OLD], AWAY);
  d.threads([chat("A", "new line", null), OLD], AWAY);
  d.counts("direct", badges({ dm: 1, dmFrom: "dom" }), AWAY);
  const out = d.take(T0);
  assert.deepEqual(out.map(a => [a.title, a.body]), [["New message", "A: new line"]]);
  // Two at once: a summary, no chat named.
  d.threads([chat("B", "x", null), chat("A", "new line", null), OLD], AWAY);
  d.counts("direct", badges({ dm: 3, dmFrom: "dom" }), AWAY);
  assert.deepEqual(d.take(T0 + GAP_MS).map(a => a.title), ["2 new messages"]);
});

test("the inbox row's unread mark is read from its label or its screen-reader text", () => {
  const { document } = parseHTML(`<html><body>
    <div role="button" id="a"><span title="A">A</span><span dir="auto">hi</span><abbr>1m</abbr><div aria-label="Unread"></div></div>
    <div role="button" id="b"><span title="B">B</span><span dir="auto">yo</span><abbr>2m</abbr><span>Unread</span></div>
    <div role="button" id="c"><span title="C">C</span><span dir="auto">ok</span><abbr>3m</abbr><div aria-label="Mark as unread"></div></div>
  </body></html>`);
  assert.equal(unreadMark(document.getElementById("a")), true);
  assert.equal(unreadMark(document.getElementById("b")), true);
  assert.equal(unreadMark(document.getElementById("c")), null);
});
