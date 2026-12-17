/**
 * Writes: like, save, follow and comment, through the page module's `act` and `comment` commands
 * (`src/page/act.ts`), which click Instagram's own control on a page that proves it shows the
 * target and wait for Instagram's answer. Never a request of the applet's own.
 *
 * One write runs at a time, in tap order. A like, save or follow shows at once through an
 * overlay and settles when its write ends: a failed one rolls back and says so, one Instagram
 * confirmed or that already held keeps it, and one whose answer did not come keeps it too, since
 * the click ran. A second tap on a write that has not started yet replaces it.
 *
 * Writes fail closed: a page that does not prove the target (not found, several matches, no single
 * control, a dialog open) clicks nothing and the write fails. With `instagram.dryRun` set to `1` in
 * the applet's storage, every write runs as a dry run: the page module reports what it would click
 * and clicks nothing.
 */
import { elapsed, measuring, startWrite, type WriteClock } from "./metrics.ts";
import type { Hacklet } from "hacklet/sdk";
import type { Store } from "hacklet/sdk/data";
import type { Mutation } from "../shared/feeds.ts";
import type { ActReport, RevealReport } from "../page/act.ts";
import type { SendReport } from "../adapter/pages.ts";

export type WriteAction = "like" | "save" | "follow";
/** `dry-run`: the page found the one control it would use and clicked or typed nothing. */
export type Outcome = "ok" | "satisfied" | "failed" | "unknown" | "dry-run";

/** A write as the overlay shows it, per action and target (a shortcode, or a username in lower case). */
export interface Shown {
  on: boolean;
  /** `dry`: a dry run found the control and clicked nothing; the record's state shows. */
  phase: "pending" | "done" | "failed" | "dry" | "unknown";
  at: number;
}

export interface WriteInput {
  clock?: WriteClock;
  /** Restrict the control to this reel, including an author follow. */
  reel?: string;
  action: WriteAction;
  /** A post's shortcode, or a username for a follow. */
  target: string;
  /** Instagram's media or user id, when a response named it; it matches the answer exactly. */
  id?: string | null;
  on: boolean;
  /** The context whose page shows the target. */
  context: string;
}

export interface Actions {
  /** Changes whenever the overlay does. */
  version: Store<number>;
  /** The overlay's entry for a target, or undefined. */
  shown(action: WriteAction, target: string): Shown | undefined;
  write(input: WriteInput): Promise<Outcome>;
  /** Posts a comment on the post `code`, which the context's page must show. */
  comment(input: { code: string; text: string; id?: string | null; context: string }): Promise<Outcome>;
  /** Sends a direct message in the chat `thread`, which the context's page must show. */
  send(input: { thread: string; text: string; context: string }): Promise<{ outcome: Outcome; message?: string }>;
  /** The context a write runs in, or null: the shell keeps it running meanwhile. */
  running: Store<string | null>;
  review: Store<{ label: string; checked: () => Promise<void> } | null>;
  clear(): void;
}

/** The click, Unfollow's confirm and Instagram's answer, with room for the bridge. */
const ACT_DEADLINE_MS = 18_000;
const COMMENT_DEADLINE_MS = 18_000;
const SEND_DEADLINE_MS = 18_000;
/** How many scrolls `reveal` may take toward a post the site took off its page. */
const REVEAL_TRIES = 8;
/** How long a settled write's overlay stays over records that may still be older copies. */
const KEEP_MS = 120_000;

const isReport = (value: unknown): value is ActReport =>
  value !== null && typeof value === "object" && typeof (value as ActReport).status === "string";

const isSendReport = (value: unknown): value is SendReport =>
  value !== null && typeof value === "object" && typeof (value as SendReport).status === "string" && "thread" in (value as object);

function dryRunAll(): boolean {
  try { return localStorage.getItem("instagram.dryRun") === "1"; } catch { return false; }
}

interface Job {
  clock?: WriteClock;
  changedAt: number;
  submission?: string;
  key: string;
  account: string;
  epoch: number;
  run: () => Promise<Outcome>;
  started: boolean;
  done: (outcome: Outcome) => void;
  context: string;
  /** A like, save or follow, which a later tap may still change. */
  input?: WriteInput;
}

function signal<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    store: {
      subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
      getSnapshot: () => value,
    } satisfies Store<T>,
    set(next: T) {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of listeners) listener();
    },
    get: () => value,
  };
}

