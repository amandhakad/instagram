/**
 * The Reels pager (decision-0021): Instagram's reels, one full screen each, paged vertically as the
 * app pages them. The finger moves the track 1:1 (`transform` only); a release past 30% of the page
 * or a fling commits, and the track settles in 220 ms with the app's easing. The ends rubber-band.
 *
 * Three slots are mounted. Only the settled slot mounts a player. Instagram's hidden page serves the rows and is never shown.
 */
import { elapsed, measuring, metric } from "../data/metrics.ts";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { useHacklet, useRouterActions, useScreen, useStore } from "hacklet/sdk/react";
import { chooseTab } from "../tabs";
import { profileUrl } from "../model.ts";
import type { ReelView } from "../shared/reels.ts";
import type { AudioInfo } from "../shared/music.ts";
import { ScreenState } from "../components/state";
import { Avatar, Icon, RichText, Verified } from "../components/ui.tsx";
import { SongRow } from "../music/song-row.tsx";
import { useMusic } from "../music/install.ts";
import { CommentsSheet } from "../comments/sheet.tsx";
import { useData, useVisibleScreen } from "../ui/data.ts";
import { claim, posterOf, useReleased } from "../ui/video.ts";
import { asReel, moved, short, useReelRows, useReelWrite, videoOf, writeReel } from "./data.ts";
import {
  alignPlayer, comments as sessionComments, ensureComments, ensureReel, lastReelsOverlay, markLeaving, noteOpened, notices, pagerParams, paramsOf, placeOf, playback, rememberAudio, setPlace,
  type PagerParams,
} from "./session.ts";
import { MoreSheet, ShareSheet, loadPrefs, prefs } from "./sheets.tsx";
import { useReelPaging } from "./paging.tsx";
import { BottomSheet } from "../music/bottom-sheet.tsx";
import "./reels.css";

const SETTLE_MS = 220;
const EASE = "cubic-bezier(.2,.9,.1,1)";
const COMMIT = 0.3;
const FLING = 1; // px per ms, about 1000 dp/s
const RUBBER = 0.35;
const SLOP = 8;
const DOUBLE_MS = 280;
const HOLD_MS = 450;
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Heart { id: number; x: number; y: number; tilt: number }

