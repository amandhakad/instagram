import { useEffect, useLayoutEffect, useRef, useState, type RefObject, type TouchEvent } from "react";
import { useRouterActions } from "hacklet/sdk/react";

const PULL_TRIGGER = 72; // px of travel that arms a refresh
const PULL_MAX = 112;
/** The list moves half as far as the finger: Instagram's heavy damping. */
const DAMPING = 0.5;
/** Where the list rests while it refreshes: the gap the spinner turns in. */
const HOLD = 56;
const RING = 30;
/** How long the list takes to spring back once the refresh ends. */
const END_MS = 250;

export interface PullState {
  active: boolean;
  /** The spinner in the gap: each touch move writes its style, with no render. */
  indicator: RefObject<HTMLDivElement | null>;
  /** The list that moves down with the finger. */
  body: RefObject<HTMLDivElement | null>;
  handlers: { onTouchStart(event: TouchEvent<HTMLElement>): void; onTouchMove(event: TouchEvent<HTMLElement>): void; onTouchEnd(): void; onTouchCancel(): void };
}

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const easing = (ms: number, ...properties: string[]) => reducedMotion() ? "none" : properties.map(name => `${name} ${ms}ms var(--ease-out)`).join(", ");

/**
 * Draws the pull at `pull` px of travel (decision-0018): the list moves down by it, and the thin
 * ring spinner sits in the middle of the gap, turning with the pull. The ring's angle lives in
 * `--turn`, which the spin starts from, so a refresh spins on from the angle the pull reached.
 * `settle` animates the move, as after the finger's lift; a move under the finger never does.
 */
function drawPull(indicator: HTMLDivElement | null, body: HTMLDivElement | null, pull: number, active: boolean, settle: boolean) {
  const offset = active && settle ? HOLD : active ? Math.max(HOLD, pull) : pull;
  if (body) {
    body.style.transition = settle ? easing(END_MS, "transform") : "none";
    body.style.transform = offset ? `translate3d(0, ${offset}px, 0)` : "";
  }
  if (!indicator) return;
  const turn = Math.min(1, pull / PULL_TRIGGER);
  indicator.classList.remove("ending");
  indicator.classList.toggle("active", active);
  indicator.classList.toggle("armed", pull >= PULL_TRIGGER);
  indicator.style.visibility = offset || active ? "visible" : "hidden";
  indicator.style.transition = settle ? easing(END_MS, "transform", "opacity") : "none";
  indicator.style.transform = `translate3d(-50%, ${Math.max(0, (offset - RING) / 2)}px, 0)`;
  indicator.style.opacity = String(active ? 1 : turn);
  if (!active) (indicator.firstElementChild as HTMLElement | null)?.style.setProperty("--turn", `${turn * 300}deg`);
}

/** The list springs back to the top and the spinner fades with it, then hides. */
function endPull(indicator: HTMLDivElement | null, body: HTMLDivElement | null): number | undefined {
  if (body) {
    body.style.transition = easing(END_MS, "transform");
    body.style.transform = "";
  }
  if (!indicator) return undefined;
  indicator.classList.remove("active", "armed");
  indicator.classList.add("ending");
  indicator.style.transition = easing(END_MS, "transform", "opacity");
  indicator.style.transform = "translate3d(-50%, 0, 0) scale(.6)";
  indicator.style.opacity = "0";
  return window.setTimeout(() => {
    if (indicator.classList.contains("ending")) drawPull(indicator, body, 0, false, false);
  }, END_MS);
}

/** Spread `handlers` on the screen's scroller. `loading` is `status.status === "loading" || status.stale`. */
export function usePullToRefresh(loading: boolean, contextId?: string): PullState {
  const { reload } = useRouterActions();
  const [active, setActive] = useState(false);
  const indicator = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const pull = useRef(0);
  // The handlers read this, not `active`: the lift that starts a refresh resets the pull before the render.
  const refreshing = useRef(false);
  const origin = useRef<number | null>(null);
  const started = useRef(false);

  // Before the paint, so a refresh starting as the finger lifts holds the list in the same frame.
  useLayoutEffect(() => {
    const was = refreshing.current;
    refreshing.current = active;
    if (active) drawPull(indicator.current, body.current, pull.current, true, true);
    else if (was && pull.current === 0) {
      const timer = endPull(indicator.current, body.current);
      return () => window.clearTimeout(timer);
    }
  }, [active]);
  useEffect(() => {
    if (!active) return;
    if (loading) started.current = true;
    else if (started.current) { setActive(false); return; }
    const limit = window.setTimeout(() => setActive(false), 10000);
    return () => window.clearTimeout(limit);
  }, [active, loading]);

  const move = (to: number) => {
    if (to === pull.current) return;
    pull.current = to;
    drawPull(indicator.current, body.current, to, refreshing.current, false);
  };
  const run = () => {
    if (refreshing.current) return;
    refreshing.current = true;
    started.current = false;
    setActive(true);
    reload(contextId);
  };
  /** The finger left: a refresh past the threshold, else the list springs back. */
  const lift = (armed: boolean) => {
    const pulled = origin.current !== null && pull.current > 0;
    origin.current = null;
    if (armed && pulled) {
      pull.current = 0;
      run();
    } else if (pulled) {
      pull.current = 0;
      if (refreshing.current) drawPull(indicator.current, body.current, 0, true, true);
      else endPull(indicator.current, body.current);
    }
  };
  return {
    active, indicator, body,
    handlers: {
      onTouchStart: event => { origin.current = event.currentTarget.scrollTop <= 0 && !refreshing.current ? event.touches[0]!.clientY : null; },
      onTouchMove: event => {
        if (origin.current === null) return;
        const dy = event.touches[0]!.clientY - origin.current;
        if (dy <= 0 || event.currentTarget.scrollTop > 0) {
          move(0);
          return;
        }
        move(Math.min(PULL_MAX, dy * DAMPING));
      },
      onTouchEnd: () => lift(pull.current >= PULL_TRIGGER),
      onTouchCancel: () => lift(false),
    },
  };
}

/** The spinner in the pull's gap, always mounted and hidden at rest, so a pull moves it without a render. */
export function PullIndicator({ state }: { state: PullState }) {
  return <div ref={state.indicator} className="pull-indicator" aria-hidden="true" style={{ visibility: "hidden", opacity: 0 }}>
    <span className="pull-ring" />
  </div>;
}
