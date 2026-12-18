import { useLayoutEffect, useEffect, useRef, useState, type PointerEvent } from "react";
import { useRouterActions, useScreen } from "hacklet/sdk/react";
import { videoUrl, type MediaItem } from "../model";
import { slidesOf, useWrite } from "../components/post";
import { Icon } from "../components/ui";
import { SongRow } from "../music/index";
import { useData, useVisibleScreen } from "../ui/data";
import { useScreenContext } from "../screen";
import { claim, posterOf, useReleased } from "../ui/video.ts";
import { burstHeart } from "../gestures/heart";
import { startPinch, type Pinch, type Point } from "../gestures/pinch";
import { useBounce } from "../gestures/bounce";
import { FadeImage } from "../motion/loader";
import "../gestures/gestures.css";

const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_PX = 48;
const SLOP_PX = 8;
/** Past this share of the height, or this fast downwards in px/ms, a swipe down closes. */
const CLOSE_SHARE = 0.18;
const FLICK = 0.6;
const CLOSE_MS = 240;
const BACK_MS = 220;
const EASE_IN = "cubic-bezier(.4, 0, 1, 1)";
const EASE_OUT = "cubic-bezier(.2, .8, .2, 1)";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

type Drag = { id: number; x: number; y: number; at: number; mode: "idle" | "down" | "none"; dy: number; lastY: number; lastAt: number; speed: number };

/**
 * A post's media full screen, grown from the media the person tapped and over the tab bar. Slides
 * swipe across; a swipe down shrinks the media and fades the black, and past a fifth of the screen
 * or on a flick it closes back into the post (decision-0018). A double tap likes with a heart where
 * the finger was, a pinch zooms, and a video plays while its slide shows and the viewer is in front.
 * The post comes from what the screens already showed, so the viewer opens at once.
 */
