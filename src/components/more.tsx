import { useData } from "../ui/data";
import { metric, paging } from "../data/metrics.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBoundedCommand, useRevealed, useRouterActions, useScreenActive, useStore } from "hacklet/sdk/react";
import { Icon, InlineError } from "./ui";

/**
 * On Home a new tail can also rearm the observer without another swipe. A dialog Instagram opens
 * on its Home page, such as "Save your login info?", holds the page still until the person
 * answers it on the website (decision-0137).
 */
export function LoadMore({ context, keys, list, grid = false, after, complete = false, onRequest }: {
  onRequest?: () => void; context: string; list?: "threads" | "people" | "comments"; keys: readonly string[]; grid?: boolean; after: string | null; complete?: boolean;
}) {
  const scroll = useBoundedCommand<{ grid: boolean; list?: string }, { layout?: boolean; reason?: string }>("loadMore", context);
  const position = useBoundedCommand<undefined, { measured: boolean; drifted?: boolean; offsetDelta?: number; bottomDelta?: number }>("home.position", context);
  const [loading, setLoading] = useState(false);
  const front = useScreenActive();
  const { actions } = useData();
  const writing = useStore(actions.running).has(context);
  const sentinel = useRef<HTMLDivElement>(null);
  const progressed = useRef(true);
  useEffect(() => {
    const root = sentinel.current?.closest(".screen, .music-body");
    const allow = () => { progressed.current = true; };
    const events = ["pointerdown", "wheel", "keydown"];
    for (const event of events) root?.addEventListener(event, allow, { passive: true });
    return () => { for (const event of events) root?.removeEventListener(event, allow); };
  }, []);
  const [stuck, setStuck] = useState<string | null>(null);
  // Set with `stuck` when a dialog on Instagram's page stopped paging. The applet never answers
  // one, so the notice offers the website, and paging resumes when the person comes back.
  const [prompt, setPrompt] = useState(false);
  const blocked = after !== null && after === stuck && !complete;
  const { viewWebsite } = useRouterActions();
  const revealed = useRevealed();
  const shown = useRef(revealed);
  useEffect(() => {
    const returned = shown.current === context && revealed !== context;
    shown.current = revealed;
    if (returned && prompt) {
      progressed.current = true;
      setStuck(null);
    }
  }, [revealed, context, prompt]);
  const current = useRef({ front, after, complete, keys });
  current.current = { front, after, complete, keys };
  const running = useRef<{ check(): void; retire(): void } | null>(null);

  // A page scroll and a foreground delivery run on different clocks. Release the
  // page queue after the scroll, and count new keys even at the window limit.
  const ask = useCallback(() => {
    if (!after || running.current || actions.running.getSnapshot().has(context)) return;
    onRequest?.();
    progressed.current = false;
    setStuck(null);
    setLoading(true);
    const before = new Set(current.current.keys);
    const report = paging(list ?? (grid ? "grid" : "home"), before.size);
    const job = { check: () => finish(false), retire: () => finish(true) };
    running.current = job;
    let timer: ReturnType<typeof setTimeout>;
    let failure = "stalled";
    const home = !grid && !list;
    const deadline = setTimeout(() => finish(false, true), home ? 20_000 : 10_000);
    function finish(retire: boolean, expired = false) {
      if (running.current !== job) return;
      const now = current.current;
      const tail = now.keys.at(-1);
      const added = tail && !before.has(tail) ? now.keys.filter(key => !before.has(key)).length : 0;
      const outcome = retire || !now.front || !now.after ? "retired"
        : added ? "ready" : now.complete ? "end" : expired ? failure : null;
      if (!outcome) return;
      clearTimeout(deadline);
      clearTimeout(timer);
      running.current = null;
      report?.(outcome, now.keys.length, added);
      if (!retire) {
        if (home && outcome === "ready") progressed.current = true;
        if (expired && outcome === failure) {
          setStuck(after);
          setPrompt(failure === "dialog");
        }
        setLoading(false);
      }
    }
    const measure = (attempt: number) => {
      void actions.move(context, async () => {
        job.check();
        if (running.current !== job) return;
        if (actions.running.getSnapshot().has(context)) {
          // A queued write runs first. Rejoin behind it while this page is still wanted.
          timer = setTimeout(() => measure(attempt), 500);
          return;
        }
        let drifted = false;
        if (home && attempt >= 3) {
          const result = await position(undefined, { deadlineMs: 500 });
          metric("home.position", { outcome: result.outcome, ...result.value });
          job.check();
          if (running.current !== job) return;
          drifted = result.value?.drifted === true;
          if (attempt > 3 && !drifted) return;
        }
        const result = await scroll({ grid, list }, { deadlineMs: 1200 });
        if (running.current !== job) return;
        if (home) metric("home.step", { attempt, outcome: result.outcome, reason: result.value?.reason, code: result.code });
        if (result.value?.reason === "dialog") {
          // The dialog stays until the person answers it, so waiting cannot help.
          failure = "dialog";
          finish(false, true);
        } else if (home && attempt < 3) {
          timer = setTimeout(() => measure(attempt + 1), 1300 * 2 ** attempt);
        } else if (drifted && attempt < 7 && result.outcome === "done" && result.value?.layout !== false) {
          timer = setTimeout(() => measure(attempt + 1), 2000);
        } else if (!home && result.value?.layout === false && attempt < 2) {
          timer = setTimeout(() => measure(attempt + 1), 400 * 2 ** attempt);
        } else if (result.outcome === "failed" || result.value?.layout === false) {
          failure = "failed";
          finish(false, true);
        }
      }, undefined);
    };
    measure(0);
  }, [after, actions, context, grid, list, position, scroll, onRequest]);

  useEffect(() => () => running.current?.retire(), []);
  useEffect(() => {
    running.current?.check();
    if (front && stuck && after && after !== stuck && !grid && !list) {
      progressed.current = true;
      metric("home.recovered", { total: keys.length });
    }
    if (!front || after !== stuck) setStuck(null);
  }, [keys, front, complete, after, stuck, grid, list]);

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
      if (scrollable && (scroller.scrollTop <= 0 || !progressed.current)) return;
      asked = true;
      ask();
    };
    const lead = grid && context === "explore" ? 4000 : (grid || list ? 3 : 7) * scroller.clientHeight;
    const observer = new IntersectionObserver(entries => {
      near = entries.some(entry => entry.isIntersecting);
      go();
    }, { root, rootMargin: "0px 0px " + lead + "px" });
    observer.observe(element);
    const target = root ?? document;
    target.addEventListener("scroll", go, { passive: true });
    target.addEventListener("pointerup", go, { passive: true });
    return () => {
      observer.disconnect();
      target.removeEventListener("scroll", go);
      target.removeEventListener("pointerup", go);
    };
  }, [actions, writing, after, blocked, complete, front, ask, loading, context, grid]);

  const noun = list === "threads" ? "chats" : list ?? "posts";
  return <div ref={sentinel} className="more" aria-live="polite">
    {loading && <span className="spinner" role="status" aria-label={"Loading more " + noun} />}
    {complete && <p className="muted">Instagram returned no more {noun}.</p>}
    {blocked && !loading && (prompt ? <>
      <InlineError>A prompt on Instagram's website is stopping more {noun} from loading. Answer it there, then tap Done to come back.</InlineError>
      <button type="button" className="secondary" onClick={() => viewWebsite(context)}>View website <Icon name="external" /></button>
    </> : <>
      <InlineError>{list ? "No more " + noun + " loaded." : "Couldn't load more posts."}</InlineError>
      <button type="button" className="secondary" disabled={writing || !after} onClick={ask}>Try again</button>
    </>)}
  </div>;
}
