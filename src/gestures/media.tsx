import { useEffect, useLayoutEffect, useRef, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { burstHeart } from "./heart";
import { startPinch, type Pinch, type Point } from "./pinch";
import "./gestures.css";

/** A tap moves at most this far, in CSS pixels. */
const SLOP_PX = 8;
const TAP_MS = 500;
/** A second tap within this time and distance of the first is a double tap. */
const DOUBLE_MS = 280;
const DOUBLE_PX = 48;
/** Past this share of the width, or this fast in px/ms, the carousel moves on. */
const TURN_SHARE = 0.35;
const FLICK = 0.3;
/** At either end the slides move a third as far as the finger. */
const EDGE = 0.33;
const SETTLE_MS = 300;

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type Press = { id: number; x: number; y: number; at: number; mode: "idle" | "drag" | "pinch" | "none"; width: number; dx: number; lastX: number; lastAt: number; speed: number };

/**
 * A feed post's media (decision-0018): an edge-to-edge carousel that follows the finger and snaps
 * by distance or speed, a double tap that likes with a heart where the finger was, a pinch that
 * lifts the picture over a dimmed screen, and a single tap that opens the viewer once no second tap
 * came. Vertical moves stay the page's scroll (`touch-action: pan-y`).
 *
 * Only the shown slide and its neighbours draw their content. The slides move by transform, set
 * here and never by a render, so a drag runs without React.
 */
export function SwipeMedia({ count, index, onIndex, slide, onOpen, onLike, label, source, style, children }: {
  /** How many slides the carousel holds. */
  count: number;
  index: number;
  onIndex(index: number): void;
  slide(index: number): ReactNode;
  onOpen(): void;
  /** A double tap: likes, never unlikes. */
  onLike?(): void;
  label: string;
  source?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const first = Math.max(0, index - 1);
  const visible = Math.min(Math.max(1, count), index + 2) - first;
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const fingers = useRef(new Map<number, Point>());
  const pinch = useRef<Pinch | null>(null);
  const lastTap = useRef<{ at: number; x: number; y: number } | null>(null);
  const single = useRef<number | undefined>(undefined);
  const shownIndex = useRef(index);
  const handlers = useRef({ onOpen, onLike });
  handlers.current = { onOpen, onLike };

  const place = (offset: number, animate: boolean) => {
    const element = track.current;
    if (!element) return;
    element.style.transition = animate && !reduced() ? `transform ${SETTLE_MS}ms var(--ease-out)` : "none";
    element.style.transform = `translate3d(calc(${-index * 100}% + ${offset}px), 0, 0)`;
  };
  // The slides rest at the shown one; when it changes, by a swipe or the arrows, they glide there.
  useLayoutEffect(() => {
    if (press.current?.mode === "drag") return;
    place(0, shownIndex.current !== index);
    shownIndex.current = index;
  }, [index]);
  useEffect(() => () => { window.clearTimeout(single.current); pinch.current?.end(); }, []);

  const tapAt = (x: number, y: number) => {
    const now = performance.now();
    const last = lastTap.current;
    if (last && now - last.at < DOUBLE_MS && Math.hypot(x - last.x, y - last.y) < DOUBLE_PX) {
      lastTap.current = null;
      window.clearTimeout(single.current);
      if (handlers.current.onLike && box.current) {
        burstHeart(box.current, x, y);
        handlers.current.onLike();
      }
      return;
    }
    lastTap.current = { at: now, x, y };
    window.clearTimeout(single.current);
    single.current = window.setTimeout(() => { lastTap.current = null; handlers.current.onOpen(); }, DOUBLE_MS);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    // The article has its own tap recognizer. Do not arm it for this gesture.
    event.stopPropagation();
    if ((event.target as Element).closest?.("button, a") && event.target !== event.currentTarget) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size === 2) {
      window.clearTimeout(single.current);
      lastTap.current = null;
      if (press.current?.mode === "drag") place(0, true);
      if (press.current) press.current.mode = "none";
      // Pictures only: a copied <video> starts unloaded and would zoom a blank frame.
      const slide = track.current?.children[index - first];
      const picture = slide && !slide.querySelector("video") ? slide.querySelector("img") : null;
      const [a, b] = [...fingers.current.values()];
      if (picture && a && b) {
        pinch.current = startPinch(picture, a, b);
        for (const id of fingers.current.keys()) event.currentTarget.setPointerCapture?.(id);
        if (press.current) press.current.mode = "pinch";
      }
      return;
    }
    if (fingers.current.size > 1) return;
    const width = box.current?.clientWidth ?? 1;
    press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), mode: "idle", width, dx: 0, lastX: event.clientX, lastAt: event.timeStamp, speed: 0 };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.has(event.pointerId)) return;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch.current) {
      const [a, b] = [...fingers.current.values()];
      if (a && b) pinch.current.move(a, b);
      return;
    }
    const p = press.current;
    if (!p || p.id !== event.pointerId || p.mode === "none") return;
    const dx = event.clientX - p.x;
    const dy = event.clientY - p.y;
    if (p.mode === "idle") {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP_PX) return;
      if (count < 2 || Math.abs(dy) > Math.abs(dx)) { p.mode = "none"; return; }
      p.mode = "drag";
      window.clearTimeout(single.current);
      lastTap.current = null;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    const dt = event.timeStamp - p.lastAt;
    if (dt > 0) p.speed = (event.clientX - p.lastX) / dt;
    p.lastX = event.clientX;
    p.lastAt = event.timeStamp;
    const edge = (index === 0 && dx > 0) || (index === count - 1 && dx < 0);
    p.dx = edge ? dx * EDGE : dx;
    place(p.dx, false);
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.delete(event.pointerId)) return;
    if (pinch.current) {
      if (fingers.current.size < 2) {
        pinch.current.end();
        pinch.current = null;
        // The finger left on the glass moves nothing until it lifts.
        if (press.current) press.current.mode = "none";
      }
      return;
    }
    const p = press.current;
    if (!p || p.id !== event.pointerId) return;
    press.current = null;
    if (p.mode === "drag") {
      if (event.type !== "pointerup") { place(0, true); return; }
      let to = index;
      if ((p.dx < -p.width * TURN_SHARE || p.speed < -FLICK) && index < count - 1) to = index + 1;
      else if ((p.dx > p.width * TURN_SHARE || p.speed > FLICK) && index > 0) to = index - 1;
      if (to === index) place(0, true);
      else onIndex(to);
      return;
    }
    if (p.mode === "idle" && event.type === "pointerup" && performance.now() - p.at < TAP_MS) tapAt(event.clientX, event.clientY);
  };

  // Pointers handled every tap; a click with no pointer before it, as from a keyboard, opens.
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if ((event.target as Element).closest?.("button, a") && event.target !== event.currentTarget) return;
    if (event.detail === 0) onOpen();
  };

  return <div ref={box} className="media swipe" role="group" aria-label={count > 1 ? `${label}, slide ${index + 1} of ${count}` : label} data-viewer-source={source} style={style}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onLostPointerCapture={event => { if (event.target === event.currentTarget) onPointerEnd(event); }} onClick={onClick}>
    <button type="button" className="media-open" aria-label={label} onClick={onOpen} />
    <div className="media-track" ref={track}>
      {Array.from({ length: visible }, (_, offset) => {
        const at = first + offset;
        return <div className="media-slide" key={at} aria-hidden={at !== index || undefined}
          style={offset === 0 && first ? { marginLeft: `${first * 100}%` } : undefined}>
          {slide(at)}
        </div>;
      })}
    </div>
    {children}
  </div>;
}