export function MediaScreen() {
  const screen = useScreen();
  const { back } = useRouterActions();
  const context = useScreenContext();
  const code = screen?.params.code ?? "";
  const post = useData().known.post(code);
  const slides = post ? slidesOf(post) : [];
  const start = Math.min(Number(screen?.params.slide ?? 0) || 0, Math.max(0, slides.length - 1));
  const [index, setIndex] = useState(start);
  const like = useWrite("like", code, post?.id, post?.liked ?? false, context, screen?.key);
  const bounce = useBounce(like.shown);
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const lastTap = useRef(screen?.params.at ? {
    at: Number(screen.params.at), x: Number(screen.params.x), y: Number(screen.params.y),
  } : null);
  const drag = useRef<Drag | null>(null);
  const fingers = useRef(new Map<number, Point>());
  const pinch = useRef<Pinch | null>(null);
  const [dragging, setDragging] = useState(false);
  const closing = useRef(false);

  const width = useRef(0);
  const currentIndex = useRef(start);
  useLayoutEffect(() => {
    const element = track.current;
    if (!element) return;
    const size = () => {
      width.current = element.clientWidth;
      element.scrollLeft = currentIndex.current * width.current;
    };
    size();
    const observer = new ResizeObserver(size);
    observer.observe(element);
    return () => observer.disconnect();
  }, [start]);
  useEffect(() => () => pinch.current?.end(), []);

  const onScroll = () => {
    const element = track.current;
    if (element && width.current) {
      const at = Math.round(Math.abs(element.scrollLeft) / width.current);
      if (currentIndex.current !== at) {
        lastTap.current = null;
        currentIndex.current = at;
        setIndex(at);
      }
    }
  };

  const place = (dy: number) => {
    const share = Math.max(0, dy) / Math.max(1, root.current?.clientHeight ?? 1);
    if (body.current) body.current.style.transform = dy ? `translate3d(0, ${dy}px, 0) scale(${1 - Math.min(0.3, share * 0.5)})` : "";
    if (shade.current) shade.current.style.opacity = dy ? String(Math.max(0, 1 - share * 2.2)) : "";
  };

  /** Shrinks the media back into the post it grew from, or away down the screen, then goes back. */
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    const element = body.current;
    const ms = reduced() ? 0 : CLOSE_MS;
    const from = element?.style.transform || "none";
    let to: Keyframe = { transform: `translate3d(0, 40%, 0) scale(.6)`, opacity: 0 };
    const source = document.querySelector(`.nv-stack > .stage:not([data-screen="media"]) [data-viewer-source="media:${CSS.escape(code)}"]`);
    const picture = element?.querySelectorAll(".viewer-slide")[index]?.querySelector("img, video");
    if (element && picture && source && source.getBoundingClientRect().width > 0) {
      element.style.transform = "";
      const t = picture.getBoundingClientRect();
      element.style.transform = from === "none" ? "" : from;
      const s = source.getBoundingClientRect();
      if (t.width > 0 && t.height > 0) {
        const scale = Math.max(s.width / t.width, s.height / t.height);
        const box = element.getBoundingClientRect();
        // The body scales about its own origin; move the picture's centre onto the post's.
        const ox = box.left + box.width * 0.5;
        const oy = box.top + box.height * 0.4;
        const cx = t.left + t.width / 2;
        const cy = t.top + t.height / 2;
        to = { transform: `translate3d(${s.left + s.width / 2 - (ox + (cx - ox) * scale)}px, ${s.top + s.height / 2 - (oy + (cy - oy) * scale)}px, 0) scale(${scale})`, opacity: 1 };
      }
    }
    element?.animate([{ transform: from, opacity: 1 }, to], { duration: ms, easing: EASE_IN, fill: "forwards" });
    shade.current?.animate([{ opacity: shade.current.style.opacity || "1" }, { opacity: 0 }], { duration: ms, easing: "linear", fill: "forwards" });
    window.setTimeout(() => {
      // The stack's own exit then fades a viewer already gone: nothing animates twice.
      if (root.current) root.current.style.opacity = "0";
      back();
    }, ms);
  };

  const tapAt = (x: number, y: number) => {
    const now = performance.now();
    const last = lastTap.current;
    if (last && now - last.at < DOUBLE_TAP_MS && Math.hypot(x - last.x, y - last.y) < DOUBLE_TAP_PX) {
      lastTap.current = null;
      if (post && root.current) {
        burstHeart(root.current, x, y);
        // A double tap never unlikes.
        if (!like.shown) like.toggle();
      }
    } else lastTap.current = { at: now, x, y };
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (closing.current || (event.target as Element).closest?.("button, a, .viewer-song")) return;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size === 2 && drag.current?.mode !== "down") {
      const picture = track.current?.children[index]?.querySelector("img");
      const [a, b] = [...fingers.current.values()];
      if (picture && a && b) {
        pinch.current = startPinch(picture, a, b);
        lastTap.current = null;
        if (drag.current) drag.current.mode = "none";
      }
      return;
    }
    if (fingers.current.size > 1) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), mode: "idle", dy: 0, lastY: event.clientY, lastAt: event.timeStamp, speed: 0 };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.has(event.pointerId)) return;
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch.current) {
      const [a, b] = [...fingers.current.values()];
      if (a && b) pinch.current.move(a, b);
      return;
    }
    const d = drag.current;
    if (!d || d.id !== event.pointerId || d.mode === "none") return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (d.mode === "idle") {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP_PX) return;
      if (Math.abs(dx) >= Math.abs(dy)) { d.mode = "none"; return; }
      d.mode = "down";
      lastTap.current = null;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setDragging(true);
    }
    const dt = event.timeStamp - d.lastAt;
    if (dt > 0) d.speed = (event.clientY - d.lastY) / dt;
    d.lastY = event.clientY;
    d.lastAt = event.timeStamp;
    // Upwards the media resists; downwards it follows the finger.
    d.dy = dy < 0 ? dy * 0.2 : dy;
    place(d.dy);
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!fingers.current.delete(event.pointerId)) return;
    if (pinch.current) {
      if (fingers.current.size < 2) {
        pinch.current.end();
        pinch.current = null;
      }
      return;
    }
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    if (d.mode === "down") {
      setDragging(false);
      const height = root.current?.clientHeight ?? 1;
      if (event.type === "pointerup" && (d.dy > height * CLOSE_SHARE || d.speed > FLICK)) return close();
      const element = body.current;
      const from = element?.style.transform;
      const dim = shade.current?.style.opacity;
      place(0);
      if (!reduced()) {
        if (element && from) element.animate([{ transform: from }, { transform: "none" }], { duration: BACK_MS, easing: EASE_OUT });
        if (shade.current && dim) shade.current.animate([{ opacity: dim }, { opacity: 1 }], { duration: BACK_MS, easing: EASE_OUT });
      }
      return;
    }
    if (d.mode === "idle" && event.type === "pointerup" && performance.now() - d.at < 500) tapAt(event.clientX, event.clientY);
  };

  return <div ref={root} className={dragging ? "viewer dragging" : "viewer"} role="dialog" aria-label="Media"
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}>
    <div className="viewer-shade" ref={shade} aria-hidden="true" />
    <div className="viewer-body" ref={body} data-viewer-target={`media:${code}`}>
      {slides.length === 0 ? <p className="viewer-empty">This post is no longer here.</p>
        : <div className="viewer-track" ref={track} onScroll={onScroll}>
          {slides.map((item, slide) => <div className="viewer-slide" key={slide}>
            {Math.abs(index - slide) <= 1 && <Slide item={item} current={slide === index} time={slide === start ? Number(screen?.params.time) || 0 : 0} />}
          </div>)}
        </div>}
    </div>
    {like.busy && <p className="viewer-error" role="status">Updating like…</p>}
    <div className="viewer-chrome">
      <button type="button" className="viewer-close" aria-label="Close" onClick={close}><Icon name="close" /></button>
      {slides.length > 1 && <span className="slide-count">{index + 1}/{slides.length}</span>}
      {post && <button type="button" className={`viewer-like${like.shown ? " liked" : ""}${bounce.pop ? " pop" : ""}`} data-unconfirmed={like.uncertain || undefined} aria-pressed={like.shown}
        aria-label={like.shown ? "Unlike" : "Like"} disabled={like.busy} onClick={like.toggle} onAnimationEnd={bounce.onAnimationEnd}><span className="sr-only">{like.shown ? "Unlike" : "Like"}</span><Icon name="heart" filled={like.shown} /></button>}
      {post?.audio && <SongRow audio={post.audio} tone="dark" className="viewer-song" />}
    </div>
  </div>;
}

