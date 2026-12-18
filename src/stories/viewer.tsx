import { rememberStory } from "../navigation";
import { epoch, owner } from "../data/account";
import { claim, release } from "../ui/video.ts";
import { watched } from "../data/watched.ts";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { useCommand, useHacklet, useRouterActions, useScreen } from "hacklet/sdk/react";
import { type StoryItem, type StoryReel, type StoryRing } from "../model.ts";
import { FEEDS } from "../shared/feeds.ts";
import { BLOCKED, sameStory } from "../data/actions.ts";
import { useData, useList } from "../ui/data.ts";
import { useVisibleScreen } from "../ui/data.ts";
import { metric, measuring, visible } from "../data/metrics.ts";
import { ScreenState } from "../components/state";
import { Avatar, Icon } from "../components/ui.tsx";
import { RingSpinner } from "../motion/loader.tsx";
import { STORY_CONTEXT, storyUrl } from "./open.ts";
import "./stories.css";

/** How long a picture shows. */
const IMAGE_MS = 5000;
/** A press held this long pauses and hides the controls, instead of tapping. */
const HOLD_MS = 200;
/** A finger that moved this far drags instead of tapping. */
const SLOP = 8;
/** The cube turns to the next account past this share of its width, or on a flick this fast (px/ms). */
const TURN_SHARE = 0.3;
const FLICK = 0.45;
/** The longest turn: the whole cube in 350 ms, less when the finger already turned most of it. */
const TURN_MS = 350;
/** Swipe down closes past this share of the height, or on a flick this fast (px/ms). */
const CLOSE_SHARE = 0.18;
const CLOSE_FLICK = 0.6;
const CLOSE_MS = 250;
/** How long the page behind gets to leave the story before the viewer leaves another way. */
const LEAVE_MS = 1200;
/** How long after a same-document move to another account its stories may take before its page loads as a document. */
const FULL_LOAD_MS = 2000;
/** Instagram's quick reactions, as its reply box shows them. */
const REACTIONS = ["😂", "😮", "😍", "😢", "👏", "🔥"];

const EASE_OUT = "cubic-bezier(.2,.8,.2,1)";
const EASE_IN = "cubic-bezier(.4,0,1,1)";

const isStoryUrl = (url: string | null | undefined) => {
  try { return new URL(url ?? "").pathname.startsWith("/stories/"); } catch { return false; }
};