export function ReelsScreen() {
  const { actions, refresh } = useData();
  const screen = useScreen();
  const raw = screen?.params;
  const params = useMemo(() => paramsOf(raw), [raw?.source, raw?.key, raw?.code, raw?.context]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { noteOpened(params.context); }, [params.context]);
  const active = useVisibleScreen();
  const hacklet = useHacklet();
  const { navigate, back } = useRouterActions();
  const music = useMusic();
  const { rows, complete, snapshot } = useReelRows(params);

  const [code, setCode] = useState<string | null>(() => (params.source === "code" ? params.code ?? null : placeOf(params) ?? params.code ?? null));
  const found = rows.findIndex(reel => reel.code === code);
  const index = found >= 0 ? found : 0;
  const reel = rows[index];
  useEffect(() => { if (reel && reel.code !== code) setCode(reel.code); }, [reel, code]);
  useEffect(() => { if (reel) setPlace(params, reel.code); }, [reel, params]);

  const [wantsNext, setWantsNext] = useState(false);
  const alignedCode = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!active || params.source !== "tab" || !reel) return;
    const previous = rowsRef.current.findIndex(item => item.code === alignedCode.current);
    const advance = previous === -1 ? 0 : Math.sign(indexRef.current - previous);
    alignedCode.current = reel.code;
    return alignPlayer(params.context, reel.code, advance);
  }, [active, params, reel?.code]);

  const [fullscreen, setFullscreen] = useState(false);
  const changeFullscreen = useCallback((on: boolean) => {
    setFullscreen(on);
    if (measuring()) metric("reels.fullscreen", { on });
  }, []);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(playback.muted);
  const [rate, setRate] = useState(playback.rate);
  const [captions, setCaptions] = useState(playback.captions);
  const [headerHidden, setHeaderHidden] = useState(false);
  const [sheet, setSheet] = useState<null | "comments" | "share" | "more" | "unfollow">(null);
  const [unfollow, setUnfollow] = useState<{ user: string; confirm: () => void } | null>(null);
  const [hearts, setHearts] = useState<Heart[]>([]);
  const [autoScroll, setAutoScroll] = useState(prefs.autoScroll);
  useEffect(() => { void loadPrefs(hacklet).then(value => setAutoScroll(value.autoScroll)); }, [hacklet]);
  useEffect(() => { playback.muted = muted; }, [muted]);
  useEffect(() => { playback.rate = rate; }, [rate]);
  useEffect(() => { playback.captions = captions; }, [captions]);

  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const viewportHeight = useRef(0);
  useLayoutEffect(() => {
    const box = viewport.current;
    if (!box || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(([entry]) => { viewportHeight.current = entry.contentRect.height; });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const indexRef = useRef(index);
  indexRef.current = index;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // ---- Paging ---------------------------------------------------------------------------------

  const moving = useRef(false);
  const settleTimer = useRef(0);
  const dragFrame = useRef(0);
  const dragOffset = useRef(0);
  const paint = (px: number, ms = 0) => {
    const element = track.current;
    if (!element) return;
    element.style.transition = ms ? `transform ${ms}ms ${EASE}` : "none";
    element.style.transform = px || ms ? `translate3d(0, ${px}px, 0)` : "none";
  };

  /** Settles the track one page up (+1), down (-1) or back (0), then shows that reel. */
  const settle = useCallback((step: -1 | 0 | 1, ms = SETTLE_MS) => {
    cancelAnimationFrame(dragFrame.current);
    dragFrame.current = 0;
    const element = track.current;
    const height = viewportHeight.current || viewport.current?.clientHeight || window.innerHeight;
    const to = rowsRef.current[indexRef.current + step];
    if (!element) return;
    if (step !== 0 && !to) step = 0;
    const done = () => {
      moving.current = false;
      if (step !== 0 && to) {
        setCode(to.code);
        setPaused(false);
        setHeaderHidden(step > 0);
      }
    };
    if (reducedMotion() || ms === 0) { paint(-step * height); done(); return; }
    moving.current = true;
    paint(-step * height, ms);
    let finished = false;
    const finish = (event?: TransitionEvent) => {
      if (finished || event && (event.target !== element || event.propertyName !== "transform")) return;
      finished = true;
      clearTimeout(settleTimer.current);
      element.removeEventListener("transitionend", finish);
      done();
    };
    element.addEventListener("transitionend", finish);
    clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(finish, ms + 80);
  }, []);

  // The new reel's slot is at 0 in the same commit the track returns to 0: nothing jumps. A row put
  // before the shown reel while a finger is down moves the index but not the reel: the drag stays.
  useLayoutEffect(() => { if (!gesture.current?.dragging) paint(0); }, [index]);

  const go = useCallback((step: -1 | 1) => { if (!moving.current) settle(step); }, [settle]);

  // ---- Gestures -------------------------------------------------------------------------------

  const gesture = useRef<{ id: number; x: number; y: number; at: number; dragging: boolean; held: boolean; samples: { y: number; at: number }[] } | null>(null);
  const holdTimer = useRef(0);
  const lastTap = useRef<{ x: number; y: number; at: number; paused: boolean; code: string } | null>(null);

  const like = useCallback((x: number, y: number) => {
    const shown = rowsRef.current[indexRef.current];
    if (!shown) return;
    const id = Date.now() + Math.random();
    setHearts(list => [...list.slice(-3), { id, x, y, tilt: Math.round(Math.random() * 40 - 20) }]);
    setTimeout(() => setHearts(list => list.filter(heart => heart.id !== id)), 900);
    // A double tap only likes, never unlikes, as in the app.
    if (!(actions.shown("like", shown.code)?.on ?? shown.liked)) writeReel({ action: "like", target: shown.code, id: shown.id, on: true, code: shown.code, context: params.context });
  }, [actions, params.context]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || sheet || (event.pointerType === "mouse" && event.button !== 0)) return;
    if ((event.target as Element).closest("button, a, input, [role=button], [data-own-gesture]")) return;
    if (moving.current) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), dragging: false, held: false, samples: [{ y: event.clientY, at: performance.now() }] };
    clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => {
      const current = gesture.current;
      if (!current || current.dragging) return;
      current.held = true;
      lastTap.current = null;
      setSheet("more");
    }, HOLD_MS);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId || current.held) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.dragging) {
      if (Math.abs(dy) < SLOP || Math.abs(dy) < Math.abs(dx)) {
        if (Math.hypot(dx, dy) > SLOP) clearTimeout(holdTimer.current);
        return;
      }
      current.dragging = true;
      clearTimeout(holdTimer.current);
      lastTap.current = null;
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* the pointer already left */ }
    }
    const now = performance.now();
    current.samples.push({ y: event.clientY, at: now });
    if (current.samples.length > 6) current.samples.shift();
    const atEnd = (dy < 0 && !rowsRef.current[indexRef.current + 1]) || (dy > 0 && indexRef.current === 0);
    dragOffset.current = atEnd ? dy * RUBBER : dy;
    if (!dragFrame.current) dragFrame.current = requestAnimationFrame(() => {
      dragFrame.current = 0;
      paint(dragOffset.current);
    });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    gesture.current = null;
    clearTimeout(holdTimer.current);
    if (current.held) return;
    const dy = event.clientY - current.y;
    if (current.dragging) {
      const height = viewportHeight.current || viewport.current?.clientHeight || window.innerHeight;
      const first = current.samples[0]!;
      const span = Math.max(1, performance.now() - first.at);
      const velocity = (event.clientY - first.y) / span;
      const step: -1 | 0 | 1 = dy < -height * COMMIT || velocity < -FLING ? 1 : dy > height * COMMIT || velocity > FLING ? -1 : 0;
      if (step === 1) setWantsNext(true);
      settle(step);
      return;
    }
    if (performance.now() - current.at > HOLD_MS) return;
    const x = event.clientX;
    const y = event.clientY;
    const last = lastTap.current;
    if (!reel || Math.hypot(x - current.x, dy) > SLOP) return;
    if (last?.code === reel.code && performance.now() - last.at < DOUBLE_MS && Math.hypot(x - last.x, y - last.y) < 48) {
      lastTap.current = null;
      setPaused(last.paused);
      const box = viewport.current?.getBoundingClientRect();
      like(x - (box?.left ?? 0), y - (box?.top ?? 0));
      return;
    }
    lastTap.current = { x, y, at: performance.now(), paused, code: reel.code };
    setPaused(!paused);
  };

  const onPointerCancel = () => {
    const current = gesture.current;
    gesture.current = null;
    clearTimeout(holdTimer.current);
    if (current?.dragging) settle(0);
  };

  useEffect(() => () => { clearTimeout(holdTimer.current); clearTimeout(settleTimer.current); cancelAnimationFrame(dragFrame.current); }, []);

  // ---- More reels -----------------------------------------------------------------------------

  // Leave an individual link on its own page until that page supplies its video.
  const near = (wantsNext || autoScroll) && rows.length - index <= (params.source === "tab" ? 6 : 4) &&
    (params.source !== "code" || !!videoOf(rows[0]));
  const more = useReelPaging(params, rows, complete, active && !sheet && near);
  const atEnd = rows.length > 0 && index === rows.length - 1;

  useEffect(() => {
    if (!active || params.source !== "tab") return;
    const reselect = () => {
      if (indexRef.current > 0) setCode(rowsRef.current[0].code);
      else void refresh.run(params.context, "tab");
    };
    window.addEventListener("instagram.reselectReels", reselect);
    return () => window.removeEventListener("instagram.reselectReels", reselect);
  }, [active, params.source, params.context, refresh]);

  // ---- Back -----------------------------------------------------------------------------------

  const close = useCallback(() => {
    if (lastReelsOverlay()) markLeaving(params.context);
    if (params.source === "tab") {
      chooseTab("home");
    } else back();
  }, [params.source, params.context, back]);

  // The music sheet takes Back while it is open, even when this pager mounted again after it opened
  // (the newest Back handler runs first).
  const musicOpen = useStore(music).audio !== null;
  useEffect(() => {
    if (!active || sheet || musicOpen) return;
    return hacklet.onBack(() => {
      if (fullscreen) { changeFullscreen(false); return true; }
      if (params.source === "tab") { close(); return true; }
      if (lastReelsOverlay()) markLeaving(params.context);
      return false;
    });
  }, [active, sheet, musicOpen, hacklet, params.source, close, fullscreen, changeFullscreen]);

  // ---- Chrome actions -------------------------------------------------------------------------

  const openAudio = useCallback((audio: AudioInfo) => {
    if (audio.audioId) {
      rememberAudio(audio.audioId, audio);
      navigate({ screen: "audio", params: { id: audio.audioId, ...(params.context !== "primary" ? { context: params.context } : {}) } });
    } else music.open(audio);
  }, [music, navigate, params.context]);

  const openProfile = useCallback((user: string) => navigate({ url: profileUrl(user), context: params.context, mode: "push" }), [navigate, params.context]);
  // Autoplay with sound refused: the reel plays muted and the sound control says so.
  const autoMuted = useCallback(() => setMuted(true), []);
  // The pager only follows; unfollowing asks first, as Instagram's app does.
  const askUnfollow = useCallback((user: string, confirm: () => void) => { setUnfollow({ user, confirm }); setSheet("unfollow"); }, []);

  const notice = useSyncExternalStore(notices.subscribe, notices.getSnapshot, notices.getSnapshot);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!notice || Date.now() - notice.at > 3000) return;
    setToast(notice.text);
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [notice]);

  const playing = active && !paused && !musicOpen && (!sheet || sheet === "comments");
  // Auto scroll waits while a sheet is open: the comments or share sheet belongs to this reel.
  const onEnded = useCallback(() => {
    const advance = autoScroll && sheet === null;
    if (!advance || !rowsRef.current[indexRef.current + 1]) return false;
    go(1);
    return true;
  }, [autoScroll, sheet, go]);

  // Keep pending rows through close, without subscribing to two feeds on every swipe.
  const [commentsFor, setCommentsFor] = useState<string>();
  const openComments = useCallback(() => {
    setCommentsFor(rowsRef.current[indexRef.current]?.code);
    setSheet("comments");
  }, []);
  const openShare = useCallback(() => setSheet("share"), []);
  const openMore = useCallback(() => setSheet("more"), []);
  const slots: number[] = [];
  for (let i = index - 1; i <= index + 1; i++) if (i >= 0 && i < rows.length) slots.push(i);

  const title = params.source === "tab";
  return <div className={fullscreen ? "rl-screen music-dark rl-full" : "rl-screen music-dark"} aria-roledescription="Reels">
    <div ref={viewport} className={sheet === "comments" ? "rl-viewport shrunk" : "rl-viewport"}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
      onContextMenu={event => event.preventDefault()}>
      <div ref={track} className="rl-track">
        <ScreenState name="reels" feed={snapshot} seeded={rows.length > 0}
          loading={<div className="rl-empty" role="status" aria-label="Loading reels"><span className="rl-spinner" /></div>}
          empty={<div className="rl-empty">No reels yet</div>}>
          {slots.map(i => <Slot key={rows[i]!.code} reel={rows[i]!} offset={i - index}
            playing={playing && i === index} current={active && i === index} muted={muted} rate={rate} captions={captions} context={params.context}
            footer={i === index && atEnd && !sheet && !fullscreen && (complete
              ? <span className="rl-more" role="status">No more reels right now</span>
              : more.footer)}
            onEnded={onEnded} onComments={openComments} onShare={openShare} onMore={openMore}
            onAudio={openAudio} onProfile={openProfile} onAutoMuted={autoMuted} onUnfollow={askUnfollow} />)}
        </ScreenState>
      </div>
      {paused && sheet !== "more" && <span className="rl-play" aria-hidden="true"><Icon name="play" filled /></span>}
      {hearts.map(heart => <span key={heart.id} className="rl-heart" style={{ left: heart.x, top: heart.y, ["--tilt" as string]: `${heart.tilt}deg` }} aria-hidden="true">
        <svg viewBox="0 0 24 24"><defs><linearGradient id={`rlg${heart.id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff3d7f" /><stop offset="1" stopColor="#ff8a3d" /></linearGradient></defs>
          <path fill={`url(#rlg${heart.id})`} d="M12 21s-8.5-5.2-8.5-11.6A4.9 4.9 0 0 1 12 6.3a4.9 4.9 0 0 1 8.5 3.1C20.5 15.8 12 21 12 21z" /></svg>
      </span>)}
    </div>

    {fullscreen && <button type="button" className="rl-icon rl-exit" aria-label="Exit fullscreen" onClick={() => changeFullscreen(false)}><Icon name="close" /></button>}
    <header inert={headerHidden} className={headerHidden ? "rl-header hidden" : "rl-header"}>
      {title ? <h1>Reels</h1> : <button type="button" className="rl-icon" aria-label="Back" onClick={close}><span className="sr-only">Back</span><Icon name="left" /></button>}
      <span className="rl-grow" />
      <button type="button" className="rl-icon" aria-label={muted ? "Turn sound on" : "Turn sound off"} aria-pressed={!muted} onClick={() => setMuted(value => !value)}>
        <span className="sr-only">{muted ? "Turn sound on" : "Turn sound off"}</span>
        <SoundIcon muted={muted} />
      </button>
    </header>

    {toast && <div className="rl-toast" role="status">{toast}</div>}

    {reel && commentsFor === reel.code && <CommentsSheet key={reel.code} code={reel.code} context={params.context} open={sheet === "comments"} onClose={() => setSheet(null)} tone="dark"
      prepare={() => ensureComments(params.context, reel.code)} mediaId={reel.id ?? null} count={reel.commentCount}
      onPosted={() => sessionComments.add(reel.code)}
      onProfile={user => { setSheet(null); openProfile(user); }} />}
    {reel && <ShareSheet reel={reel} open={sheet === "share"} onClose={() => setSheet(null)} context={params.context} />}
    <BottomSheet open={sheet === "unfollow"} onClose={() => setSheet(null)} label={`Unfollow ${unfollow?.user ?? ""}?`} tone="dark" low={0.26} high={0.3} className="rl-sheet"
      header={<h2 className="rl-sheet-title">Unfollow {unfollow?.user}?</h2>}>
      <div className="rl-options">
        <button type="button" className="rl-option danger" onClick={() => { unfollow?.confirm(); setSheet(null); }}><span>Unfollow</span></button>
        <button type="button" className="rl-option" onClick={() => setSheet(null)}><span>Cancel</span></button>
      </div>
    </BottomSheet>
    {reel && <MoreSheet reel={reel} context={params.context} confirm={askUnfollow} open={sheet === "more"} onClose={() => setSheet(null)} rate={rate} onRate={setRate} autoScroll={autoScroll}
      onAutoScroll={value => setAutoScroll(value)} captions={reel.captions ? captions : null} onCaptions={setCaptions} onFullscreen={() => changeFullscreen(true)} />}
  </div>;
}

function SoundIcon({ muted }: { muted: boolean }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="icon">
    <path d="M4 9h4l5-4v14l-5-4H4z" />
    {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" />}
  </svg>;
}

// ---- A reel ---------------------------------------------------------------------------------

interface SlotProps {
  reel: ReelView;
  offset: number;
  footer: React.ReactNode;
  playing: boolean;
  current: boolean;
  muted: boolean;
  rate: number;
  captions: boolean;
  context: string;
  onEnded: () => boolean;
  onComments: () => void;
  onShare: () => void;
  onMore: () => void;
  onAudio: (audio: AudioInfo) => void;
  onProfile: (user: string) => void;
  onAutoMuted: () => void;
  onUnfollow: (user: string, confirm: () => void) => void;
}

const Slot = memo(function Slot(props: SlotProps) {
  const { reel, offset, current } = props;
  return <section className="rl-slot" style={{ transform: offset ? `translate3d(0, ${offset * 100}%, 0)` : "none" }}
    aria-hidden={current ? undefined : true} inert={current ? undefined : true} aria-label={`Reel by ${reel.user || "Instagram"}`}>
    {current ? <ReelVideo {...props} /> : <img className="rl-poster" src={posterOf(reel.poster ?? reel.images[0]?.src)} alt="" referrerPolicy="no-referrer" decoding="async" />}
    <div className="rl-shade" aria-hidden="true" />
    {current && <Chrome {...props} />}
  </section>;
});

function ReelVideo({ reel, playing, current, muted, rate, captions, context, onEnded, onAutoMuted }: SlotProps) {
  const { known } = useData();
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const [waiting, setWaiting] = useState(false);
  const [fit, setFit] = useState<"cover" | "contain">("cover");
  // Instagram's media links expire: a video that fails shows its poster and Try again, which asks
  // the page for the reel again and takes its new link.
  const [broken, setBroken] = useState<"no" | "yes" | "retrying">("no");
  const [fresh, setFresh] = useState<string | null>(null);
  useReleased(video);
  const src = fresh ?? videoOf(reel);
  const started = useRef(0);
  const retries = useRef(0);
  const settled = useRef(0);
  const prepared = useRef(false);
  useLayoutEffect(() => {
    settled.current = current && playing && measuring() ? performance.now() : 0;
    if (settled.current) prepared.current = (video.current?.readyState ?? 0) >= HTMLMediaElement.HAVE_METADATA;
  }, [current, playing, src]);
  useLayoutEffect(() => { if (measuring() && src) started.current = performance.now(); }, [src]);
  const media = (ok: boolean) => {
    if (!started.current) return;
    metric("media", { kind: "reel", ms: elapsed(started.current), ok, retry: retries.current });
    started.current = 0;
  };
  const retry = () => {
    if (measuring()) { retries.current++; started.current = performance.now(); }
    setBroken("retrying");
    void ensureReel(context, reel.code).then(() => {
      const post = known.post(reel.code);
      const next = post ? videoOf(asReel(post)) : null;
      setBroken("no");
      if (next && next !== src) setFresh(next);
      else video.current?.load();
    });
  };
  const poster = posterOf(reel.poster ?? reel.images[0]?.src);

  useEffect(() => { if (video.current) video.current.muted = muted; }, [muted]);
  useEffect(() => { if (video.current) video.current.playbackRate = rate; }, [rate, src]);

  useEffect(() => {
    const element = video.current;
    if (!element || !src) return;
    if (!playing) {
      element.pause();
      return;
    }
    claim(element);
    element.muted = playback.muted;
    element.playbackRate = playback.rate;
    let live = true;
    // Autoplay with sound may be refused: play muted, as the app does before a tap.
    element.play().catch(() => {
      if (!live) return;
      element.muted = true;
      onAutoMuted();
      element.play().catch(() => undefined);
    });
    return () => { live = false; element.pause(); };
  }, [playing, current, src, onAutoMuted]);

  // Let the media clock update progress without a JS callback for every decoded frame.
  useEffect(() => {
    const element = video.current;
    if (!element || !current || !playing || waiting) return;
    const paint = () => {
      if (bar.current && element.duration > 0) bar.current.style.transform = "scaleX(" + Math.min(1, element.currentTime / element.duration) + ")";
    };
    paint();
    element.addEventListener("timeupdate", paint);
    return () => element.removeEventListener("timeupdate", paint);
  }, [current, playing, waiting, src]);

  // A video whose shape is far from the screen's (a horizontal one, or any in landscape) is
  // letterboxed rather than cropped.
  const measure = useCallback(() => {
    const element = video.current;
    if (!element || !element.videoWidth || !element.videoHeight) return;
    const box = element.parentElement;
    const ratio = element.videoWidth / element.videoHeight;
    const boxRatio = box && box.clientHeight ? box.clientWidth / box.clientHeight : 9 / 16;
    setFit(Math.abs(Math.log(ratio / boxRatio)) > Math.log(1.25) ? "contain" : "cover");
  }, []);
  useEffect(() => {
    const box = video.current?.parentElement;
    if (!box || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [measure]);

  return <>
    <video ref={video} className={`rl-video ${fit}`} src={src ?? undefined} poster={poster} playsInline loop={false} preload={playing ? "auto" : "none"}
      muted={muted} crossOrigin={captions && reel.captions ? "anonymous" : undefined} disablePictureInPicture
      onLoadedData={() => media(true)}
      onError={() => { media(false); setBroken(value => (value === "retrying" ? value : "yes")); }}
      onLoadedMetadata={measure} onWaiting={() => setWaiting(true)} onCanPlay={() => setWaiting(false)}
      onPlaying={event => {
        const element = event.currentTarget;
        if (!playing) { element.pause(); return; }
        setWaiting(false);
        if (settled.current) metric("reels.play", { ms: elapsed(settled.current), prepared: prepared.current,
          width: element.videoWidth, height: element.videoHeight,
          players: document.querySelectorAll(".rl-slot video").length,
          playing: [...document.querySelectorAll("video")].filter(item => !item.paused).length });
        settled.current = 0;
      }}
      onEnded={event => { if (playing && !onEnded()) { const element = event.currentTarget; element.currentTime = 0; void element.play().catch(() => undefined); } }}>
      {captions && reel.captions && <track kind="captions" src={reel.captions} default />}
    </video>
    {broken === "yes" ? <button type="button" className="rl-retry" onClick={retry}>This reel didn't load. Try again</button>
      : current && (broken === "retrying" || (waiting && playing)) && <span className="rl-spinner rl-waiting" role="status" aria-label="Loading" />}
    <span className="rl-progress" aria-hidden="true"><span ref={bar} /></span>
  </>;
}

function Chrome({ reel, context, current, footer, onComments, onShare, onMore, onAudio, onProfile, onUnfollow }: SlotProps) {
  const data = useData();
  const session = useStore(data.session).value;
  const me = session ? session.user.toLowerCase() : null;
  const like = useReelWrite("like", reel.code, reel.id, reel.liked, reel.code, context);
  const save = useReelWrite("save", reel.code, reel.id, reel.saved, reel.code, context);
  const follow = useReelWrite("follow", reel.user.toLowerCase() || "-", null, reel.following ?? false, reel.code, context);
  const [bounce, setBounce] = useState(0);
  const [open, setOpen] = useState(false);
  const own = !!me && reel.user.toLowerCase() === me;
  // Follow shows until the account follows; once the person follows here it says Following.
  const showFollow = !!reel.user && !own && reel.following != null && (reel.following !== true || follow.shown !== true);
  const likes = moved(reel.likes, reel.likeCount, like.shown, reel.liked);
  const read = useCallback(() => sessionComments.added(reel.code), [reel.code]);
  const posted = useSyncExternalStore(sessionComments.subscribe, read, read);
  const comments = posted && reel.commentCount !== null ? short(reel.commentCount + posted) : reel.comments ?? short(reel.commentCount);
  const alt = data.known.profile(reel.user)?.avatar;
  const avatar = reel.avatar ?? alt ?? null;
  const cover = reel.audio?.cover ?? avatar;
  useEffect(() => { if (!current) setOpen(false); }, [current]);

  return <div className="rl-chrome">
    {(like.pending || save.pending || follow.pending) &&
      <span role="status" className="rl-toast">Updating on Instagram…</span>}
    <div className="rl-rail">
      <button type="button" className={like.shown ? "rl-action liked" : "rl-action"} aria-label={like.shown ? "Unlike reel" : "Like reel"} aria-busy={like.pending} data-unconfirmed={like.uncertain || undefined} aria-pressed={like.shown}
        onClick={() => { like.set(!like.shown); setBounce(value => value + 1); }}>
        <span className="sr-only">{like.shown ? "Unlike reel" : "Like reel"}</span>
        <span key={bounce} className={bounce ? "rl-bounce" : undefined}><Icon name="heart" filled={like.shown} /></span>
        {likes && <span className="rl-count" aria-hidden="true">{" "}{likes}</span>}
      </button>
      <button type="button" className="rl-action" aria-label={comments ? `Comments, ${comments}` : "Comments"} onClick={onComments}>
        <Icon name="comment" />{comments && <span className="rl-count">{comments}</span>}
      </button>
      <button type="button" className="rl-action" aria-label="Share" onClick={onShare}>
        <Icon name="send" />{reel.shares && <span className="rl-count">{reel.shares}</span>}
      </button>
      <button type="button" className="rl-action" aria-label={save.shown ? "Remove reel from saved" : "Save reel"} aria-busy={save.pending} data-unconfirmed={save.uncertain || undefined} aria-pressed={save.shown} onClick={() => save.set(!save.shown)}>
        <span className="sr-only">{save.shown ? "Remove reel from saved" : "Save reel"}</span>
        <Icon name="save" filled={save.shown} />
      </button>
      <button type="button" className="rl-action" aria-label="More options" onClick={onMore}><Icon name="more" /></button>
      <button type="button" className="rl-disc" aria-label={reel.audio ? `Audio: ${reel.audio.title}` : "Audio"} disabled={!reel.audio}
        onClick={() => reel.audio && onAudio(reel.audio)}>
        {cover ? <img src={cover} alt="" referrerPolicy="no-referrer" /> : <span />}
      </button>
    </div>

    <div className="rl-info">
      <div className="rl-author">
        <button type="button" className="rl-user" onClick={() => reel.user && onProfile(reel.user)} aria-label={`${reel.user}'s profile`}>
          <Avatar src={avatar} alternate={alt} size={36} name={reel.user} />
          <span className="rl-name">{reel.user}</span>
          {reel.verified && <Verified />}
        </button>
        {showFollow && <button type="button" className="rl-follow" disabled={follow.pending} aria-busy={follow.pending} data-unconfirmed={follow.uncertain || undefined} aria-pressed={follow.shown}
          aria-label={follow.shown ? `Following ${reel.user}` : `Follow ${reel.user}`}
          onClick={() => (follow.shown ? onUnfollow(reel.user, () => follow.set(false)) : follow.set(true))}>
          {follow.shown ? follow.requested ? "Requested" : "Following" : "Follow"}
        </button>}
      </div>
      {reel.sponsored ? <span>Sponsored</span> : reel.suggested && <span>Suggested for you</span>}
      {reel.repostedBy && <span>Reposted by {reel.repostedBy}</span>}
      {reel.caption.length > 0 && <div role="button" tabIndex={0} className={open ? "rl-caption open" : "rl-caption"} aria-expanded={open}
        onClick={event => { event.stopPropagation(); setOpen(value => !value); }} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(value => !value); } }}>
        <RichText parts={reel.caption} className="rl-caption-text" />
      </div>}
      {reel.audio && <SongRow audio={reel.audio} tone="dark" className="rl-song" />}
      {reel.plays && <span className="rl-plays">{reel.plays} plays</span>}
      {footer}
    </div>
  </div>;
}

export type { PagerParams };