/** One slide: a picture, or a video that plays while it shows and pauses otherwise. */
function Slide({ item, current, time }: { item: MediaItem; current: boolean; time: number }) {
  const front = useVisibleScreen();
  const context = useScreenContext();
  const src = item.kind === "video" ? videoUrl(item.video) : null;
  if (src && current && front) return <Player src={src} item={item} time={time} />;
  return item.src ? <FadeImage retryContext={context} src={item.src} alt={item.alt} decoding="async" referrerPolicy="no-referrer" /> : <span className="media-empty" />;
}

function Player({ item, src, time }: { item: MediaItem; src: string; time: number }) {
  const video = useRef<HTMLVideoElement>(null);
  const [muted, mute] = useState(true);
  const [paused, pause] = useState(false);
  useReleased(video);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    claim(player);
    if (time > 0) player.currentTime = time;
    void player.play().catch(() => pause(true));
  }, [src, time]);
  return <>
    <video ref={video} src={src} poster={posterOf(item.src)} playsInline muted={muted} loop aria-label={item.alt || "Video"}
      onPause={() => pause(true)} onPlay={() => pause(false)} />
    <div className="viewer-controls">
      <button type="button" onClick={() => {
        if (paused) void video.current?.play().catch(() => pause(true));
        else video.current?.pause();
      }}>{paused ? "Play" : "Pause"}</button>
      <button type="button" onClick={() => mute(!muted)}>{muted ? "Sound" : "Mute"}</button>
    </div>
  </>;
}