const since = (taken: number | null) => {
  if (!taken) return "";
  const s = Math.max(0, Date.now() / 1000 - taken);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86_400)}d`;
};

/** The item a reel opens at: the first one after the last the account saw, else the first. */
const firstUnseen = (reel: StoryReel) => {
  if (!reel.seen) return 0;
  const index = reel.items.findIndex(item => (item.taken ?? 0) > reel.seen!);
  return index < 0 ? 0 : index;
};

/**
 * The native story viewer (decision-0020): a full screen card per account, grown from the tapped
 * ring. Tap the right two thirds for the next story and the left third for the one before; hold to
 * pause and hide the controls; swipe across to turn the cube to the next account; swipe down to
 * close. Pictures show 5 s, videos start muted, and the next story loads ahead.
 *
 * The stories come from Instagram's own answers to the page behind, which shows the same story so
 * Instagram counts the view, and whose own controls carry a like or a reply.
 */
export function StoryScreen() {
  const screen = useScreen();
  const params = screen?.params ?? {};
  const hacklet = useHacklet();
  const { back, navigate, viewWebsite } = useRouterActions();
  const front = useVisibleScreen();
  const reels = useList<StoryReel>(FEEDS.storyMedia, STORY_CONTEXT);
  const rings = useList<StoryRing>(FEEDS.stories, STORY_CONTEXT);
  const order = useMemo(() => {
    const keys = (params.order ?? "").split(",").filter(Boolean);
    return keys.length ? keys : [params.key ?? ""];
  }, [params.order, params.key]);
  const byKey = useMemo(() => new Map(reels.items.map(reel => [reel.key, reel])), [reels.items]);
  const { known } = useData();
  const ringOf = useMemo(() => new Map(rings.items.map(ring => [ring.user.toLowerCase(), ring])), [rings.items]);

  const [reelIndex, setReelIndex] = useState(() => Math.max(0, order.indexOf(params.key ?? "")));
  /** The item each reel shows, by key: kept, so turning back to an account returns to its story. */
  const [items, setItems] = useState<Record<string, number>>({});
  const [held, setHeld] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [typing, setTyping] = useState(false);
  const [closing, setClosing] = useState(false);
  const key = order[reelIndex] ?? "";
  const reel = byKey.get(key) ?? null;
  useEffect(() => {
    if (front && reel && measuring()) visible("stories.media", reels);
  }, [front, reel, reels]);
  const itemOf = useCallback((candidate: StoryReel | null) => {
    if (!candidate) return 0;
    const kept = items[candidate.key];
    if (kept !== undefined) return Math.min(kept, candidate.items.length - 1);
    const named = candidate.key === params.key && params.item ? candidate.items.findIndex(item => item.id === params.item) : -1;
    return named >= 0 ? named : firstUnseen(candidate);
  }, [items, params.key, params.item]);
  const itemIndex = itemOf(reel);
  const item = reel?.items[itemIndex] ?? null;

  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const cube = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const turning = useRef(false);
  const left = useRef(false);

  // ---- Leaving: the page behind leaves the story first, so the website never shows. -------------

  const from = Number(params.from ?? "NaN");
  const leave = useCallback((then?: () => void) => {
    if (left.current) return;
    left.current = true;
    watched.leaving();
    const context = hacklet.context(STORY_CONTEXT);
    const steps = Number.isFinite(from) ? context.state.index - from : 0;
    if (isStoryUrl(context.state.url) && steps > 0) void context.back(steps).catch(() => {});
    const started = Date.now();
    const finish = () => {
      if (then) then();
      else back();
    };
    const wait = () => {
      if (!isStoryUrl(hacklet.context(STORY_CONTEXT).state.url)) return finish();
      if (Date.now() - started < LEAVE_MS) return void setTimeout(wait, 50);
      // The page stayed in the story: Home in its place, which also closes the viewer.
      navigate({ url: `${new URL(hacklet.context(STORY_CONTEXT).state.url).origin}/`, context: STORY_CONTEXT, mode: "replace", sameDocument: true });
    };
    wait();
  }, [back, from, hacklet, navigate]);

  /** Shrinks the card back to its ring (or down and away), fades the backdrop, then leaves. */
  const close = useCallback((then?: () => void) => {
    if (closing) return;
    setClosing(true);
    const card = frame.current;
    const shade = backdrop.current;
    const ring = document.querySelector(`[data-viewer-source="story:${CSS.escape(key)}"]`);
    let to: Keyframe = { transform: "translateY(12%) scale(.6)", opacity: 0 };
    if (card && ring && ring.getBoundingClientRect().width > 0) {
      const s = ring.getBoundingClientRect();
      const t = card.getBoundingClientRect();
      const scale = Math.min(s.width / t.width, s.height / t.height);
      to = { transform: `translate(${s.left + s.width / 2 - (t.left + t.width / 2)}px, ${s.top + s.height / 2 - (t.top + t.height / 2)}px) scale(${scale})`, opacity: 0, borderRadius: "50%" };
    }
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ms = reduced ? 0 : CLOSE_MS;
    card?.animate([{ transform: card.style.transform || "none", opacity: 1 }, to], { duration: ms, easing: EASE_IN, fill: "forwards" });
    shade?.animate([{ opacity: shade.style.opacity || "1" }, { opacity: 0 }], { duration: ms, easing: "linear", fill: "forwards" });
    setTimeout(() => {
      if (root.current) root.current.style.opacity = "0";
      leave(then);
    }, ms);
  }, [closing, key, leave]);

  // A leave guard also runs before View website. Only Android Back should
  // take the hidden page out of the story before closing the viewer.
  useEffect(() => {
    if (!front) return;
    return hacklet.onBack(() => { close(); return true; });
  }, [front, hacklet, close]);

  /** Shows Instagram's own viewer, which the page behind already shows: for what the native one cannot do. */
  const toWebsite = useCallback(() => {
    left.current = true;
    viewWebsite(STORY_CONTEXT);
  }, [viewWebsite]);

  // ---- The page behind follows the story shown. ---------------------------------------------------

  const viewGate = useCommand("storyView", STORY_CONTEXT);
  // A user key is the lowercased name: the account the person turned to, before its media came.
  const shownUser = reel?.user ?? ringOf.get(key)?.user ?? (key === params.key ? params.user : null) ?? (key.startsWith("highlight:") ? "" : key);
  useLayoutEffect(() => {
    if (!front || !key || !shownUser && !key.startsWith("highlight:")) return;
    return rememberStory({ ...params, key, user: shownUser, item: item?.id ?? "" },
      storyUrl(key, shownUser, item?.id));
  }, [front, key, shownUser, item?.id, params]);
  const hasReel = reel !== null;
  const hasReelRef = useRef(hasReel);
  hasReelRef.current = hasReel;
  /** Accounts whose story page was loaded as a full document once, when a same-document move brought no media. */
  const fullLoads = useRef(new Set<string>());
  useEffect(() => {
    if (!front || !key || closing || left.current) return;
    const context = hacklet.context(STORY_CONTEXT);
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      // The first story: the opener already sent the page behind to it.
      if (!item && key === params.key) return void viewGate(undefined).catch(() => {});
      const want = storyUrl(key, shownUser, key.startsWith("highlight:") ? undefined : item?.id);
      const here = context.state.url;
      let path = "";
      try { path = new URL(here).pathname.toLowerCase(); } catch { /* none */ }
      const same = item ? here.includes(`/${item.id}/`) : path.startsWith(`/stories/${shownUser.toLowerCase()}/`);
      if (key.startsWith("highlight:") ? !here.startsWith(want) : !same && shownUser) {
        void context.navigate(want, { mode: "replace", sameDocument: true }).then(() => viewGate(undefined), () => {});
        // Instagram's client may not ask for the new account's stories on a same-document move:
        // its story page, loaded once as a document, carries them embedded.
        if (!hasReelRef.current && !fullLoads.current.has(key)) {
          fallback = setTimeout(() => {
            if (hasReelRef.current || left.current) return;
            fullLoads.current.add(key);
            void context.navigate(want, { mode: "replace", sameDocument: false }).then(() => viewGate(undefined), () => {});
          }, FULL_LOAD_MS);
        }
      } else void viewGate(undefined).catch(() => {});
    }, 150);
    return () => { clearTimeout(timer); if (fallback) clearTimeout(fallback); };
  }, [front, key, item?.id, shownUser, closing, hacklet, viewGate, params.key]);

  // ---- Moving through the stories. ---------------------------------------------------------------

  const setItem = useCallback((reelKey: string, index: number) => setItems(kept => ({ ...kept, [reelKey]: index })), []);

  /** Turns the cube one account across (`way` 1 forward, -1 back), animated from `share` of the turn. */
  const turn = useCallback((way: 1 | -1, share = 0) => {
    const next = reelIndex + way;
    if (next < 0) return;
    if (next >= order.length) return close();
    turning.current = true;
    const ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : Math.round(TURN_MS * (1 - Math.abs(share)));
    placeFaces(cube.current, -way, ms);
    setTimeout(() => {
      turning.current = false;
      setReelIndex(next);
    }, ms);
  }, [close, order.length, reelIndex]);

  const forward = useCallback(() => {
    if (turning.current || closing) return;
    if (reel && itemIndex < reel.items.length - 1) setItem(reel.key, itemIndex + 1);
    else turn(1);
  }, [closing, itemIndex, reel, setItem, turn]);
  const backward = useCallback(() => {
    if (turning.current || closing) return;
    if (reel && itemIndex > 0) setItem(reel.key, itemIndex - 1);
    else if (reelIndex > 0) turn(-1);
    else if (reel) setItem(reel.key, 0);
  }, [closing, itemIndex, reel, reelIndex, setItem, turn]);

  // A new account's face sits square at once: the face that turned in is the one now shown.
  useLayoutEffect(() => { placeFaces(cube.current, 0, 0); }, [reelIndex]);

  // ---- Gestures on the card. -----------------------------------------------------------------------

  const drag = useRef<{
    id: number; x: number; y: number; t: number; axis: "x" | "y" | null; held: boolean;
    timer: number; width: number; height: number; last: number; lastT: number; speed: number;
  } | null>(null);
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current || closing || turning.current || (event.pointerType === "mouse" && event.button !== 0)) return;
    if ((event.target as Element).closest("button, input, textarea, a, .sv-bottom")) return;
    const box = cube.current?.getBoundingClientRect();
    const timer = window.setTimeout(() => {
      if (drag.current && !drag.current.axis) { drag.current.held = true; setHeld(true); }
    }, HOLD_MS);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp, axis: null, held: false, timer,
      width: box?.width || 1, height: box?.height || 1, last: 0, lastT: event.timeStamp, speed: 0 };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (!d.axis) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
      d.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      clearTimeout(d.timer);
      setDragging(true);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    const distance = d.axis === "x" ? dx : dy;
    const dt = event.timeStamp - d.lastT;
    if (dt > 0) d.speed = (distance - d.last) / dt;
    d.last = distance;
    d.lastT = event.timeStamp;
    if (d.axis === "x") {
      let share = dx / d.width;
      // No account that way: the cube gives a little and springs back.
      if ((share > 0 && reelIndex === 0) || (share < 0 && reelIndex === order.length - 1)) share *= 0.2;
      placeFaces(cube.current, Math.max(-1, Math.min(1, share)), 0);
    } else placeDismiss(frame.current, backdrop.current, Math.max(0, dy), d.height, 0);
  };
  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    clearTimeout(d.timer);
    const cancelled = event.type === "pointercancel";
    if (d.axis === "x") {
      const share = d.last / d.width;
      const way: 1 | -1 | 0 = cancelled ? 0 : (share < -TURN_SHARE || d.speed < -FLICK) && reelIndex < order.length - 1 ? 1
        : (share > TURN_SHARE || d.speed > FLICK) && reelIndex > 0 ? -1 : 0;
      if (way) turn(way, share);
      else placeFaces(cube.current, 0, 220);
      setDragging(false);
      setHeld(false);
      return;
    }
    if (d.axis === "y") {
      setDragging(false);
      setHeld(false);
      if (!cancelled && d.last > 0 && (d.last > d.height * CLOSE_SHARE || d.speed > CLOSE_FLICK)) return close();
      placeDismiss(frame.current, backdrop.current, 0, d.height, 220);
      // A swipe up opens the reply box, as on Instagram.
      if (!cancelled && d.last < -d.height * 0.12) root.current?.querySelector<HTMLInputElement>(".sv-reply input")?.focus();
      return;
    }
    if (d.held) { setHeld(false); return; }
    if (cancelled) return;
    const box = cube.current?.getBoundingClientRect();
    const x = event.clientX - (box?.left ?? 0);
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const backZone = rtl ? x > (box?.width ?? 0) * 2 / 3 : x < (box?.width ?? 0) / 3;
    if (backZone) backward();
    else forward();
  };

  // Keys, for a keyboard or a remote: arrows move, Escape closes, space pauses.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as Element | null)?.closest?.("input, textarea")) return;
      if (event.key === "ArrowRight") forward();
      else if (event.key === "ArrowLeft") backward();
      else if (event.key === "Escape") close();
      else if (event.key === " ") { event.preventDefault(); setHeld(value => !value); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [backward, close, forward]);

  const paused = held || dragging || typing || closing || !front;
  const faces = [-1, 0, 1].map(offset => ({ offset, key: order[reelIndex + offset] })).filter((face): face is { offset: number; key: string } => Boolean(face.key));
  const nameOf = (faceKey: string) => byKey.get(faceKey)?.user ?? ringOf.get(faceKey)?.user ?? (faceKey === params.key ? params.user : "") ?? "";

  return <div ref={root} className={held ? "sv held" : "sv"} role="dialog" aria-label={`Story by ${nameOf(key) || "an account"}`}>
    <div ref={backdrop} className="sv-backdrop" aria-hidden="true" />
    <div ref={frame} className="sv-frame">
      <div ref={cube} className="sv-cube" data-viewer-target={`story:${params.key ?? ""}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}>
        {faces.map(face => {
          const faceReel = byKey.get(face.key) ?? null;
          const active = face.offset === 0;
          return <Face key={face.key} offset={face.offset} reel={faceReel} index={itemOf(faceReel)} active={active} paused={!active || paused}
            name={nameOf(face.key)} avatar={faceReel?.avatar ?? ringOf.get(face.key)?.avatar ?? known.profile(nameOf(face.key))?.avatar ?? null}
            onEnd={forward} onClose={() => close()}
            missing={active && !faceReel && <ScreenState name="stories.media"
              feed={{ ...reels, items: [], complete: false }} loading={<RingSpinner light />} empty={null} onWebsite={toWebsite}>
              {null}
            </ScreenState>}
            nextItem={active ? (faceReel?.items[itemOf(faceReel) + 1] ?? byKey.get(order[reelIndex + 1] ?? "")?.items[0] ?? null) : null} />;
        })}
      </div>
      {item && reel && <ReplyBar key={`${reel.key}:${item.id}`} reel={reel} item={item} onTyping={setTyping} onWebsite={toWebsite} />}
    </div>
  </div>;
}

