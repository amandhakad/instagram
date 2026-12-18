/**
 * The applet's notifications while it runs, in front or kept in the background (decision-0015).
 * While they are on, this reads what Instagram's pages already have (the `badges` value of each
 * context, the `activity` rows of Home's context and the `threads` rows of Messages' context), lets
 * `detect.ts` decide, posts through `hacklet.notifications` and keeps the marks (ids, hashes and
 * times only) in applet storage, collection `notify`, one document per account. Framework-free: `main.tsx`
 * calls `configure` with the settings.
 *
 * Nothing here asks Instagram for anything or opens a page: without a servelet that holds
 * Instagram's session, notifications come only while Hacklet runs the applet and its pages.
 */
import { keyOf, ordered } from "../data/account.ts";
import type { Hacklet } from "hacklet/sdk";
import { createScheduler, feedStore, type FeedStore } from "hacklet/sdk/data";
import type { Router } from "hacklet/sdk/router";
import type { ActivityRow, ThreadRow } from "../model.ts";
import { FEEDS, type Badges, type SessionValue } from "../shared/feeds.ts";
import type { Settings } from "../settings.ts";
import { createDetector, marksOf, type Detector, type Looking, type Prefs } from "./detect.ts";
import { putDocument } from "./put.ts";

const COLLECTION = "notify";
/** Marks are written at most this often. */
const SAVE_MS = 3000;
const CONTEXTS = ["primary", "explore", "direct"] as const;

export const PREFS_OFF: Prefs = { on: false, messages: true, likes: true, comments: true, follows: true, mentions: true };

/** The detector's switches from the stored settings. */
export const prefsOf = (settings: Settings): Prefs => ({
  on: settings.notify,
  messages: settings.notifyMessages,
  likes: settings.notifyLikes,
  comments: settings.notifyComments,
  follows: settings.notifyFollows,
  mentions: settings.notifyMentions,
});

const samePrefs = (a: Prefs, b: Prefs) => (Object.keys(a) as (keyof Prefs)[]).every(key => a[key] === b[key]);

const pathOf = (url: string | null | undefined) => {
  if (!url) return "";
  try { return new URL(url).pathname; } catch { return ""; }
};

/**
 * What the person looks at: the applet's Notifications or Messages screens, or Instagram's own
 * pages of them shown over the applet. Nothing while the applet is not visible.
 */
export function lookingAt(router: Pick<Router, "screen" | "revealed" | "status">, visible: boolean): Looking {
  if (!visible) return { activity: false, messages: false };
  const shown = router.revealed();
  if (shown) {
    const path = pathOf(router.status(shown).url);
    return { activity: path.startsWith("/notifications"), messages: path.startsWith("/direct/") };
  }
  const id = router.screen()?.id;
  return { activity: id === "activity", messages: id === "inbox" || id === "thread" };
}

export interface AlertsInput {
  hacklet: Hacklet;
  router: Router;
  /** The account Instagram shows. */
  session: FeedStore<never, SessionValue>;
}

