import { elapsed, measuring, metric } from "../data/metrics.ts";
import { useEffect, useLayoutEffect, useRef, useState, type ImgHTMLAttributes, type SyntheticEvent } from "react";
import "./motion.css";

/** A loader shows only once the wait passed this, so a fast load never flashes one. */
export const LOADER_DELAY_MS = 250;
/** Once shown, a loader stays at least this long, so it never blinks. */
export const LOADER_HOLD_MS = 500;

/**
 * Whether a loader for `busy` shows now: from 250 ms into the wait, and then for at least 500 ms,
 * even when the wait ends sooner.
 */
export function useLoader(busy: boolean): boolean {
  const [shown, setShown] = useState(false);
  const since = useRef(0);
  useEffect(() => {
    if (busy && !shown) {
      const timer = window.setTimeout(() => { since.current = performance.now(); setShown(true); }, LOADER_DELAY_MS);
      return () => window.clearTimeout(timer);
    }
    if (!busy && shown) {
      const left = Math.max(0, LOADER_HOLD_MS - (performance.now() - since.current));
      const timer = window.setTimeout(() => setShown(false), left);
      return () => window.clearTimeout(timer);
    }
  }, [busy, shown]);
  return shown;
}

/** A thin line under the top bar for a slow load, as Instagram's top progress. */
export function TopProgress({ busy }: { busy: boolean }) {
  const shown = useLoader(busy);
  return <div className={shown ? "hairline on" : "hairline"} role="progressbar" aria-hidden={!shown} aria-label="Loading" />;
}

/** Instagram's thin grey ring spinner. */
export function RingSpinner({ small, light, label = "Loading" }: { small?: boolean; light?: boolean; label?: string }) {
  return <span className={`ring-spinner${small ? " small" : ""}${light ? " light" : ""}`} role="progressbar" aria-label={label} />;
}

/** A spinner in its own row, after the 250 ms delay. */
export function InlineSpinner({ busy, label }: { busy: boolean; label?: string }) {
  return useLoader(busy) ? <div className="inline-spinner"><RingSpinner label={label} /></div> : null;
}

/**
 * The class of content that arrives: `reveal` (a short fade) when the screen first drew it as
 * loading, nothing when it had the content from its first frame, such as a kept copy, so cached
 * content and Back never fade and the screen stack's own motion is never doubled.
 */
export function useReveal(has: boolean): string | undefined {
  const waited = useRef(!has);
  return waited.current && has ? "reveal" : undefined;
}

/**
 * A picture that fades in over its placeholder once decoded. One already in the cache shows at
 * once. The box keeps its size meanwhile: give it width and height or an aspect ratio.
 */
export function FadeImage({ className, onLoad, onError, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const [loaded, setLoaded] = useState<string | undefined>(undefined);
  const [instant, setInstant] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  const src = typeof props.src === "string" ? props.src : undefined;
  const start = useRef(0);
  const media = (ok: boolean) => {
    if (start.current) metric("media", { kind: "image", ms: elapsed(start.current), ok, retry: 0 });
    start.current = 0;
  };
  const done = (event: SyntheticEvent<HTMLImageElement>) => { media(true); setLoaded(src); onLoad?.(event); };
  // Before the first paint: a picture the cache had decoded shows without the fade.
  useLayoutEffect(() => {
    if (measuring()) start.current = performance.now();
    const image = ref.current;
    const ready = Boolean(image && image.complete && image.naturalWidth > 0);
    setInstant(ready);
    if (ready) setLoaded(src);
  }, [src]);
  const shown = loaded === src;
  return <img ref={ref} {...props} style={instant ? { ...props.style, transition: "none" } : props.style}
    className={`${className ? `${className} ` : ""}fade${shown ? " in" : ""}`} onLoad={done} onError={event => { media(false); onError?.(event); }} />;
}