/**
 * Places the cube's faces for a turn of `share` (-1 shows the next account, 1 the one before),
 * moving in `ms`, or at once. Only transforms and opacity change, so the turn stays on the
 * compositor at 60 fps.
 */
function placeFaces(cube: HTMLElement | null, share: number, ms: number) {
  if (!cube) return;
  const width = cube.clientWidth;
  const rtl = getComputedStyle(cube).direction === "rtl" ? -1 : 1;
  for (const face of cube.querySelectorAll<HTMLElement>(":scope > .sv-face")) {
    const offset = Number(face.dataset.offset ?? 0);
    const angle = (offset * rtl + share) * 90;
    face.style.transition = ms ? `transform ${ms}ms ${EASE_OUT}` : "none";
    face.style.transformOrigin = `50% 50% ${-width / 2}px`;
    face.style.transform = `rotateY(${angle}deg)`;
    const shade = face.querySelector<HTMLElement>(".sv-shade");
    if (shade) {
      shade.style.transition = ms ? `opacity ${ms}ms ${EASE_OUT}` : "none";
      shade.style.opacity = String(Math.min(1, Math.abs(angle) / 90) * 0.6);
    }
  }
}

/** Moves the card down `distance` px of `height`, shrinking it as it goes and fading the backdrop. */
function placeDismiss(frame: HTMLElement | null, backdrop: HTMLElement | null, distance: number, height: number, ms: number) {
  if (!frame) return;
  const share = Math.min(1, distance / height);
  frame.style.transition = ms ? `transform ${ms}ms ${EASE_OUT}` : "none";
  frame.style.transform = distance ? `translateY(${distance}px) scale(${1 - share * 0.3})` : "";
  frame.style.borderRadius = distance ? "16px" : "";
  if (backdrop) {
    backdrop.style.transition = ms ? `opacity ${ms}ms linear` : "none";
    backdrop.style.opacity = distance ? String(Math.max(0, 1 - share * 1.6)) : "";
  }
}

