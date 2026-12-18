import type { Router } from "hacklet/sdk/router";
import { ORIGIN, postRef, validCode } from "../model.ts";
import type { Hacklet } from "hacklet/sdk";
import type { Mutation } from "../shared/feeds.ts";
import { current, flag, type Job, type Outcome } from "./actions.ts";
import { checkpoint } from "./checkpoint.ts";
import { elapsed, measuring, metric } from "./metrics.ts";
import type { ActReport, RevealReport } from "../page/act.ts";
import type { SendReport } from "../adapter/pages.ts";
import { reserveReceipt } from "./receipts.ts";

export async function execute(
  hacklet: Hacklet, router: Router, job: Job, ready: (job: Job) => boolean,
  waitReady: (job: Job, end: number) => Promise<boolean>,
  review: (job: Job, consume?: () => Promise<void>) => void,
): Promise<Outcome> {
  if (checkpoint.getSnapshot()) return "failed";
  const { input } = job;
  const page = hacklet.context(input.context);
  const media = input.media;
  if (media && input.action === "like" && router.status(input.context).routeId === "home") {
    const live = () => current(job) && !checkpoint.getSnapshot() && !router.revealed() && router.screen()?.key === media;
    if (!live() || !validCode(input.target)) return "failed";
    const { index, url } = page.state;
    // Resolve a virtualized article before taking a grant. A permalink
    // navigation must never be a response to an uncertain click.
    const check = await page.invoke<ActReport>("media.target", { action: "like", code: input.target, on: input.on }, { deadlineMs: 1200 });
    const status = check.value?.status;
    metric("home.media", { status, controls: check.value?.controls, proven: check.value?.proven });
    if (!live() || page.state.url !== url || !status) return "failed";
    if (status === "busy") { job.code = "busy"; return "failed"; }
    if (status === "not-found" || status === "no-control") {
      job.locked = true;
      if (job.clock) job.clock.navigated = true;
      const here = () => postRef(page.state.url)?.code === input.target && page.state.index === index + 1;
      await page.navigate(ORIGIN + "/p/" + input.target + "/", { mode: "push", sameDocument: false });
      const targeted = () => live() && here() && ready(job);
      job.individual = true;
      let outcome: Outcome | undefined;
      try {
        if (!await waitReady(job, performance.now() + 12_000) || !targeted()) {
          job.code = "NOT_READY";
          return "failed";
        }
        outcome = await perform(hacklet, job, targeted, review);
        return outcome;
      } finally {
        if (live() && here() && outcome !== "unknown" && (!job.submission || outcome !== undefined)) {
          await page.back().catch(() => metric("home.media", { status: "return-failed" }));
        }
      }
    }
  }
  const end = quickToggle(input) ? job.started + 3500 : performance.now() + 15_000;
  if (performance.now() >= end) { job.code = "QUEUE_TIMEOUT"; return "failed"; }
  if (!current(job)) return "failed";
  if (input.prepare) {
    job.locked = true;
    const place = await input.prepare(job.clock, end - performance.now());
    if (!place || place === "busy") { job.code = place || "TARGET"; return "failed"; }
    if (place === "individual") job.individual = true;
  }
  if (!await waitReady(job, quickToggle(input) || input.storyUrl || input.reel ? Math.min(end, performance.now() + 1200) : end)) { job.code = "NOT_READY"; return "failed"; }
  job.locked = true;
  return perform(hacklet, job, () => ready(job), review);
}

