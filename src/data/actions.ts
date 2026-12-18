import { checkpoint } from "./checkpoint.ts";
import type { Hacklet } from "hacklet/sdk";
import type { Store } from "hacklet/sdk/data";
import type { Router } from "hacklet/sdk/router";
import type { SessionValue } from "../shared/feeds.ts";
import { ORIGIN, postRef, type PostView } from "../model.ts";
import { owner, epoch } from "./account.ts";
import { metric, startWrite, type WriteClock } from "./metrics.ts";
import { pageQueue } from "./page-queue.ts";

export type WriteAction = "like" | "save" | "follow";
type Toggle = WriteAction | "comment.like" | "story.like";
type Kind = Toggle | "comment" | "send" | "story.reply";
export const BLOCKED = "Check the previous change first.";
export type Outcome = "blocked" | "superseded" | "ok" | "satisfied" | "failed" | "unknown" | "dry-run";
export interface Shown {
  on: boolean;
  phase: "pending" | "done" | "unknown";
  requested?: boolean;
}
export interface WriteInput {
  action: Toggle;
  target: string;
  id?: string | null;
  on: boolean;
  context: string;
  reel?: string;
  post?: string;
  storyUrl?: string;
  media?: string;
  prepare?: (clock: WriteClock, remaining: number) => Promise<"here" | "individual" | "busy" | false>;
}
type Decision = Omit<WriteInput, "action"> & { action: Kind; parent?: string; text?: string };
export type Job = {
  input: Decision; key: string; account: string; epoch: number; started: number; clock: WriteClock;
  individual?: boolean; next?: Decision;
  locked?: boolean; code: string; dry: boolean; submission?: string; journal?: string; message?: string; requested?: boolean;
};
export interface Review {
  key: string;
  label: string;
  context: string;
  url: string;
  read?: () => Promise<void>;
  checked: () => Promise<void>;
}
interface Notice {
  commentPost?: string;
  text: string;
  context: string;
  action?: "Retry" | "Check" | "Reload" | "View website";
  retry?: () => void;
}
export type Actions = ReturnType<typeof createActions>;