/** One account's face of the cube: its progress bars, header and current story. */
function Face({ offset, reel, index, active, paused, name, avatar, missing, nextItem, onEnd, onClose }: {
  offset: number; reel: StoryReel | null; index: number; active: boolean; paused: boolean; name: string; avatar: string | null;
  missing: React.ReactNode; nextItem: StoryItem | null; onEnd(): void; onClose(): void;
}) {
  const item = reel?.items[index] ?? null;
  const fill = useRef<HTMLElement | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [readyId, setReadyId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const ready = item !== null && readyId === item.id;
  const last = reel?.items.at(-1)?.id;
  useEffect(() => {
    if (!reel || !last || !active) return;
    watched.latest(reel.key, last);
    if (ready && !paused && failedId !== last && item?.id === last) watched.mark(reel.key, last);
  }, [active, reel?.key, item?.id, last, ready, paused, failedId]);
  const setReady = () => { if (item) setReadyId(item.id); };
  const [buffering, setBuffering] = useState(false);
  const [audible, setAudible] = useState<string | null>(null);
  const muted = !item || audible !== item.id;
  useEffect(() => { setAudible(null); }, [active, item?.id]);
  const [attempt, retry] = useState(0);
  const failed = !!item && failedId === item.id;
  const hacklet = useHacklet();
  const fail = () => {
    if (!item) return;
    setReadyId(null);
    setFailedId(item.id);
    if (!attempt && active) hacklet.context(STORY_CONTEXT).resync();
  };
  useEffect(() => { setBuffering(false); }, [item?.id]);

  // The progress of the shown story: a picture by the clock, a video by its own time.
  const elapsed = useRef(0);
  useEffect(() => { elapsed.current = 0; if (fill.current) fill.current.style.transform = "scaleX(0)"; }, [item?.id, active]);
  const stopped = paused || !ready || buffering;
  useEffect(() => {
    if (!active || !item || stopped || item.kind === "video") return;
    const start = performance.now();
    const bar = fill.current;
    const remaining = Math.max(0, IMAGE_MS - elapsed.current);
    const animation = bar?.animate([
      { transform: "scaleX(" + elapsed.current / IMAGE_MS + ")" },
      { transform: "scaleX(1)" },
    ], { duration: remaining, fill: "forwards" });
    const timer = window.setTimeout(onEnd, remaining);
    return () => {
      clearTimeout(timer);
      animation?.cancel();
      elapsed.current = Math.min(IMAGE_MS, elapsed.current + performance.now() - start);
      if (bar) bar.style.transform = "scaleX(" + elapsed.current / IMAGE_MS + ")";
    };
  }, [active, item, stopped, onEnd]);

  // A replacement source can arrive after the item id. Start that player too.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (!active || paused || failed) { element.pause(); return; }
    let live = true;
    const start = () => {
      if (!live || !element.paused) return;
      claim(element);
      element.muted = muted;
      void element.play().catch(() => {
        if (!live || !element.paused) return;
        if (!muted) setAudible(null);
        else if (element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) fail();
      });
    };
    element.addEventListener("canplay", start, { once: true });
    start();
    return () => { live = false; element.removeEventListener("canplay", start); element.pause(); };
  }, [active, paused, muted, item?.id, item?.video, failed, attempt]);
  useEffect(() => {
    const element = video.current;
    return () => { if (element) release(element); };
  }, [item?.id, active, attempt, !!item?.video]);

  // The next story loads ahead: only its picture goes into the cache.
  useEffect(() => {
    if (!active || !nextItem?.src) return;
    const image = new Image();
    image.referrerPolicy = "no-referrer";
    image.decoding = "async";
    image.src = nextItem.src;
  }, [active, nextItem?.src]);

  const toggleSound = () => {
    if (!item || !video.current) return;
    video.current.muted = !muted;
    setAudible(muted ? item.id : null);
  };
  const ratio = item?.width && item.height ? item.width / item.height : 9 / 16;
  const fit = ratio > 0.5 && ratio < 0.62 ? "cover" : "contain";
  const title = reel?.title ?? name;

  return <section className="sv-face" data-offset={offset} aria-hidden={!active}>
    <div className="sv-card">
      {active && item?.kind === "video" && item.video
        ? <video ref={video} key={item.id + ":" + attempt} className={ready ? "sv-media in" : "sv-media"} src={item.video} poster={item.src ?? undefined} playsInline preload="auto"
          muted={muted} autoPlay={!paused && !failed} style={{ objectFit: fit }} onError={fail} onTimeUpdate={event => {
            const player = event.currentTarget;
            const length = Number.isFinite(player.duration) ? player.duration : item.duration;
            if (active && length && fill.current) fill.current.style.transform = "scaleX(" + Math.min(1, player.currentTime / length) + ")";
          }} onWaiting={() => setBuffering(true)} onPlaying={event => {
            if (!active || paused) return event.currentTarget.pause();
            claim(event.currentTarget);
            if (!ready) metric("story.play", { muted: event.currentTarget.muted });
            setReady();
            setBuffering(false);
          }}
          onEnded={() => active && onEnd()} aria-label={item.alt || "Video"} />
        : item?.src
          ? <img key={item.id + ":" + attempt} className={ready ? "sv-media in" : "sv-media"} src={item.src} alt={item.alt} decoding="async" referrerPolicy="no-referrer"
            style={{ objectFit: fit }} ref={element => { if (element?.complete && element.naturalWidth > 0 && !ready) setReady(); }}
            onLoad={setReady} onError={fail} />
          : null}
      {active && failed && <div className="sv-wait"><button type="button" className="secondary" onClick={() => {
        setFailedId(null);
        retry(value => value + 1);
      }}>Story unavailable · Retry</button></div>}
      {active && !failed && (!item || !ready || buffering) && <div className="sv-wait">{item ? <RingSpinner light /> : <>
        <Avatar src={avatar} size={72} name={name} />
        {missing}
      </>}</div>}
      <div className="sv-shade" aria-hidden="true" />
      <div className="sv-top">
        <div className="sv-bars" aria-hidden="true">
          {(reel?.items ?? [null]).map((entry, at) => <span key={entry?.id ?? at} className={at < index ? "sv-bar done" : "sv-bar"}>
            <i ref={at === index ? (element => { fill.current = element; }) : undefined} />
          </span>)}
        </div>
        <div className="sv-head">
          <Avatar src={avatar} size={36} name={name} />
          <span className="sv-name">{title}</span>
          {item && <span className="sv-time">{since(item.taken)}</span>}
          <span className="sv-spacer" />
          {item?.kind === "video" && <button type="button" className="sv-icon" aria-label={muted ? "Turn sound on" : "Turn sound off"} onClick={toggleSound}>
            <SoundIcon on={!muted} />
          </button>}
          <button type="button" className="sv-icon" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
        </div>
      </div>
      {active && <button type="button" className="sv-next" aria-label="Next story" onClick={() => onEnd()} />}
    </div>
  </section>;
}