export function createActions(hacklet: Hacklet, owner: () => string | null): Actions {
  const overlay = new Map<string, Shown>();
  const version = signal(0);
  const review = signal<{ label: string; checked: () => Promise<void> } | null>(null);
  const running = signal<string | null>(null);
  const queue: Job[] = [];
  let draining = false;
  let epoch = 0;
  const current = (job: Job) => job.epoch === epoch && job.account === owner();
  const accountForStep = () => {
    const job = queue[0];
    if (!job || !current(job)) throw new Error("Account changed");
    return job.account;
  };
  const keyOf = (action: WriteAction, target: string) => `${action}:${action === "follow" ? target.toLowerCase() : target}`;
  const bump = () => version.set(version.get() + 1);

  /** The answer to the write just started in `context`, or `otherwise` when none came. */
  async function confirmed(context: string, otherwise: Outcome): Promise<Outcome> {
    try {
      const result = await hacklet.context(context).invoke<{ mutation: Mutation | null; roots?: string[] }>("actResult", { write: queue[0]?.submission }, { deadlineMs: 3000 });
      const mutation = result.value?.mutation;
      // The answer names no reader knew while the write waited: a new write answer shows here.
      if (measuring() && !mutation && result.value?.roots?.length) hacklet.debug("act.roots", { count: result.value.roots.length });
      if (mutation) return mutation.ok ? "ok" : "failed";
    } catch { /* below */ }
    return otherwise;
  }

  /**
   * Brings post `code` back onto the context's page when the site took its article off: a few
   * scrolls toward it (`reveal`). True when the article shows.
   */
  async function revealed(context: string, code: string): Promise<boolean> {
    for (let tries = 0; tries < REVEAL_TRIES; tries++) {
      let result;
      try {
        result = await hacklet.context(context).invoke<RevealReport>("reveal", { code }, { deadlineMs: 4000 });
      } catch { return false; }
      const value = result.value;
      // A report: shown already, or the page cannot place the post.
      if (value && typeof value === "object" && "status" in value) return value.status === "shown";
      if (result.outcome === "observed") return true;
      if (result.outcome === "failed" && result.code !== "DEADLINE") return false;
    }
    return false;
  }

  /** Runs one `act` or `comment` invoke and reads its outcome. */
  async function invoke(command: "act" | "comment", context: string, args: Record<string, unknown>, deadlineMs: number, again = true): Promise<Outcome> {
    const dryRun = dryRunAll();
    let result;
    try {
      result = await hacklet.context(context).invoke<ActReport>(command, { ...args, dryRun, receipt: queue[0]?.submission, write: queue[0]?.submission, account: accountForStep() }, { deadlineMs });
    } catch (error) {
      if (measuring()) hacklet.debug("act.throw", { command, code: (error as { code?: string } | null)?.code ?? "UNKNOWN" });
      return "unknown";
    }
    const value = result.value;
    const clock = queue[0]?.clock;
    if (clock) clock.code = isReport(value) ? value.status : result.code ?? result.outcome;
    if (result.outcome === "observed") {
      if (isReport(value)) {
        if (measuring()) hacklet.debug("act.report", { command, status: value.status, proven: value.proven, controls: value.controls, dryRun: value.dryRun });
        if (value.status === "satisfied") return "satisfied";
        if (value.status === "would-click") return value.dryRun ? "dry-run" : "failed";
        // A post the site took off its page: scroll it back, then try once more.
        if (!args.reel && value.status === "not-found" && again && command === "act" && typeof args.code === "string" && await revealed(context, args.code)) {
          return invoke(command, context, args, deadlineMs, false);
        }
        // not-found, ambiguous, no-control, busy, bad-args: the page proved no single target and nothing was clicked.
        return "failed";
      }
      // The clicks ran and the answer came: read it back. One that cannot be read stays unknown.
      return confirmed(context, "unknown");
    }
    // Refused before any click, or cancelled by a navigation: nothing was written.
    if (result.outcome === "failed" || result.outcome === "cancelled") return "failed";
    // After a timeout the dialog may now belong to another target. Never click again.
    return confirmed(context, "unknown");
  }

  async function drain() {
    if (draining) return;
    draining = true;
    try {
      while (queue.length) {
        const job = queue[0]!;
        while (job.input && !job.input.reel && current(job) && performance.now() - job.changedAt < 200) {
          await new Promise(resolve => setTimeout(resolve, Math.ceil(200 - (performance.now() - job.changedAt))));
        }
        job.started = true;
        if (job.clock) job.clock.held = elapsed(job.changedAt);
        running.set(job.context);
        let outcome: Outcome;
        try {
          if (!current(job)) outcome = "failed";
          else if (dryRunAll()) outcome = await job.run();
          else {
            const result = await hacklet.actions.perform(job.account, job.key, job.input?.on ?? true,
              () => current(job), submission => {
                job.submission = submission;
                return job.run();
              }, answer => answer === "unknown" ? "unknown" : answer === "ok" || answer === "satisfied" ? "confirm" : "reject");
            outcome = result.value ?? (result.state === "reject" ? "failed" : "unknown");
            const checked = result.checked;
            if (current(job) && checked) {
              const item = { label: job.key.split(":")[0]!, checked: async () => {
                if (!current(job) || review.get() !== item) return;
                await checked();
                if (!current(job) || review.get() !== item) return;
                review.set(null);
                if (overlay.get(job.key)?.phase === "unknown") { overlay.delete(job.key); bump(); }
                hacklet.context(job.context).resync();
              } };
              review.set(item);
            }
          }
        } catch { outcome = "unknown"; }
        if (!current(job)) outcome = "unknown";
        queue.shift();
        if (measuring() && (outcome === "failed" || outcome === "unknown")) hacklet.debug("act.write", { key: job.key.split(":")[0], outcome });
        job.clock?.finish(outcome);
        job.done(outcome);
      }
    } finally {
      draining = false;
      running.set(null);
    }
  }

  function enqueue(key: string, context: string, run: () => Promise<Outcome>, input?: WriteInput): Promise<Outcome> {
    return new Promise(resolve => {
      const account = owner();
      const clock = input?.clock ?? (measuring() ? startWrite(key.split(":")[0]!, context) : undefined);
      if (!account || queue.length >= 64) {
        if (clock) clock.code = account ? "FULL" : "NO_OWNER";
        clock?.finish("failed");
        return resolve("failed");
      }
      queue.push({ key, context, account, clock, epoch, changedAt: performance.now(), run, started: false, done: resolve, input });
      void drain();
    });
  }

  return {
    version: version.store,
    running: running.store,
    review: review.store,
    shown(action, target) {
      const entry = overlay.get(keyOf(action, target));
      if (entry && entry.phase === "done" && Date.now() - entry.at > KEEP_MS) return undefined;
      return entry;
    },
    write(input) {
      const key = keyOf(input.action, input.target);
      const startedIn = epoch;
      overlay.set(key, { on: input.on, phase: "pending", at: Date.now() });
      bump();
      // A tap on a write that has not started yet replaces it.
      const waiting = queue.find(job => job.key === key && !job.started);
      if (waiting?.input) {
        waiting.changedAt = performance.now();
        if (measuring()) {
          waiting.clock?.finish("superseded");
          waiting.clock = input.clock ?? startWrite(input.action, input.context);
        }
        waiting.input.on = input.on;
        return new Promise(resolve => {
          const before = waiting.done;
          waiting.done = outcome => { before(outcome); resolve(outcome); };
        });
      }
      const args = (job: WriteInput) => job.action === "follow"
        ? { action: "follow", user: job.target, on: job.on, id: job.id ?? undefined }
        : { action: job.action, code: job.target, on: job.on, id: job.id ?? undefined };
      const job: WriteInput = { ...input };
      return enqueue(key, job.context, () => invoke("act", job.context, { ...args(job), reel: job.reel }, ACT_DEADLINE_MS), job).then(outcome => {
        const now = overlay.get(key);
        if (epoch === startedIn && now && now.on === job.on && !queue.some(entry => entry.key === key)) {
          // A dry run changed nothing: the record's state shows again, with a notice.
          overlay.set(key, { on: job.on, phase: outcome === "unknown" ? "unknown" : outcome === "failed" ? "failed" : outcome === "dry-run" ? "dry" : "done", at: Date.now() });
          bump();
        }
        return outcome;
      });
    },
    comment(input) {
      const args = { code: input.code, text: input.text, id: input.id ?? undefined };
      return enqueue(`comment:${input.code}`, input.context, () => invoke("comment", input.context, args, COMMENT_DEADLINE_MS));
    },
    async send(input) {
      let message: string | undefined;
      const outcome = await enqueue(`send:${input.thread}`, input.context, async () => {
        const dryRun = dryRunAll();
        let result;
        try {
          result = await hacklet.context(input.context).invoke<SendReport>("sendMessage", { thread: input.thread, text: input.text, dryRun, receipt: queue[0]?.submission, write: queue[0]?.submission, account: accountForStep() }, { deadlineMs: SEND_DEADLINE_MS });
        } catch (error) {
          if (measuring()) hacklet.debug("send.throw", { code: (error as { code?: string } | null)?.code ?? "UNKNOWN" });
          return "unknown";
        }
        const value = result.value;
        const clock = queue[0]?.clock;
        if (clock) clock.code = isSendReport(value) ? value.status : result.code ?? result.outcome;
        let outcome: Outcome;
        if (result.outcome === "observed" && isSendReport(value)) {
          if (measuring()) hacklet.debug("send.report", { status: value.status, accountMatch: value.accountMatch, controls: value.controls, dryRun: value.dryRun });
          outcome = value.status === "would-send" ? (value.dryRun ? "dry-run" : "failed") : "failed";
        } else if (result.outcome === "observed") outcome = "ok";
        else if (result.outcome === "failed" || result.outcome === "cancelled") outcome = "failed";
        else outcome = "unknown";
        if (outcome === "failed") {
          if (isSendReport(value)) message = value.reason ?? "Check the open chat and message box.";
          else message = result.message || "Instagram couldn't verify the chat or account.";
        }
        return outcome;
      });
      return { outcome, ...(message ? { message } : {}) };
    },
    clear() {
      epoch++;
      review.set(null);
      for (const job of queue.splice(draining ? 1 : 0)) { job.clock?.finish("failed"); job.done("failed"); }
      overlay.clear();
      bump();
    },
  };
}
