import { useData } from "../ui/data";
import { elapsed, measuring, metric, visible } from "../data/metrics.ts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useContextState, useRevealed, useRouterActions, useScreenActive } from "hacklet/sdk/react";
import type { FeedSnapshot } from "../data";
import { stateOf, watchdog } from "../data/state";
import { usePageStatus, useScreenContext } from "../screen";
import { OpenOnWebsite, SignInPrompt } from "./ui";

const FORCE = "instagram.forceFeed";

function fault(name: string) {
  if (!measuring()) return null;
  try {
    const [feed, mode] = (localStorage.getItem(FORCE) ?? "").split(":");
    if (feed === name && (mode === "error" || mode === "stalled" || mode === "twice")) return mode;
  } catch { /* storage unavailable */ }
  return null;
}

interface Props {
  name: string;
  feed: FeedSnapshot;
  loading: ReactNode;
  empty: ReactNode;
  children: ReactNode;
  returning?: boolean;
  seeded?: boolean;
  replay?: boolean;
  failed?: boolean;
  onRetry?: () => void;
  onWebsite?: () => void;
}

/** Only the front screen can time out. Keep content mounted through refresh and failure. */
export function ScreenState({ name, feed, loading, empty, children, seeded, replay, failed, returning, onRetry, onWebsite }: Props) {
  const context = useScreenContext();
  const page = usePageStatus();
  const { bound, generation, loading: navigating } = useContextState(context);
  const active = useScreenActive();
  const revealed = useRevealed();
  const { reload } = useRouterActions();
  const [attempt, setAttempt] = useState(0);
  const [stalled, setStalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [forced, setForced] = useState(() => fault(name));
  const start = useRef(0);
  useEffect(() => {
    if (!measuring() || !active || revealed) return;
    const read = () => setForced(fault(name));
    read();
    window.addEventListener(FORCE, read);
    return () => window.removeEventListener(FORCE, read);
  }, [active, revealed, name]);
  const { refresh } = useData();
  useEffect(() => {
    if (active && !revealed && feed.status === "ready" && !feed.error && !page.stale &&
        (name !== "grid" || page.routeId !== "profile") && (name !== "comments" || page.routeId === "comments")) {
      refresh.seen(page.url, feed.updatedAt);
    }
  }, [active, revealed, name, feed.status, feed.updatedAt, feed.error, page.url, page.routeId, page.stale, refresh]);
  const observed = stateOf(feed, page, seeded, failed);
  const actual = returning && observed === "refresh-failed" ? "refreshing" : observed;
  const phase = actual === "signed-out" || !forced ? actual : forced === "error" ? "error" : "loading";
  const published = forced ? null : feed.updatedAt;
  useEffect(() => {
    if (measuring() && active && !revealed && phase !== "signed-out" && phase !== "loading" && phase !== "error") {
      visible(name, feed, phase === "seeded" || (phase === "refresh-failed" && !!seeded && !feed.items.length && !feed.value), false, replay);
    }
  }, [active, revealed, phase, name, feed, seeded, replay]);
  const waiting = phase === "loading" || phase === "seeded";
  useEffect(() => {
    setStalled(false);
    if (!active || revealed || !waiting) return;
    if (measuring()) start.current = performance.now();
    // Re-arm on real progress. A slow connection can take longer than
    // a bound document to produce even its first byte.
    return watchdog(context, () => setStalled(true), forced ? undefined : navigating || !bound ? 35_000 : 20_000);
  }, [context, name, page.url, active, revealed, waiting, attempt, published, forced, bound, generation, navigating, page.status, page.stale, page.signedIn]);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => { lock.current = false; setBusy(false); }, 800);
    return () => clearTimeout(timer);
  }, [busy]);
  useEffect(() => {
    if (phase === "content" || phase === "empty") { start.current = 0; setAttempt(0); }
  }, [phase]);
  const late = waiting && stalled;
  const problem = late || phase === "error" || phase === "refresh-failed";
  useEffect(() => {
    if (!measuring() || !problem || !active || revealed) return;
    metric("recover", { ctx: context, reason: late ? "stalled" : "error", attempt: attempt + 1, ms: start.current ? elapsed(start.current) : 0 });
  }, [active, revealed, context, problem, late, attempt]);
  const retry = () => {
    if (lock.current) return;
    lock.current = true;
    if (forced && (forced !== "twice" || attempt > 0)) {
      try { localStorage.removeItem(FORCE); } catch { /* storage unavailable */ }
      setForced(null);
    }
    setBusy(true);
    setStalled(false);
    setAttempt(n => n + 1);
    reload(context);
    onRetry?.();
  };

  if (phase === "signed-out") return <SignInPrompt reason="Sign in to see this page." />;
  const message = late ? "Still waiting for Instagram. This page will update when it loads."
    : phase === "refresh-failed" ? "Couldn't refresh. Showing the last copy." : "Couldn't load this page.";
  return <>
    {problem && <div className="load-error" role="alert">
      <p>{message}</p>
      <button type="button" className="primary" disabled={busy} onClick={retry}>{busy ? "Retrying…" : "Retry"}</button>
      {onWebsite ? <button type="button" className="secondary" onClick={onWebsite}>View website ↗</button>
        : <OpenOnWebsite label="View website" />}
    </div>}
    {phase === "empty" ? empty : phase === "error" ? null : phase === "loading" ? loading : children}
  </>;
}
