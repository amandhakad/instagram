import { useData } from "../ui/data";
import { paging } from "../data/metrics.ts";
import { useEffect, useRef, useState } from "react";
import { useLoadMore, useScreenActive, useStore } from "hacklet/sdk/react";
import { InlineError } from "./ui";

/**
 * How far below the view the next page is asked for, so it is there before the person reaches it:
 * about one viewport. A wider margin reached the end of the first, short page at start.
 */
const AHEAD = "600px 0px";

/**
 * Loads the next page of a list as the person nears its end: the page module scrolls Instagram's
 * page past its last item, and Instagram's answer extends the feed. One call at a time, only while
 * the screen is in front, and only once the person scrolled the screen (or the list is too short
 * to scroll): a start never asks for more on its own. A failure offers Try again, and the end of
 * the list says so.
 */
export function LoadMore({ context, total, grid = false, after, complete = false, what = "posts" }: {
  context: string; total: number; grid?: boolean; after: string | null; complete?: boolean; what?: string;
}) {
  const [attempt, retry] = useState(0);
  const more = useLoadMore("loadMore", { context, args: { grid }, after: after === null ? null : `${attempt}:${after}`, deadlineMs: 12_000 });
  const front = useScreenActive();
  const { actions } = useData();
  const writing = useStore(actions.running).has(context);
  const sentinel = useRef<HTMLDivElement>(null);
  const { load, state } = more;
  const requested = useRef<string | null>(null);
  const [stuck, setStuck] = useState<string | null>(null);
  const blocked = after !== null && after === stuck && !complete;
  const pending = useRef<ReturnType<typeof paging>>(undefined);
  useEffect(() => {
    if (!front || after === null || after !== requested.current) setStuck(null);
    if (state === "loading") {
      if (!pending.current && requested.current === null) requested.current = after;
      pending.current ??= paging(grid ? "grid" : "home", total);
    } else if (requested.current !== null) {
      const stalled = front && !complete && state === "idle" && requested.current === after;
      requested.current = null;
      if (stalled) setStuck(after);
      pending.current?.(stalled ? "stalled" : state === "idle" ? "ready" : state, total);
      pending.current = undefined;
    }
  }, [grid, state, total, front, complete, after]);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !front || writing || blocked || complete || after === null || state !== "idle") return;
    // The margin counts only against the screen's own scroller: the viewport does not scroll.
    const root = element.closest(".screen");
    const scroller = root ?? document.scrollingElement;
    let near = false;
    let asked = false;
    const go = () => {
      if (asked || !near || !scroller || actions.running.getSnapshot().has(context)) return;
      const scrolled = scroller.scrollTop > 0 || scroller.scrollHeight <= scroller.clientHeight + 1;
      if (!scrolled) return;
      if (requested.current === after) return;
      asked = true;
      requested.current = after;
      load();
    };
    const observer = new IntersectionObserver(entries => { near = entries.some(entry => entry.isIntersecting); go(); }, { root, rootMargin: AHEAD });
    observer.observe(element);
    // The first scroll of the person's: the sentinel may already have been near, and stays so.
    const target = root ?? document;
    target.addEventListener("scroll", go, { passive: true });
    return () => { observer.disconnect(); target.removeEventListener("scroll", go); };
  }, [actions, writing, after, blocked, complete, front, load, state]);
  return <div ref={sentinel} className="more" aria-live="polite">
    {state === "loading" && <span className="spinner" role="status" aria-label={`Loading more ${what}`} />}
    {(state === "done" || complete) && <p className="muted">No more {what} right now.</p>}
    {(state === "failed" || blocked && state === "idle") && <>
      <InlineError>Couldn't load more {what}.</InlineError>
      <button type="button" className="secondary" disabled={writing} onClick={() => {
        if (blocked) { retry(value => value + 1); setStuck(null); }
        else { requested.current = after; load(); }
      }}>Try again</button>
    </>}
  </div>;
}
