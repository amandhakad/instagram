import { useEffect, useRef } from "react";
import { useLoadMore, useScreenActive } from "@nirvanacp/sdk/react";
import { InlineError } from "./ui";

/** How far below the view the next page is asked for, so it is there before the person reaches it. */
const AHEAD = "1200px 0px";

/**
 * Loads the next page of a list as the person nears its end: the page module scrolls Instagram's
 * page to its end, and Instagram's answer extends the feed. One call at a time, only while the
 * screen is in front; a failure offers Try again, and the end of the list says so.
 */
export function LoadMore({ context, grid = false, after, complete = false, what = "posts" }: {
  context: string; grid?: boolean; after: string | null; complete?: boolean; what?: string;
}) {
  const more = useLoadMore("loadMore", { context, args: { grid }, after, deadlineMs: 12_000 });
  const front = useScreenActive();
  const sentinel = useRef<HTMLDivElement>(null);
  const { load, state } = more;
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !front || complete || after === null || state !== "idle") return;
    // The margin counts only against the screen's own scroller: the viewport does not scroll.
    const root = element.closest(".screen");
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) load(); }, { root, rootMargin: AHEAD });
    observer.observe(element);
    return () => observer.disconnect();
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
