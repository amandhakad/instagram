import { elapsed, measuring, metric } from "../data/metrics.ts";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useHacklet } from "hacklet/sdk/react";

/**
 * A bottom sheet with two snap points, a spring and drag to dismiss. The SDK's `SheetHost` closes
 * or springs back but has no snap points, so this one keeps its class names (`nv-sheet`,
 * `nv-sheet-grip`, `nv-dragging`, `data-armed`) and adds them: it opens at `low` of the viewport's
 * height, a drag or flick up takes it to `high`, a drag or flick down to `low`, then closed.
 *
 * The drag zone is the grip and the header; the body scrolls by itself. Only `transform` and the
 * backdrop's `opacity` change while it moves, from one animation frame loop. With reduced motion
 * it moves at once. Escape, the backdrop and Android Back close it; focus moves into it when it
 * opens and returns when it closes.
 */
export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  /** The dialog's accessible name. */
  label: string;
  /** The drag zone's content under the grip. */
  header?: ReactNode;
  children?: ReactNode;
  /** `dark` on the Reels and the media viewer; `theme` follows the applet's light or dark theme. */
  tone?: "dark" | "theme";
  /** Snap heights as fractions of the viewport. */
  low?: number;
  high?: number;
  /** Takes the sheet to its high snap while true, such as while its text field has focus. */
  expand?: boolean;
  /** Fixed under the body, above the keyboard: a comment box. It follows the sheet down as it closes. */
  footer?: ReactNode;
  /** After the close animation ends and the sheet unmounted. */
  onClosed?: () => void;
  /** Classes of the layer, beside `music-layer`. */
  className?: string;
}

const SHEET_IDS = new Map([
  ["Comments", "comments"], ["Share", "share"], ["Reel options", "options"], ["More options", "options"],
  ["Instagram accounts", "accounts"], ["Create", "create"], ["Profile menu", "profile"], ["Needs checking", "review"],
]);
const STIFFNESS = 420;
const DAMPING = 38;
const FLICK = 0.8; // px per ms
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// Each sheet lives outside the clipped screen stack. A second sheet can cover the first.
const layers: HTMLElement[] = [];
function syncLayers() {
  const app = document.querySelector<HTMLElement>(".app");
  if (app) app.inert = layers.length > 0;
  for (const layer of layers) layer.inert = layer !== layers.at(-1);
}

