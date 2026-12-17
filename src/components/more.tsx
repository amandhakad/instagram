import { useData } from "../ui/data";
import { paging } from "../data/metrics.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLoadMore, useScreenActive, useStore } from "hacklet/sdk/react";
import { InlineError } from "./ui";

/** A single idle request on Home. Further steps require a scroll near the tail. */
export function LoadMore({ context, keys, prefetch = false, grid = false, after, complete = false }: {
  context: string; keys: readonly string[]; prefetch?: boolean; grid?: boolean; after: string | null; complete?: boolean;
}) {
  const [attempt, retry] = useState(0);
  const { load, state } = useLoadMore("loadMore", {
    context, args: { grid }, after: after === null ? null : attempt + ":" + after, deadlineMs: 12_000,
  });
  const front = useScreenActive();
  const { actions } = useData();
  const writing = useStore(actions.running).has(context);
  const sentinel = useRef<HTMLDivElement>(null);
  const prefetched = useRef(false);
  const queued = useRef(false);
  const [stuck, setStuck] = useState<string | null>(null);
  const blocked = after !== null && after === stuck && !complete;
  const current = useRef({ front, after, complete, keys });
  current.current = { front, after, complete, keys };
  const running = useRef<{
    tail: string; before: Set<string>; metric: ReturnType<typeof paging>; release(): void;
  } | null>(null);

  // Hold the same page queue as writes until useLoadMore reports the command outcome.
  const ask = useCallback(() => {
    if (!after || queued.current || running.current || actions.running.getSnapshot().has(context)) return;
    prefetched.current = true;
    queued.current = true;
    void actions.move(context, async () => {
      const now = current.current;
      if (!now.front || now.complete || now.after !== after || running.current) return;
      await new Promise<void>(resolve => {
        const timeout = setTimeout(() => {
          running.current?.metric?.("timeout", current.current.keys.length, 0);
          running.current = null;
          resolve();
        }, 13_000);
        running.current = {
          tail: after, before: new Set(now.keys), metric: paging(grid ? "grid" : "home", now.keys.length),
          release() { clearTimeout(timeout); resolve(); },
        };
        load();
      });
    }, undefined).finally(() => { queued.current = false; });
  }, [after, actions, context, grid, load]);

  useEffect(() => () => {
    current.current.front = false;
    running.current?.release();
    running.current = null;
  }, []);
  useEffect(() => {
    const job = running.current;
    if (!job || state === "loading") return;
    const stalled = front && !complete && state === "idle" && job.tail === after;
    // A DOM change can precede the feed delivery by a frame.
    const finish = () => {
      if (job !== running.current) return;
      running.current = null;
      job.release();
      if (stalled) setStuck(after);
      job.metric?.(!front ? "retired" : stalled ? "stalled" : state === "idle" ? "ready" : state,
        keys.length, keys.filter(key => !job.before.has(key)).length);
    };
    if (!stalled) return finish();
    const grace = setTimeout(finish, 400);
    return () => clearTimeout(grace);
  }, [state, keys, front, complete, after]);

  const retried = useRef(0);
  useEffect(() => {
    if (attempt === retried.current) return;
    retried.current = attempt;
    ask();
  }, [attempt, ask]);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !front || writing || blocked || complete || after === null || state !== "idle") return;
    const root = element.closest(".screen");
    const scroller = root ?? document.scrollingElement;
    if (!scroller) return;
    let near = false;
    let asked = false;
    const go = () => {
      if (asked || !near || actions.running.getSnapshot().has(context)) return;
      if (scroller.scrollTop <= 0 && scroller.scrollHeight > scroller.clientHeight + 1) return;
      asked = true;
      ask();
    };
    const observer = new IntersectionObserver(entries => {
      near = entries.some(entry => entry.isIntersecting);
      go();
    }, { root, rootMargin: "0px 0px " + 3 * scroller.clientHeight + "px" });
    observer.observe(element);
    const target = root ?? document;
    target.addEventListener("scroll", go, { passive: true });
    let idle: number | undefined;
    const timer = prefetch && !prefetched.current ? setTimeout(() => {
      const start = () => { if (!prefetched.current && !document.hidden && !scroller.scrollTop) ask(); };
      if (typeof requestIdleCallback === "function") idle = requestIdleCallback(start, { timeout: 1000 });
      else start();
    }, 800) : undefined;
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) cancelIdleCallback(idle);
      observer.disconnect();
      target.removeEventListener("scroll", go);
    };
  }, [actions, writing, after, blocked, complete, front, ask, state, prefetch, context]);

  return <div ref={sentinel} className="more" aria-live="polite">
    {state === "loading" && <span className="spinner" role="status" aria-label="Loading more posts" />}
    {(state === "done" || complete) && <p className="muted">No more posts right now.</p>}
    {!complete && (state === "failed" || blocked && state === "idle") && <>
      <InlineError>Couldn't load more posts.</InlineError>
      <button type="button" className="secondary" disabled={writing || !after} onClick={() => {
        setStuck(null);
        retry(value => value + 1);
      }}>Try again</button>
    </>}
  </div>;
}