async function perform(
  hacklet: Hacklet, job: Job, ready: () => boolean,
  review: (job: Job, consume?: () => Promise<void>) => void,
): Promise<Outcome> {
  const { input } = job;
  if (job.clock) job.clock.held = elapsed(job.started);
  if (job.dry) {
    const outcome = await dispatch(hacklet, job);
    if (current(job) && measuring() && flag("forceUnknown") && outcome === "dry-run") {
      job.code = "SIMULATED";
      review(job, async () => {});
      return "unknown";
    }
    return outcome;
  }
  job.code = "JOURNAL";
  const receipt = await reserveReceipt(hacklet, job.account, job.key);
  if (!current(job)) return "failed";
  job.journal = receipt.key;
  if (receipt.prior) {
    job.submission = receipt.prior.submission;
    const prior = receipt.prior;
    input.on = prior.desired;
    job.code = "PRIOR_RECEIPT";
    review(job, prior.state === "dispatching" ? undefined : async () => { await prior.consume(); });
    return input.text ? "blocked" : "unknown";
  }
  const result = await hacklet.actions.perform(job.account, receipt.key, input.on, () => current(job), async submission => {
    if (!ready()) { job.code = "NOT_READY"; return "failed" as const; }
    job.submission = submission;
    return dispatch(hacklet, job);
  }, answer => answer === "unknown" ? "unknown" : answer === "ok" || answer === "satisfied" ? "confirm" : "reject");
  if (result.state === "unknown" && current(job)) {
    review(job, result.checked);
  } else if (result.state !== "unknown") {
    await receipt.release().catch(() => metric("receipt", { event: "cleanup-failed" }));
  }
  return result.value ?? (result.state === "reject" ? "failed" : "unknown");
}

const quickToggle = (input: Job["input"]) => !input.prepare && (input.action === "like" || input.action === "save");