export function BottomSheet({ open, onClose, label, header, children, tone = "theme", low = 0.62, high = 0.92, expand = false, footer, onClosed, className }: BottomSheetProps) {
  const hacklet = useHacklet();
  const [mounted, setMounted] = useState(open);
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const y = useRef(0);
  const velocity = useRef(0);
  const frame = useRef(0);
  const drag = useRef<{ id: number; start: number; from: number; last: number; at: number } | null>(null);
  const returnFocus = useRef<Element | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const closedRef = useRef(onClosed);
  closedRef.current = onClosed;

  /** The panel's height is the high snap; y is its downward offset. */
  const heights = useCallback(() => {
    const vh = window.innerHeight || 800;
    return { full: vh * high, lowY: vh * (high - low), closed: vh * high + 24 };
  }, [high, low]);

  const paint = useCallback((value: number) => {
    y.current = value;
    const { closed, lowY } = heights();
    if (panel.current) {
      panel.current.style.transform = value === 0 ? "none" : `translate3d(0, ${Math.max(-40, value)}px, 0)`;
      panel.current.toggleAttribute("data-armed", value > lowY + (closed - lowY) * 0.35);
    }
    if (foot.current) foot.current.style.transform = `translate3d(0, ${Math.max(0, value - lowY)}px, 0)`;
    if (backdrop.current) backdrop.current.style.opacity = String(Math.max(0, Math.min(1, 1 - (value - lowY) / Math.max(1, closed - lowY))));
  }, [heights]);

  const settle = useCallback((target: number, done?: () => void) => {
    cancelAnimationFrame(frame.current);
    if (reducedMotion()) { paint(target); velocity.current = 0; done?.(); return; }
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      const force = -STIFFNESS * (y.current - target) - DAMPING * velocity.current;
      velocity.current += force * dt;
      const next = y.current + velocity.current * dt;
      if (Math.abs(next - target) < 0.5 && Math.abs(velocity.current) < 20) { paint(target); velocity.current = 0; done?.(); return; }
      paint(next);
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [paint]);

  // Opening and closing.
  useEffect(() => {
    if (open) setMounted(true);
    else if (mounted) settle(heights().closed, () => { setMounted(false); closedRef.current?.(); });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // A field with focus wants room: the high snap.
  useEffect(() => {
    if (open && mounted && expand) settle(0);
  }, [expand]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!mounted || !open) return;
    const layer = panel.current!.parentElement!;
    returnFocus.current = document.activeElement;
    layers.push(layer);
    syncLayers();
    // A fixed-height review can reopen while WebView is still returning
    // focus. Expose its final bounds before Android queries the dialog.
    const fixed = low === high;
    if (!fixed) paint(heights().closed);
    velocity.current = 0;
    const started = measuring() ? performance.now() : 0;
    if (fixed) {
      cancelAnimationFrame(frame.current);
      paint(0);
    } else settle(heights().lowY, () => {
      if (!started) return;
      const id = SHEET_IDS.get(label) ?? (className === "rl-sheet" ? "unfollow" : "playlist");
      metric("sheet", { id, ms: elapsed(started) });
    });
    panel.current?.focus({ preventScroll: true });
    return () => {
      const front = layers.at(-1) === layer;
      layers.splice(layers.indexOf(layer), 1);
      layer.inert = true;
      syncLayers();
      if (!front) return;
      const element = returnFocus.current;
      if (element instanceof HTMLElement && element.isConnected) element.focus({ preventScroll: true });
    };
  }, [mounted, open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // Back and Escape close it while it is open; the newest Back handler runs first.
  useEffect(() => {
    if (!open) return;
    const off = hacklet.onBack(() => { closeRef.current(); return true; });
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && layers.at(-1) === panel.current?.parentElement) { event.stopPropagation(); closeRef.current(); } };
    document.addEventListener("keydown", onKey, true);
    return () => { off(); document.removeEventListener("keydown", onKey, true); };
  }, [open, hacklet]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || (event.target instanceof Element && event.target.closest("button, input, a, [role=tab]"))) return;
    cancelAnimationFrame(frame.current);
    drag.current = { id: event.pointerId, start: event.clientY, from: y.current, last: event.clientY, at: performance.now() };
    velocity.current = 0;
    event.currentTarget.setPointerCapture(event.pointerId);
    panel.current?.classList.add("nv-dragging");
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const now = performance.now();
    const dy = event.clientY - d.last;
    velocity.current = dy / Math.max(1, now - d.at) * 1000;
    d.last = event.clientY;
    d.at = now;
    let next = d.from + (event.clientY - d.start);
    if (next < 0) next = next * 0.25; // rubber band above the high snap
    paint(next);
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    panel.current?.classList.remove("nv-dragging");
    const { lowY, closed } = heights();
    const v = velocity.current / 1000;
    const at = y.current;
    let target: number;
    if (v > FLICK) target = at < lowY * 0.5 ? lowY : closed;
    else if (v < -FLICK) target = 0;
    else {
      const options = [0, lowY, closed];
      target = options.reduce((best, option) => (Math.abs(option - at) < Math.abs(best - at) ? option : best), lowY);
      if (target === closed && at < lowY + (closed - lowY) * 0.35) target = lowY;
    }
    if (target === closed) settle(closed, () => closeRef.current());
    else settle(target);
  };

  if (!mounted) return null;
  // A sheet without a separate footer can put its accessible bounds on the
  // moving panel itself. Keep a detached composer inside its modal otherwise.
  const dialog = { role: "dialog", "aria-modal": true, "aria-label": label };
  return createPortal(<div {...(footer ? dialog : {})}
    className={["music-layer", tone === "dark" ? "music-dark" : "", className ?? ""].filter(Boolean).join(" ")}>
    <div className="music-backdrop" ref={backdrop} onClick={() => closeRef.current()} aria-hidden="true" />
    <div {...(!footer ? dialog : {})} className="nv-sheet music-sheet" ref={panel} tabIndex={-1}
      style={{ height: `${high * 100}vh` }}>
      <div className="music-drag" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <div className="nv-sheet-grip music-grip" aria-hidden="true"><span /></div>
        {header}
      </div>
      <div className="music-body">{children}</div>
    </div>
    {footer && <div className="music-footer" ref={foot}>{footer}</div>}
  </div>, document.body);
}
