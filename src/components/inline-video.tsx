import { useCallback, useEffect, useRef, useState } from "react";
import { measuring, metric } from "../data/metrics";
import { videoUrl, type MediaItem } from "../model";
import { afterScroll } from "../ui/settled";
import { claim, posterOf, release } from "../ui/video";

interface Candidate {
  select(active: boolean): void;
  player: HTMLVideoElement | null;
  resume: boolean;
  ratio: number;
  block(value: boolean): void;
}

const candidates = new Map<Element, Candidate>();
let observer: IntersectionObserver | undefined;
let selected: Candidate | undefined;
let cancel: (() => void) | undefined;
let idle: number | undefined;

function stop() {
  clearTimeout(idle);
  idle = undefined;
  cancel?.();
  selected?.player?.pause();
  selected?.select(false);
  selected = undefined;
}

/** One activity window for the feed, even when a fling recycles every mounted row. */
export function watchInlinePlayback() {
  const app = document.querySelector(".app")!;
  const activity = (event: Event) => {
    if (document.hidden || !(event.target instanceof Element) || !event.target.closest(".stage") || event.target.closest("[inert]")) return;
    const waking = idle === undefined;
    clearTimeout(idle);
    idle = window.setTimeout(stop, 8000);
    if (waking && candidates.size) choose();
  };
  const events = ["pointerdown", "pointerup", "wheel", "keydown"];
  for (const type of events) app.addEventListener(type, activity, { capture: true, passive: true });
  const cover = new MutationObserver(() => { if (app.hasAttribute("inert")) stop(); });
  cover.observe(app, { attributes: true, attributeFilter: ["inert"] });
  document.addEventListener("visibilitychange", stop);
  return () => {
    stop();
    cover.disconnect();
    document.removeEventListener("visibilitychange", stop);
    for (const type of events) app.removeEventListener(type, activity, true);
  };
}

function choose() {
  cancel?.();
  if (idle === undefined) return;
  if (selected?.player && selected.ratio < 0.6) {
    selected.resume = true;
    selected.player.pause();
  }
  cancel = afterScroll(() => {
    let next: Candidate | undefined;
    for (const [poster, candidate] of candidates) {
      if (candidate.ratio >= 0.6 && !poster.closest("[inert]") && (!next || candidate.ratio > next.ratio)) next = candidate;
    }
    if (document.hidden) next = undefined;
    if (selected === next) {
      if (next?.resume && next.player) play(next);
      return;
    }
    selected?.player?.pause();
    selected?.select(false);
    selected = next;
    selected?.select(true);
  });
}

/** Only posters participate in intersection tracking, including the overscan rows. */
function observe(poster: Element, candidate: Candidate) {
  candidates.set(poster, candidate);
  observer ??= new IntersectionObserver(entries => {
    for (const entry of entries) {
      const item = candidates.get(entry.target);
      if (item) item.ratio = entry.intersectionRatio;
    }
    choose();
  }, { threshold: [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1] });
  observer.observe(poster);
  return () => {
    observer?.unobserve(poster);
    candidates.delete(poster);
    if (selected === candidate) {
      candidate.player?.pause();
      candidate.select(false);
      selected = undefined;
      choose();
    }
    if (!candidates.size) {
      cancel?.();
      observer?.disconnect();
      observer = undefined;
    }
  };
}

function play(candidate: Candidate) {
  const player = candidate.player;
  if (!player || selected !== candidate || candidate.ratio < 0.6 || document.hidden) return;
  candidate.resume = false;
  claim(player);
  void player.play().catch(() => {
    if (candidate.player === player && selected === candidate && !candidate.resume) candidate.block(true);
  });
}

interface Props {
  item: MediaItem;
  position: { current: number };
  front: boolean;
}

export function InlineVideo({ item, position, front }: Props) {
  const poster = useRef<HTMLImageElement>(null);
  const [active, select] = useState(false);
  const [muted, mute] = useState(true);
  const [blocked, block] = useState(false);
  const src = videoUrl(item.video);
  const candidate = useRef<Candidate>({ ratio: 0, select, block, player: null, resume: false }).current;
  useEffect(() => {
    if (!front || !src || !poster.current) return;
    candidate.ratio = 0;
    return observe(poster.current, candidate);
  }, [front, src, candidate]);

  const mount = useCallback((player: HTMLVideoElement | null) => {
    if (!player) return;
    candidate.player = player;
    play(candidate);
    return () => {
      candidate.player = null;
      release(player);
    };
  }, [candidate]);

  return <>
    <img ref={poster} src={posterOf(item.src)} alt={item.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    {front && active && src && <>
      <video key={src} ref={mount} className="inline-player" src={src} poster={posterOf(item.src)} playsInline preload="none" loop muted={muted}
        onLoadedMetadata={event => { if (position.current > 0) event.currentTarget.currentTime = position.current; }}
        onTimeUpdate={event => { position.current = event.currentTarget.currentTime; }}
        onPlay={event => {
          if (selected !== candidate || candidate.ratio < 0.6 || document.hidden) return event.currentTarget.pause();
          block(false);
          if (measuring()) metric("feed.play", { players: document.querySelectorAll(".inline-player").length });
        }}
        aria-label={item.alt || "Video"} />
      <button type="button" className="video-sound" aria-label={blocked ? "Play video" : muted ? "Turn sound on" : "Mute"}
        onClick={event => {
          event.stopPropagation();
          if (blocked) play(candidate);
          else mute(!muted);
        }}>{blocked ? "Play" : muted ? "Sound" : "Mute"}</button>
    </>}
  </>;
}
