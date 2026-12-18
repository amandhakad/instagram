import { useData } from "../ui/data";
import { paging } from "../data/metrics.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBoundedCommand, useScreenActive, useStore } from "hacklet/sdk/react";
import { InlineError } from "./ui";

/** A single idle request on Home. Further steps require a scroll near the tail. */
export function LoadMore({ context, keys, list, prefetch = false, grid = false, after, complete = false }: {
  context: string; list?: "threads" | "people" | "comments"; keys: readonly string[]; prefetch?: boolean; grid?: boolean; after: string | null; complete?: boolean;
}) {
  const scroll = useBoundedCommand<{ grid: boolean; list?: string }, { layout?: boolean }>("loadMore", context);
  const [loading, setLoading] = useState(false);
  const front = useScreenActive();
  const { actions } = useData();
  const writing = useStore(actions.running).has(context);
  const sentinel = useRef<HTMLDivElement>(null);
  const prefetched = useRef(false);
  const [stuck, setStuck] = useState<string | null>(null);
  const blocked = after !== null && after === stuck && !complete;
  const current = useRef({ front, after, complete, keys });
  current.current = { front, after, complete, keys };
  const running = useRef<{ check(): void; retire(): void } | null>(null);

  // A page scroll and a foreground delivery run on different clocks. Release the
  // page queue after the scroll, and count new keys even at the window limit.
  const ask = useCallback(() => {
    if (!after || running.current || actions.running.getSnapshot().has(context)) return;
    prefetched.current = true;
    setStuck(null);
    setLoading(true);
    const before = new Set(current.current.keys);
    const report = paging(list ?? (grid ? "grid" : "home"), before.size);
    const job = { check: () => finish(false), retire: () => finish(true) };
    running.current = job;
    let timer: ReturnType<typeof setTimeout>;
    let failure = "stalled";
    const deadline = setTimeout(() => finish(false, true), 10_000);
    function finish(retire: boolean, expired = false) {
      if (running.current !== job) return;
      const now = current.current;
      const added = now.keys.filter(key => !before.has(key)).length;
      const outcome = retire || !now.front || !now.after ? "retired"
        : added ? "ready" : now.complete ? "end" : expired ? failure : null;
      if (!outcome) return;
      clearTimeout(deadline);
      clearTimeout(timer);
      running.current = null;
      report?.(outcome, now.keys.length, added);
      if (!retire) {
        if (expired && outcome === failure) setStuck(after);
        setLoading(false);
      }
    }
    const measure = (attempt: number) => {
      void actions.move(context, async () => {
        job.check();
        if (running.current !== job) return;
        const result = await scroll({ grid, list }, { deadlineMs: 1200 });
        if (running.current !== job) return;
        if (result.value?.layout === false && attempt < 3) {
          timer = setTimeout(() => measure(attempt + 1), 250 * (attempt + 1));
        } else if (result.outcome === "failed" || result.value?.layout === false) {
          failure = "failed";
          finish(false, true);
        }
      }, undefined);
    };
    measure(0);
  }, [after, actions, context, grid, list, scroll]);

  useEffect(() => () => running.current?.retire(), []);
  useEffect(() => {
    running.current?.check();
    if (!front || after !== stuck) setStuck(null);
  }, [keys, front, complete, after, stuck]);

  useEffect(() => {
    const element = sentinel.current;
    if (!element || !front || writing || blocked || complete || after === null || loading) return;
    const root = element.closest(".screen, .music-body");
    const scroller = root ?? document.scrollingElement;
    if (!scroller) return;
    const scrollable = scroller.scrollHeight > scroller.clientHeight + 1;
    let near = false;
    let asked = false;
    const go = () => {
      if (asked || !near || actions.running.getSnapshot().has(context)) return;
      if (scroller.scrollTop <= 0 && scrollable) return;
      asked = true;
      ask();
    };
    const lead = grid && context === "explore" ? 4000 : 3 * scroller.clientHeight;
    const observer = new IntersectionObserver(entries => {
      near = entries.some(entry => entry.isIntersecting);
      go();
    }, { root, rootMargin: "0px 0px " + lead + "px" });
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
  }, [actions, writing, after, blocked, complete, front, ask, loading, prefetch, context, grid]);

  const noun = list === "threads" ? "chats" : list ?? "posts";
  return <div ref={sentinel} className="more" aria-live="polite">
    {loading && <span className="spinner" role="status" aria-label={"Loading more " + noun} />}
    {complete && <p className="muted">No more {noun} right now.</p>}
    {blocked && !loading && <>
      <InlineError>{list ? "No more " + noun + " loaded." : "Couldn't load more posts."}</InlineError>
      <button type="button" className="secondary" disabled={writing || !after} onClick={ask}>Try again</button>
    </>}
  </div>;
}