function SoundIcon({ on }: { on: boolean }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={on ? "M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" : "M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6"} /></svg>;
}

/**
 * The reply box under the story, with a heart. Focus pauses the story and shows Instagram's quick
 * reactions, three by two; a reaction sends at once. Both go through the website's own reply box
 * and heart on the same story. Failed replies stay here.
 */
function ReplyBar({ reel, item, onTyping, onWebsite }: { reel: StoryReel; item: StoryItem; onTyping(on: boolean): void; onWebsite(): void }) {
  const hacklet = useHacklet();
  const { actions } = useData();
  const state = useSyncExternalStore(actions.version.subscribe, () => actions.shown("story.like", item.id));
  const [canReply, setCanReply] = useState(false);
  const [initial, setInitial] = useState(item.liked);
  const liked = state?.on ?? initial ?? false;
  const [retry, setRetry] = useState<string | null>(null);
  useEffect(() => {
    if (reel.key.startsWith("highlight:")) return;
    let live = true;
    const page = hacklet.context(STORY_CONTEXT);
    const read = () => {
      if (!live || !page.state.url?.includes("/" + item.id + "/")) return;
      void page.command<{ liked: boolean | null; reply: boolean }>("story.heart", { item: item.id }, { deadlineMs: 1000 }).then(result => {
        if (!live || !page.state.url?.includes("/" + item.id + "/") || !result.value) return;
        setCanReply(result.value.reply);
        if (typeof result.value.liked === "boolean") setInitial(result.value.liked);
      }).catch(() => {});
    };
    const timers = [300, 1000, 2400].map(ms => setTimeout(read, ms));
    return () => { live = false; timers.forEach(clearTimeout); };
  }, [hacklet, item.id, reel.key]);
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const [pop, setPop] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const inputId = "story-message-" + useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => onTyping(false), [onTyping]);
  const own = reel.key.startsWith("highlight:") ? null : item.id;

  /** The page behind shows this story before the website's control is used. */
  const url = storyUrl(reel.key, reel.user, item.id);
  const prepare = async () => {
    const context = hacklet.context(STORY_CONTEXT);
    if (!input.current?.isConnected) return false as const;
    if (!sameStory(context.state.url, url)) await context.navigate(url, { mode: "replace", sameDocument: true });
    return "here" as const;
  };
  const visibleNow = useRef(false);
  const front = useVisibleScreen();
  useLayoutEffect(() => {
    visibleNow.current = front;
    return () => { visibleNow.current = false; };
  }, [front]);
  const reloaded = useRef(false);
  const prepareHeart = async () => {
    const turn = epoch;
    const page = hacklet.context(STORY_CONTEXT);
    const live = () => turn === epoch && visibleNow.current && sameStory(page.state.url, url);
    const start = performance.now();
    type Heart = ReturnType<typeof import("./page").storyHeart> & { accountMatch: boolean };
    let loaded = false;
    for (let probe = 0; probe < 2 && live(); probe++) {
      const result = await page.command<Heart>("story.heart", { item: item.id, account: owner }, { deadlineMs: 1200 });
      const found = result.value;
      metric("story.lookup", { probe, reason: found?.reason ?? result.outcome, controls: found?.controls,
        accountMatch: found?.accountMatch, reply: found?.reply });
      if (!live() || !found || result.outcome !== "done") break;
      setCanReply(found.reply);
      if (typeof found.liked === "boolean" && found.accountMatch) {
        setInitial(found.liked);
        metric("story.target", { ready: true, loaded, ms: Math.round(performance.now() - start) });
        return "here" as const;
      }
      if (probe || found.reason === "dialog" || found.reason === "ambiguous") break;
      if (found.gate) {
        await page.command("storyView", {}, { deadlineMs: 3000 });
      } else if (found.reason === "viewer" && !reloaded.current) {
        // A history move can leave the entire Home document at a story URL.
        // One full visit, then one read. Never navigate after dispatch.
        reloaded.current = loaded = true;
        const generation = page.state.generation;
        await page.navigate(url, { mode: "replace", sameDocument: false });
        await new Promise<void>(resolve => {
          const finish = () => { clearTimeout(timer); off(); resolve(); };
          const check = () => {
            if (!live() || page.state.generation !== generation && page.state.bound && !page.state.loading) finish();
          };
          const timer = setTimeout(finish, 5000);
          const off = page.subscribe(check);
          check();
        });
        if (!live() || page.state.generation === generation) break;
        await page.command("storyView", {}, { deadlineMs: 3000 });
      } else await new Promise(resolve => setTimeout(resolve, 350));
    }
    metric("story.target", { ready: false, loaded, routeMatch: live(), ms: Math.round(performance.now() - start) });
    return false;
  };
  const onLike = () => {
    if (!own) return onWebsite();
    if (state?.phase === "pending") return;
    setPop(value => value + 1);
    onTyping(true);
    setNote("Updating like…");
    void actions.write({ action: "story.like", context: STORY_CONTEXT, target: own, storyUrl: url, on: !liked, prepare: prepareHeart }).then(outcome => {
      if (!visibleNow.current) return;
      onTyping(input.current?.matches(":focus") ?? false);
      // The shared notice survives automatic advancement to the next item.
      setNote(null);
    });
  };
  const send = async (message: string) => {
    const body = message.trim();
    if (!canReply || !body || sending) return;
    if (!own) return onWebsite();
    setSending(true);
    setRetry(null);
    onTyping(true);
    const { outcome } = await actions.text({ action: "story.reply", context: STORY_CONTEXT, target: own, storyUrl: url, text: body, prepare });
    setSending(false);
    if (outcome === "ok") {
      setText(value => value.trim() === body ? "" : value);
      setNote("Sent");
      input.current?.blur();
      onTyping(false);
      setTimeout(() => setNote(null), 3000);
    } else if (outcome === "failed") {
      setRetry(body);
      setNote("Couldn't send.");
    } else {
      setNote(outcome === "blocked" ? BLOCKED : outcome === "unknown" ? "Check the story before sending again." : "Nothing sent.");
      onTyping(!!input.current?.matches(":focus"));
    }
  };

  const typing = (on: boolean) => {
    setFocused(on);
    onTyping(on || sending || !!retry);
  };

  return <div className={focused ? "sv-bottom typing" : "sv-bottom"}>
    {canReply && focused && <div className="sv-reactions" role="group" aria-label="Quick reactions">
      {REACTIONS.map(emoji => <button key={emoji} type="button" className="sv-reaction" disabled={sending}
        onPointerDown={event => event.preventDefault()} onClick={() => void send(emoji)}>{emoji}</button>)}
    </div>}
    {note && <p className="sv-note" role="status">{note} {retry && <>
      <button type="button" className="link" onClick={() => void send(retry)}>Retry</button>
      <button type="button" className="link" onClick={() => { setNote(null); setRetry(null); onTyping(focused); }}>Dismiss</button>
    </>}</p>}
    <form className="sv-reply" onSubmit={event => { event.preventDefault(); void send(text); }}>
      {canReply && <><label className="sr-only" id={inputId + "-label"} htmlFor={inputId}>Send message to {reel.user}</label>
      <input id={inputId} name="story-message" aria-labelledby={inputId + "-label"} ref={input} value={text} onChange={event => setText(event.target.value)} placeholder="Send message" aria-label={`Send message to ${reel.user}`}
        enterKeyHint="send" maxLength={1000} onFocus={() => typing(true)} onBlur={() => typing(false)} /></>}
      {canReply && text.trim()
        ? <button type="submit" className="sv-send" disabled={sending}>Send</button>
        : <button type="button" className={liked ? "sv-icon sv-like liked" : "sv-icon sv-like"} aria-label={liked ? "Unlike story" : "Like story"} data-unconfirmed={state?.phase === "unknown" || undefined} aria-pressed={liked}
          onClick={() => void onLike()}><span className="sr-only">{liked ? "Unlike story" : "Like story"}</span><span key={pop} className={pop ? "bounce" : undefined}><Icon name="heart" filled={liked} /></span></button>}
    </form>
  </div>;
}