export function createAlerts({ hacklet, router, session }: AlertsInput) {
  let prefs: Prefs = PREFS_OFF;
  let account: string | undefined;
  let run: { stop(): void; prefs(next: Prefs): void } | null = null;
  const visible = () => typeof document === "undefined" || document.visibilityState === "visible";

  function start(key: string, count: number): { stop(): void; prefs(next: Prefs): void } {
    let stopped = false;
    let detector: Detector | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduler = createScheduler();
    // Stores of their own, opened only while notifications are on; ids apart from the screens'.
    const badges = CONTEXTS.map(context => ({
      context,
      store: feedStore<never, Badges>(hacklet.context(context), FEEDS.badges, { id: "alerts.badges", scheduler }),
      seen: null as Badges | null,
    }));
    const activity = feedStore<ActivityRow, never>(hacklet.context("primary"), FEEDS.activity, { id: "alerts.activity", scheduler });
    const threads = feedStore<ThreadRow, never>(hacklet.context("direct"), FEEDS.threads, { id: "alerts.threads", scheduler });
    let seenActivity: readonly ActivityRow[] | null = null;
    let seenThreads: readonly ThreadRow[] | null = null;

    const current = () => {
      const { status, value } = session.getSnapshot();
      if (status !== "ready" || !value) return null;
      return keyOf(value.user) === key || keyOf(value.user, value.id) === key ? value.user : null;
    };
    const write = (value: object) => ordered(() => putDocument(hacklet.storage, COLLECTION, key, { ...value, v: 1 }, false));
    const save = () => {
      if (saveTimer || !detector) return;
      saveTimer = setTimeout(() => {
        saveTimer = null;
        if (!detector) return;
        const { marks, changed } = detector.marks();
        if (changed) write(marks).catch(() => hacklet.debug("notify.save", { ok: false }));
      }, SAVE_MS);
    };

    const flush = () => {
      if (!detector || stopped) return;
      const user = current();
      if (!user) return;
      for (const alert of detector.take(Date.now())) {
        const title = count > 1 ? "@" + user + " · " + alert.title : alert.title;
        hacklet.notifications.post({ ...alert, title }).catch(error => hacklet.debug("notify.post", { ok: false, code: (error as { code?: string })?.code ?? null }));
      }
      if (timer) { clearTimeout(timer); timer = null; }
      const next = detector.nextAt();
      if (next !== null) timer = setTimeout(flush, Math.max(0, next - Date.now()));
      save();
    };

    const observe = () => {
      if (!detector || stopped) return;
      const me = current();
      if (!me) return;
      detector.account(me);
      const look = lookingAt(router, visible());
      detector.look(look);
      // Only fresh copies: a kept copy at a start is backlog, never news.
      for (const source of badges) {
        const snapshot = source.store.getSnapshot();
        if (snapshot.status !== "ready" || !snapshot.value || snapshot.value === source.seen) continue;
        source.seen = snapshot.value;
        detector.counts(source.context, snapshot.value, look);
      }
      const a = activity.getSnapshot();
      if (a.status === "ready" && a.items !== seenActivity) {
        seenActivity = a.items;
        detector.activity(a.items, look);
      }
      const t = threads.getSnapshot();
      if (t.status === "ready" && t.items !== seenThreads) {
        seenThreads = t.items;
        detector.threads(t.items, look);
      }
      flush();
    };

    const off = [
      ...badges.map(source => source.store.subscribe(observe)),
      activity.subscribe(observe),
      threads.subscribe(observe),
      session.subscribe(observe),
      router.subscribe(observe),
    ];
    const onVisibility = () => observe();
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);

    hacklet.storage.get(COLLECTION, key)
      .then(({ document: stored }) => stored?.value)
      .then(value => {
        if (stopped) return;
        detector = createDetector({ marks: marksOf(value), prefs });
        observe();
      }).catch(() => hacklet.debug("notify.load", { ok: false }));

    return {
      prefs(next) { detector?.prefs(next); observe(); },
      stop() {
        stopped = true;
        for (const unsubscribe of off) unsubscribe();
        if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
        if (timer) clearTimeout(timer);
        if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
        // Unsaved marks are written now, so a restart does not see them again.
        const left = detector?.marks();
        if (left?.changed) void write(left.marks).catch(() => undefined);
        for (const source of badges) source.store.close();
        activity.close();
        threads.close();
      },
    };
  }

  return {
    /** Starts, changes or stops the notifications with the person's settings. */
    configure(next: Prefs, key: string, count: number) {
      if (account === key && samePrefs(next, prefs)) return;
      if (account !== key) {
        run?.stop();
        run = null;
        account = key;
      }
      prefs = next;
      if (!next.on) { run?.stop(); run = null; return; }
      if (run) run.prefs(next);
      else run = start(key, count);
    },
    close() { run?.stop(); run = null; account = undefined; prefs = PREFS_OFF; },
  };
}

export type Alerts = ReturnType<typeof createAlerts>;
