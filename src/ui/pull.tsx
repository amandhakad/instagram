import { useEffect, useLayoutEffect, useRef, useState, type RefObject, type TouchEvent } from "react";
import { useRouterActions } from "@nirvanacp/sdk/react";

const PULL_TRIGGER = 72; // px of indicator travel that arms a refresh
const PULL_MAX = 112;
/** How long the indicator takes to fade and shrink away once the refresh ends. */
const END_MS = 150;

export interface PullState {
  active: boolean;
  /** The indicator the pull moves: each touch move writes its style, with no render. */
  indicator: RefObject<HTMLDivElement | null>;
  handlers: { onTouchStart(event: TouchEvent<HTMLElement>): void; onTouchMove(event: TouchEvent<HTMLElement>): void; onTouchEnd(): void; onTouchCancel(): void };
}

/**
 * Draws the indicator at `pull` px of travel; none and not refreshing hides it. The arrow's angle
 * lives in `--turn` on its span, which the CSS rotates by and the spin starts from, so a refresh
 * spins on from the angle the pull reached, and a pull's end while refreshing keeps that angle.
 */
function drawPull(indicator: HTMLDivElement | null, pull: number, active: boolean) {
  if (!indicator) return;
  const turn = Math.min(1, pull / PULL_TRIGGER);
  indicator.classList.remove("ending");
  indicator.classList.toggle("active", active);
  indicator.classList.toggle("armed", pull >= PULL_TRIGGER);
  indicator.style.visibility = pull || active ? "visible" : "hidden";
  indicator.style.transform = `translate(-50%, ${active ? 56 : pull}px)`;
  indicator.style.opacity = String(active ? 1 : turn);
  if (!active) (indicator.firstElementChild as HTMLElement | null)?.style.setProperty("--turn", `${turn * 270}deg`);
}

/** Fades and shrinks the spinning indicator away, then hides it. */
function endPull(indicator: HTMLDivElement | null): number | undefined {
  if (!indicator) return undefined;
  indicator.classList.remove("active", "armed");
  indicator.classList.add("ending");
  indicator.style.transform = "translate(-50%, 56px) scale(.6)";
  indicator.style.opacity = "0";
  return window.setTimeout(() => {
    if (indicator.classList.contains("ending")) drawPull(indicator, 0, false);
  }, END_MS);
}

/** Spread `handlers` on the screen's scroller. `loading` is `status.status === "loading" || status.stale`. */
export function usePullToRefresh(loading: boolean, contextId?: string): PullState {
  const { reload } = useRouterActions();
  const [active, setActive] = useState(false);
  const indicator = useRef<HTMLDivElement>(null);
  const pull = useRef(0);
  // The handlers read this, not `active`: the lift that starts a refresh resets the pull before the render.
  const refreshing = useRef(false);
  const origin = useRef<number | null>(null);
  const started = useRef(false);

  // Before the paint, so a refresh starting as the finger lifts shows the spinner in the same frame.
  useLayoutEffect(() => {
    const was = refreshing.current;
    refreshing.current = active;
    if (active) drawPull(indicator.current, pull.current, true);
    else if (was && pull.current === 0) {
      const timer = endPull(indicator.current);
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
    drawPull(indicator.current, to, refreshing.current);
  };
  const run = () => {
    if (refreshing.current) return;
    refreshing.current = true;
    started.current = false;
    setActive(true);
    reload(contextId);
  };
  const reset = () => { origin.current = null; move(0); };
  return {
    active, indicator,
    handlers: {
      onTouchStart: event => { origin.current = event.currentTarget.scrollTop <= 0 && !refreshing.current ? event.touches[0]!.clientY : null; },
      onTouchMove: event => {
        if (origin.current === null) return;
        const dy = event.touches[0]!.clientY - origin.current;
        if (dy <= 0 || event.currentTarget.scrollTop > 0) { reset(); return; }
        move(Math.min(PULL_MAX, dy * 0.5));
      },
      onTouchEnd: () => { if (origin.current !== null && pull.current >= PULL_TRIGGER) run(); reset(); },
      onTouchCancel: reset,
    },
  };
}

/** The pull indicator, always mounted and hidden at rest, so a pull moves it without a render. */
export function PullIndicator({ state }: { state: PullState }) {
  return <div ref={state.indicator} className="pull-indicator" aria-hidden="true" style={{ visibility: "hidden", opacity: 0 }}>
    <span>
      <svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 0-2.3 5.7M20 5v7h-7" /></svg>
    </span>
  </div>;
}
