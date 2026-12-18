import { afterScroll } from "../ui/settled";
import { facebookImage } from "../model";
import { useHacklet } from "hacklet/sdk/react";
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
type Picture = ImgHTMLAttributes<HTMLImageElement> & { retryContext?: string; avatar?: boolean; alternate?: string | null };

export function FadeImage(props: Picture) {
  return <PictureLoad key={props.src} {...props} />;
}

function expiryHint(src: string | undefined) {
  if (!src) return "unknown";
  try {
    const expiry = new URL(src).searchParams.get("oe");
    if (expiry && /^[a-f0-9]{8}$/i.test(expiry)) return parseInt(expiry, 16) * 1000 <= Date.now() ? "past" : "future";
  } catch { /* No expiry hint. */ }
  return "unknown";
}

function PictureLoad({ retryContext, avatar = false, alternate, className, onLoad, onError, ...props }: Picture) {
  const hacklet = useHacklet();
  const [broken, fail] = useState(false);
  const [attempt, retryManually] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [instant, setInstant] = useState(false);
  const [retry, setRetry] = useState(false);
  const missing = useRef(false);
  useEffect(() => {
    if (missing.current && !retry && alternate && alternate !== props.src) {
      return afterScroll(() => setRetry(true));
    }
  }, [retry, alternate, props.src]);
  const ref = useRef<HTMLImageElement>(null);
  const cancel = useRef<(() => void) | undefined>(undefined);
  const start = useRef(0);
  const src = retry && alternate ? alternate : props.src;
  const policy = props.referrerPolicy;
  const anonymous = avatar && retry && facebookImage(src);
  const media = (ok: boolean) => {
    if (start.current) metric("media", {
      kind: "image", avatar, ms: elapsed(start.current), ok, retry: Number(retry),
      ...(avatar ? { distinct: !!alternate && alternate !== props.src, connected: !!ref.current?.isConnected,
        complete: !!ref.current?.complete, decoded: !!ref.current?.naturalWidth,
        family: facebookImage(src) ? "fb" : "ig", anonymous,
        status: !ok && src ? (performance.getEntriesByName(src, "resource").at(-1) as PerformanceResourceTiming | undefined)?.responseStatus : undefined } : {}),
      policy, alternate: src !== props.src, expiry: expiryHint(src), loading: props.loading ?? "eager",
    });
    start.current = 0;
  };
  const done = (event: SyntheticEvent<HTMLImageElement>) => {
    cancel.current?.();
    media(true);
    if (avatar) event.currentTarget.classList.add("in");
    else setLoaded(true);
    onLoad?.(event);
  };
  const failed = (event: SyntheticEvent<HTMLImageElement>) => {
    media(false);
    const waitForVariant = avatar && !facebookImage(src) && (!alternate || alternate === src);
    if (waitForVariant) missing.current = true;
    if (retry || !src?.startsWith("https://") || waitForVariant) {
      if (retryContext) {
        if (!attempt) hacklet.context(retryContext).resync();
        fail(true);
      }
      return onError?.(event);
    }
    // Spread failures from the same tray or grid over separate network turns.
    cancel.current?.();
    cancel.current = afterScroll(() => setRetry(true), 350 + Math.random() * 450);
  };
  useLayoutEffect(() => {
    if (measuring()) start.current = performance.now();
    const image = ref.current;
    const ready = Boolean(image && image.complete && image.naturalWidth > 0);
    if (avatar) {
      if (ready) image?.classList.add("in");
    } else {
      setInstant(ready);
      if (ready) setLoaded(true);
    }
    return () => {
      cancel.current?.();
      if (avatar && start.current) metric("avatar.cancel", { ms: elapsed(start.current), retry: Number(retry) });
    };
  }, [src, retry, attempt]);
  if (broken) return <button type="button" className="retry-picture" onClick={event => {
    event.stopPropagation();
    fail(false);
    retryManually(n => n + 1);
  }}>Photo unavailable · Retry</button>;
  return <img key={Number(retry)} ref={ref} {...props} crossOrigin={anonymous ? "anonymous" : props.crossOrigin} src={src} referrerPolicy={policy}
    style={instant ? { ...props.style, transition: "none" } : props.style}
    className={`${className ? `${className} ` : ""}fade${loaded ? " in" : ""}`} onLoad={done} onError={failed} />;
}