function signal<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => value,
    set(next: T) {
      if (Object.is(value, next)) return;
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

export function flag(key: string) {
  try { return localStorage.getItem("instagram." + key) === "1"; } catch { return false; }
}
export function sameStory(actual: string, expected: string) {
  try {
    const here = new URL(actual);
    const wanted = new URL(expected);
    return here.origin === ORIGIN && wanted.origin === ORIGIN &&
      here.pathname.toLowerCase().replace(/\/$/, "") === wanted.pathname.toLowerCase().replace(/\/$/, "");
  } catch { return false; }
}

export const current = (job: Job) => job.epoch === epoch && job.account === owner;
const keyOf = (action: Kind, target: string) => action + ":" + (action === "follow" ? target.toLowerCase() : target);
const verbs = {
  like: ["like", "unlike"], save: ["save", "unsave"], follow: ["follow", "unfollow"],
  "comment.like": ["like comment", "unlike comment"], "story.like": ["like story", "unlike story"],
  comment: ["post comment"], send: ["send message"], "story.reply": ["reply to story"],
};
const verb = ({ action, on }: Decision) => verbs[action][on ? 0 : 1];

function website({ action, target, post, reel, storyUrl }: Decision) {
  if (storyUrl) return storyUrl;
  const id = encodeURIComponent(post ?? target);
  if (action === "follow") return ORIGIN + "/" + id + "/";
  if (action === "send") return ORIGIN + "/direct/t/" + id + "/";
  if (action === "comment" || action === "comment.like") return ORIGIN + "/p/" + id + "/comments/";
  return ORIGIN + (reel ? "/reel/" : "/p/") + id + "/";
}

export function createActions(hacklet: Hacklet, router: Router, session: Store<{ status: string; value: SessionValue | null }>) {
  const pages = pageQueue();
  const stopChecks = checkpoint.subscribe(() => { if (checkpoint.getSnapshot()) pages.clear(); });
  const overlay = new Map<string, Shown & { context: string }>();
  // A pending or uncertain field stays until its own decision settles.
  function makeRoom(key: string) {
    if (overlay.has(key) || overlay.size < 500) return true;
    for (const [id, entry] of overlay) {
      if (entry.phase === "done") return overlay.delete(id);
    }
    return false;
  }
  const version = signal(0);
  const unfollow = signal<WriteInput | null>(null);
  const reviews = signal<Review[]>([]);
  const reviewing = signal(false);
  const switching = signal(false);
  const savedReviews = new Map<string, Review[]>();
  reviews.subscribe(() => {
    if (owner) {
      savedReviews.set(owner, reviews.getSnapshot());
    }
  });
  const menu = signal<{ kind: "share" | "more"; post: PostView; context: string; actionable: boolean } | null>(null);
  const notice = signal<Notice | null>(null);
  const running = signal<ReadonlySet<string>>(new Set());
  const jobs = new Map<string, Job>();
  const bump = () => version.set(version.getSnapshot() + 1);
  const updateRunning = () => running.set(new Set([...jobs.values()].map(job => job.input.context)));
  const ready = (job: Job) => {
    const s = session.getSnapshot();
    const page = hacklet.context(job.input.context).state;
    const route = router.status(job.input.context);
    return !checkpoint.getSnapshot() && current(job) && s.status === "ready" && !!s.value && s.value.user.toLowerCase() === job.account &&
      page.bound && !page.loading && (!job.individual || !job.input.media || postRef(page.url)?.code === job.input.target) &&
      (job.input.storyUrl ? sameStory(page.url, job.input.storyUrl) : route.status === "ready" && !route.stale);
  };

  /** A missing session during a reload does not change the owner of a queued tap. */
  function waitReady(job: Job, end: number) {
    if (ready(job)) return Promise.resolve(true);
    return new Promise<boolean>(resolve => {
      const finish = () => {
        clearTimeout(timer);
        off.forEach(stop => stop());
        resolve(ready(job));
      };
      const check = () => { if (!current(job) || ready(job)) finish(); };
      const timer = setTimeout(finish, Math.max(0, end - performance.now()));
      const off = [session.subscribe(check), router.subscribe(check), hacklet.context(job.input.context).subscribe(check)];
      check();
    });
  }

  function review(job: Job, consume?: () => Promise<void>) {
    const { key, input } = job;
    let state: { on: boolean; requested?: boolean } | null = null;
    let reading: Promise<void> | undefined;
    const active = () => job.account === owner && reviews.getSnapshot().includes(item);
    const observe = async () => {
      if (!active()) return;
      state = null;
      const turn = epoch;
      const page = hacklet.context(input.context);
      const { generation, url } = page.state;
      const follow = input.action === "follow";
      const comment = input.action === "comment.like";
      const result = await page.invoke<{ on: boolean; requested?: boolean }>(follow ? "follow.state" : comment ? "comments.state" : "post.state",
        { user: input.target.toLowerCase(), code: comment ? input.post : input.target, id: input.target, action: input.action, account: job.account }, { deadlineMs: 1500 });
      if (!active() || turn !== epoch || page.state.generation !== generation || page.state.url !== url) return;
      state = result.value ?? null;
      metric("review", { event: input.action, observed: !!state });
    };
    const item: Review = {
      key, context: input.context, label: verb(input), url: website(input),
      read: input.action === "follow" || input.action === "like" || input.action === "save" || input.action === "comment.like"
        ? () => reading = observe() : undefined,
      async checked() {
        if (reading) await reading.catch(() => {});
        else if (item.read) await item.read().catch(() => {});
        if (!active()) return;
        if (input.action === "comment.like" && !state) throw new Error("Comment heart unavailable");
        // Clear this exact review even if the journal reply was lost. An
        // unread receipt still blocks a new dispatch through reserveReceipt.
        reviews.set(reviews.getSnapshot().filter(entry => entry !== item));
        if (overlay.get(key)?.phase === "unknown") overlay.delete(key);
        if (state && makeRoom(key)) overlay.set(key, { ...state, context: input.context, phase: "done" });
        bump();
        try {
          if (consume && current(job)) await consume();
          else if (job.journal) {
            const entries = await hacklet.actions.lookup(job.account, job.journal);
            const receipt = entries.find(entry => entry.submission === job.submission);
            if (receipt && receipt.state !== "dispatching" && job.account === owner) await receipt.consume();
          }
        } catch { metric("receipt", { event: "check-failed" }); }
        if (job.account === owner) hacklet.context(input.context).resync();
      },
    };
    reviews.set([...reviews.getSnapshot().filter(entry => entry.key !== key), item]);
  }

  function feedback(job: Job, outcome: Outcome) {
    const { code } = job;
    const input = job.next ?? job.input;
    const { context } = input;
    const commentPost = input.action === "comment.like" ? input.post : undefined;
    if (outcome === "unknown" || outcome === "blocked") notice.set({ context, commentPost, text: outcome === "blocked" ? BLOCKED : "Instagram didn't confirm.", action: "Check" });
    else if (outcome === "dry-run") notice.set({ context, text: "Dry run. Nothing was sent." });
    else if (outcome === "failed") {
      if (code === "ACCOUNT" || code === "NOT_READY") notice.set({ context, commentPost, text: "Couldn't confirm your account.", action: "Reload" });
      else if (code === "busy") notice.set({ context, commentPost, text: "Instagram is asking something.", action: "View website" });
      else if (input.text) notice.set({ context, text: "Couldn't " + verb(input) + "." });
      else notice.set({ context, commentPost, text: input.action === "story.like" && (code === "TARGET" || code === "no-control")
        ? "Instagram didn't open this story. Try again." : "Couldn't " + verb(input) + ".", action: "Retry", retry: () => {
        if (current(job) && job.dry === flag("dryRun")) void submit({ ...input });
      } });
    }
  }

  async function submit(input: Decision): Promise<{ outcome: Outcome; message?: string }> {
    if (checkpoint.getSnapshot()) return { outcome: "failed" };
    if (switching.getSnapshot()) {
      const message = "Wait for the account change.";
      notice.set({ context: input.context, text: message });
      return { outcome: "failed", message };
    }
    const { context, target, action } = input;
    const key = keyOf(action, target);
    if (reviews.getSnapshot().some(entry => entry.key === key)) {
      notice.set({ context, commentPost: action === "comment.like" ? input.post : undefined, text: BLOCKED, action: "Check" });
      return { outcome: "blocked" };
    }
    const clock = startWrite(action, context);
    const waiting = jobs.get(key);
    if (input.reel && (action === "like" || action === "save")) {
      const same = waiting?.input.reel === input.reel && waiting.input.context === context;
      metric("reels.queue", { action, depth: jobs.size, same, locked: !!waiting?.locked });
      if (waiting && same) {
        if (waiting.locked) {
          // The in-flight grant is immutable. Keep only the latest explicit intent.
          waiting.next = waiting.input.on === input.on ? undefined : input;
        } else {
          // Preparation captures the desired state as well as the reel, so replace both.
          Object.assign(waiting.input, input);
        }
        clock?.finish("superseded");
        overlay.set(key, { context, on: input.on, phase: "pending" });
        bump();
        return { outcome: "superseded" };
      }
    }
    if (waiting && !waiting.locked && !input.text && waiting.input.context === context && !input.prepare && !waiting.input.prepare) {
      waiting.clock?.finish("superseded");
      waiting.clock = clock;
      waiting.started = performance.now();
      waiting.input.on = input.on;
      overlay.set(key, { context, on: input.on, phase: "pending" });
      bump();
      return { outcome: "superseded" };
    }
    if (!owner || jobs.size >= 64 || waiting || (!input.text && !makeRoom(key))) {
      if (clock) clock.code = !owner ? "NO_OWNER" : jobs.has(key) ? "PENDING" : "FULL";
      clock?.finish("failed");
      notice.set(!owner ? { context, text: "Couldn't confirm your account.", action: "Reload" } : { context, text: "Wait for the previous change." });
      return { outcome: "failed" };
    }
    const job: Job = { input, key, account: owner, epoch, clock, started: performance.now(), code: "", dry: flag("dryRun") };
    jobs.set(key, job);
    updateRunning();
    const previous = overlay.get(key);
    if (!input.text) { overlay.set(key, { context, on: input.on, phase: "pending" }); bump(); }
    const outcome = await pages.schedule(context, true, async () => {
      try {
        const { execute } = await import("./dispatch.ts");
        return await execute(hacklet, router, job, ready, waitReady, review);
      }
      catch {
        if (!job.submission) return "failed";
        if (current(job)) review(job);
        return "unknown";
      }
    }, "failed" as Outcome);
    if (job.clock && job.code) job.clock.code = job.code;
    job.clock?.finish(current(job) ? outcome : "retired");
    if (!current(job)) return { outcome: "unknown" };
    jobs.delete(key);
    updateRunning();
    if (!input.text) {
      overlay.delete(key);
      if (outcome === "failed" || outcome === "dry-run") {
        if (previous) overlay.set(key, previous);
      } else overlay.set(key, { context, on: input.on, phase: outcome === "unknown" ? "unknown" : "done", requested: job.requested });
      bump();
    }
    if (job.next && (outcome === "ok" || outcome === "satisfied") && job.dry === flag("dryRun")) {
      return submit(job.next);
    }
    feedback(job, outcome);
    return { outcome, message: job.message };
  }

  return {
    stopChecks, version, running, reviews, reviewing, notice, unfollow, menu, switching,
    changeOwner() {
      const kept = owner ? savedReviews.get(owner) : undefined;
      if (!owner) savedReviews.clear();
      this.clear();
      reviews.set(kept ?? []);
      switching.set(false);
    },
    reconcile(context: string, states: ReturnType<typeof import("../page/act.ts").postStates>) {
      if (router.state.active !== context || router.revealed() || switching.getSnapshot()) return;
      const route = router.status(context);
      if (route.stale || route.status !== "ready") return;
      let changed = false;
      for (const { code, action, on } of states) {
        // Home can display many articles. A permalink owns only its own controls.
        if (route.routeId !== "home" && route.params.code !== code) continue;
        const key = keyOf(action, code);
        const entry = overlay.get(key);
        if (entry && (entry.context !== context || entry.phase !== "done" || entry.on === on)) continue;
        if (jobs.has(key) || reviews.getSnapshot().some(review => review.key === key) || !makeRoom(key)) continue;
        overlay.delete(key);
        overlay.set(key, { context, on, phase: "done" });
        changed = true;
      }
      if (changed) bump();
    },
    shown: (action: Toggle, target: string) => overlay.get(keyOf(action, target)),
    move<T>(context: string, run: () => Promise<T>, cancelled: T) {
      if (checkpoint.getSnapshot()) return Promise.resolve(cancelled);
      return pages.schedule(context, false, run, cancelled);
    },
    async write(input: WriteInput) { return (await submit({ ...input })).outcome; },
    text(input: { target: string; text: string; context: string } & (
      | { action: "comment"; parent?: string; id?: string | null }
      | { action: "send" }
      | { action: "story.reply"; storyUrl: string; prepare: WriteInput["prepare"] }
    )) {
      return submit({ ...input, on: true });
    },
    clear() {
      pages.clear();
      jobs.clear();
      overlay.clear();
      notice.set(null);
      reviews.set([]);
      reviewing.set(false);
      menu.set(null);
      unfollow.set(null);
      updateRunning();
      bump();
    },
  };
}
