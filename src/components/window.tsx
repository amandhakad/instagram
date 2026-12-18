import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStore } from "hacklet/sdk/react";
import { useData } from "../ui/data";
import { metric } from "../data/metrics";

type Listener = () => void;

/** VirtualList can reuse its render callback. Only mounted keys whose records changed need a paint. */
export function useRows<T>(values: ReadonlyMap<string, T>) {
  const rows = useMemo(() => {
    let current = values;
    const listeners = new Map<string, Set<Listener>>();
    return {
      read: (key: string) => current.get(key),
      subscribe(key: string, notify: Listener) {
        const set = listeners.get(key) ?? new Set();
        listeners.set(key, set);
        set.add(notify);
        return () => { set.delete(notify); if (!set.size) listeners.delete(key); };
      },
      update(next: ReadonlyMap<string, T>) {
        const previous = current;
        current = next;
        for (const [key, set] of listeners) {
          if (previous.get(key) !== next.get(key)) for (const notify of set) notify();
        }
      },
    };
  }, []);
  useLayoutEffect(() => rows.update(values), [rows, values]);
  return rows;
}

export type Rows<T> = ReturnType<typeof useRows<T>>;
export function useRow<T>(rows: Rows<T>, key: string) {
  return useStore(useMemo(() => ({
    getSnapshot: () => rows.read(key),
    subscribe: (notify: Listener) => rows.subscribe(key, notify),
  }), [rows, key]));
}

export const POST_HEIGHT = 640;
export function usePostHeights() {
  const sizes = useMemo(() => new Map<string, number>(), []);
  const observer = useMemo(() => typeof ResizeObserver === "undefined" ? null : new ResizeObserver(entries => {
    for (const entry of entries) {
      const key = (entry.target as HTMLElement).dataset.post;
      const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
      if (!key || !height) continue;
      if (sizes.get(key) === height) continue;
      sizes.delete(key);
      sizes.set(key, height);
      if (sizes.size > 300) sizes.delete(sizes.keys().next().value!);
    }
  }), []);
  useLayoutEffect(() => () => observer?.disconnect(), [observer]);
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node || !observer) return;
    observer.observe(node);
    return () => observer.unobserve(node);
  }, [observer]);
  return { sizes, measure };
}

/** Mounted before VirtualList so its layout pass reads the compensated scroll position. */
export function WindowStart({ keys, sizes, context }: {
  keys: readonly string[]; sizes?: Map<string, number>; context: string;
}) {
  const marker = useRef<HTMLDivElement>(null);
  const previous = useRef(keys);
  const [trimmed, setTrimmed] = useState(false);
  const { refresh } = useData();
  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = keys;
    const list = marker.current?.closest<HTMLElement>(".screen");
    const removed = keys.length ? old.indexOf(keys[0]) : -1;
    if (removed > 0 && list && list.scrollTop > 8 && keys.includes(old[old.length - 1])) {
      const height = sizes
        ? old.slice(0, removed).reduce((sum, key) => sum + (sizes.get(key) ?? POST_HEIGHT), 0)
        : Math.floor(removed / 3) * (((marker.current!.clientWidth - 4) / 3) * 4 / 3 + 2);
      list.scrollTop = Math.max(0, list.scrollTop - height);
      setTrimmed(true);
      metric("window", { feed: sizes ? "home" : "grid", removed, total: keys.length });
    } else if (removed < 0) setTrimmed(false);
    if (sizes) {
      const keep = new Set(keys);
      for (const key of sizes.keys()) if (!keep.has(key)) sizes.delete(key);
    }
  }, [keys, sizes]);
  return <div ref={marker} className="window-start">
    {trimmed && <button type="button" className="secondary" onClick={() => {
      marker.current?.closest(".screen")?.scrollTo({ top: 0 });
      void refresh.run(context, "pull");
    }}>Back to top</button>}
  </div>;
}
