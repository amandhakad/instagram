import { useCallback, useRef, useState } from "react";

/** Within this many px of the top, the list takes a new order as it comes. */
const TOP_PX = 8;

export interface StableKeys {
  /** The keys to draw. */
  keys: readonly string[];
  /** New rows held back above the ones shown, for a "New posts" pill. */
  fresh: number;
  /** Shows the held rows: the list takes the latest order and scrolls to the top. */
  show(): void;
}

/**
 * Keeps a feed still while it updates in place (decision-0019). A reload publishes Instagram's new
 * order, often first the few rows the page drew and then its answer; drawn as they come, the feed
 * the person reads is swapped under them. Instead:
 *
 * - At the top, the list takes the new order, and rows it dropped stay below it, so the list never
 *   shrinks under the finger and a card whose key stays keeps its element (no remount, no fade).
 * - Scrolled down, the shown order stays; rows Instagram adds after the last shown one are added,
 *   and rows it adds above are held back and counted in `fresh`, for a "New posts" pill.
 * - A new `scope`, such as another feed variant, starts over.
 *
 * `scroller` returns the element that scrolls the list.
 */
export function useStableKeys(latest: readonly string[], scope: string, scroller: () => HTMLElement | null, limit: number, exact: boolean, continues?: string, retained?: readonly string[]): StableKeys {
  const shown = useRef<readonly string[]>(retained ?? latest);
  const scoped = useRef(scope);
  const last = useRef<readonly string[]>(latest);
  const [, bump] = useState(0);

  if (scoped.current !== scope || exact) {
    scoped.current = scope;
    shown.current = latest;
  } else if (last.current !== latest) {
    const top = !retained && (scroller()?.scrollTop ?? 0) <= TOP_PX;
    const tail = shown.current.at(-1);
    // Idle prefetch may trim the delivery even when the user is still on the first card.
    const overlap = !!tail && shown.current.indexOf(latest[0]) > 0 && latest.includes(tail);
    const order = continues && tail === continues && !latest.includes(continues)
      ? [...new Set([...shown.current, ...latest])]
      : next(shown.current, latest, top && !overlap);
    // Only rows appended below the reader can push the oldest rows out.
    shown.current = order.length <= limit ? order : top ? order.slice(0, limit) : order.slice(-limit);
  }
  last.current = latest;

  const fresh = countFresh(shown.current, latest);
  const show = useCallback(() => {
    shown.current = last.current;
    scroller()?.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    bump(value => value + 1);
  }, [scroller]);
  return { keys: shown.current, fresh, show };
}

/** The keys to show after `latest` arrived over `shown`. */
export function next(shown: readonly string[], latest: readonly string[], atTop: boolean): readonly string[] {
  if (shown.length === 0) return latest;
  if (sameList(shown, latest)) return shown;
  const inLatest = new Set(latest);
  if (atTop) {
    const kept = shown.filter(key => !inLatest.has(key));
    return kept.length ? [...latest, ...kept] : latest;
  }
  const inShown = new Set(shown);
  const lastShown = [...latest].reverse().findIndex(key => inShown.has(key));
  if (lastShown < 0) return shown;
  const tail = latest.slice(latest.length - lastShown).filter(key => !inShown.has(key));
  return tail.length ? [...shown, ...tail] : shown;
}

function countFresh(shown: readonly string[], latest: readonly string[]): number {
  const inShown = new Set(shown);
  let count = 0;
  for (const key of latest) {
    if (inShown.has(key)) break;
    count++;
  }
  return count;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((key, index) => key === b[index]);