/** Only a pre-click refusal may lead to a second lookup. Never repeat an uncertain click. */
async function dispatch(hacklet: Hacklet, job: Job, reveal = true): Promise<Outcome> {
  if (checkpoint.getSnapshot() || !current(job)) return "failed";
  const { input, submission, dry } = job;
  const { context, action, target, id, on, reel, text } = input;
  const page = hacklet.context(context);
  const command = action === "send" ? "sendMessage" : action === "comment.like" ? "comments.like"
    : action === "story.like" ? "storyLike" : action === "story.reply" ? "storyReply" : action === "comment" ? "comment" : "act";
  const args = {
    account: job.account, ...(input.parent ? { parent: input.parent } : {}), receipt: submission, write: submission, dryRun: dry, action, on, text, reel: job.individual ? undefined : reel,
    ...(action === "follow" ? { user: target, id } : action === "send" ? { thread: target }
      : input.storyUrl ? { item: target } : action === "comment.like" ? { code: input.post, id: target } : { code: target, id }),
  };
  type Report = ActReport | SendReport | { status: string };
  const quick = quickToggle(input) && !job.individual;
  const remaining = () => Math.floor(job.started + 3500 - performance.now());
  if (quick && remaining() < 400) { job.code = "TARGET_TIMEOUT"; return "failed"; }
  const storyGeneration = action === "story.like" ? page.state.generation : undefined;
  const result = await page.invoke<Report>(command, args, {
    // The short budget limits starting a tap, not waiting for an already sent write.
    deadlineMs: quick || action === "comment.like" ? 9000 : 18_000,
  });
  if (action === "follow" && !on) metric("unfollow", { steps: result.completedSteps, code: result.value?.status ?? result.code ?? result.outcome });
  const value = result.value;
  job.code = value?.status ?? result.code ?? result.outcome;
  if (measuring() && (result.code === "NOT_ACTIONABLE" || result.code === "DEADLINE")) {
    const reason = ["covered", "hidden", "disabled", "detached"].find(value => value === result.reason);
    metric("write.refusal", { command, code: result.code, reason: reason ?? "other",
      completed: result.completedSteps ?? 0, partial: !!result.partial, ms: elapsed(job.started) });
  }
  if (!current(job) || checkpoint.getSnapshot()) return "unknown";
  if (result.noop) return "satisfied";
  const possible = result.partial || result.completedSteps || result.outcome === "unknown";
  if (value?.status && !possible) {
    if (action === "comment.like") metric("comment.target", {
      status: value.status, numeric: /^\d+$/.test(target), matches: "matches" in value ? value.matches : undefined,
      by: "by" in value ? value.by : undefined,
    });
    if ("controls" in value && measuring()) {
      if ("thread" in value) metric("send.report", { status: value.status, accountMatch: value.accountMatch, controls: value.controls, dryRun: dry });
      else metric("act.report", { command, status: value.status, proven: value.proven, controls: value.controls, dryRun: dry });
    }
    if (value.status === "satisfied") return "satisfied";
    if (dry && (value.status === "would-click" || value.status === "would-send")) return "dry-run";
    if ("thread" in value) job.message = value.reason;
    if (value.status === "not-found" && quick && reveal && remaining() > 750) {
      const step = await page.invoke<RevealReport>("reveal", { code: target }, { deadlineMs: Math.min(1450, remaining() - 400) });
      const shown = step.value?.status === "shown" || (!step.value && step.outcome === "observed");
      metric("home.target", { shown, code: step.value?.status ?? step.code ?? step.outcome, ms: elapsed(job.started) });
      // A late layout can miss the scroll deadline. The first command proved
      // there was no click, so one final exact lookup is safe.
      if ((shown || step.code === "DEADLINE") && !checkpoint.getSnapshot() && current(job)) return dispatch(hacklet, job, false);
    }
    return "failed";
  }
  if (dry) return "failed";
  if (result.code === "INVALID_STEPS" && result.message?.includes("cannot verify this command")) job.code = "ACCOUNT";
  if ((result.outcome === "failed" || result.outcome === "cancelled") && !result.completedSteps && !result.partial) return "failed";
  if (action === "send") return result.outcome === "observed" ? "ok" : "unknown";
  if (action === "comment.like") {
    // Read again after Instagram has had time to undo a transient heart.
    if (result.outcome === "observed") await new Promise(resolve => setTimeout(resolve, 400));
    if (!current(job) || checkpoint.getSnapshot()) return "unknown";
    const read = await page.invoke<{ answer: boolean | null; by?: string; numeric?: boolean; responses?: number; named?: number }>("comments.likeResult", { account: job.account, id: target, on, write: submission }, { deadlineMs: 1200 });
    const { numeric, responses, named } = read.value ?? {};
    metric("comment.evidence", { by: read.value?.by, numeric, responses, named, matched: read.value?.answer != null });
    return read.value?.answer === true ? "ok" : read.value?.answer === false ? "failed" : "unknown";
  }
  if (action === "story.reply") {
    const read = await page.invoke<{ outcome: string }>("storyReplyResult", {}, { deadlineMs: 2000 });
    return read.value?.outcome === "sent" ? "ok" : read.value?.outcome === "refused" ? "failed" : "unknown";
  }
  let storyConfirmed = false;
  if (action === "story.like" && result.outcome === "observed") {
    // The site may revert an optimistic heart. A matched response still takes precedence.
    await new Promise(resolve => setTimeout(resolve, 400));
    if (!current(job) || checkpoint.getSnapshot() || page.state.generation !== storyGeneration) return "unknown";
    const heart = await page.invoke<{ liked: boolean | null; accountMatch: boolean }>("story.heart",
      { item: target, account: job.account }, { deadlineMs: 1200 });
    storyConfirmed = heart.value?.accountMatch === true && heart.value.liked === on;
  }
  const read = await page.invoke<{ mutation: Mutation | null; roots?: string[] }>("actResult", { write: submission }, { deadlineMs: 2500 });
  const answer = read.value?.mutation;
  if (storyConfirmed && !answer && current(job) && !checkpoint.getSnapshot() && page.state.generation === storyGeneration) return "ok";
  if (!answer && read.value?.roots?.length) metric("act.roots", { count: read.value.roots.length });
  job.requested = answer?.requested;
  return answer ? answer.ok ? "ok" : "failed" : "unknown";
}
