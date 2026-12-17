import { paging } from "../data/metrics.ts";
import { useEffect, useRef } from "react";
import { useLoadMore, useScreenActive } from "hacklet/sdk/react";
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
  const more = useLoadMore("loadMore", { context, args: { grid }, after, deadlineMs: 12_000 });
  const front = useScreenActive();
  const sentinel = useRef<HTMLDivElement>(null);
  const { load, state } = more;
  const pending = useRef<ReturnType<typeof paging>>(undefined);
  useEffect(() => {
    if (state === "loading") pending.current ??= paging(grid ? "grid" : "home", total);
    else if (pending.current) {
      pending.current(state === "idle" ? "ready" : state, total);
      pending.current = undefined;
    }
  }, [grid, state, total]);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !front || complete || after === null || state !== "idle") return;
    // The margin counts only against the screen's own scroller: the viewport does not scroll.
    const root = element.closest(".screen");
    const scroller = root ?? document.scrollingElement;
    let near = false;
    let asked = false;
    const go = () => {
      if (asked || !near || !scroller) return;
      const scrolled = scroller.scrollTop > 0 || scroller.scrollHeight <= scroller.clientHeight + 1;
      if (!scrolled) return;
      asked = true;
      load();
    };
    const observer = new IntersectionObserver(entries => { near = entries.some(entry => entry.isIntersecting); go(); }, { root, rootMargin: AHEAD });
    observer.observe(element);
    // The first scroll of the person's: the sentinel may already have been near, and stays so.
    const target = root ?? document;
    target.addEventListener("scroll", go, { passive: true });
    return () => { observer.disconnect(); target.removeEventListener("scroll", go); };
  }, [after, complete, front, load, state]);
  return <div ref={sentinel} className="more" aria-live="polite">
    {state === "loading" && <span className="spinner" role="status" aria-label={`Loading more ${what}`} />}
    {(state === "done" || complete) && <p className="muted">No more {what} right now.</p>}
    {state === "failed" && <>
      <InlineError>Couldn't load more {what}.</InlineError>
      <button type="button" className="secondary" onClick={load}>Try again</button>
    </>}
  </div>;
}
