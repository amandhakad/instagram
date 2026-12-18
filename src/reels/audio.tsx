/**
 * An audio's page (`/reels/audio/<id>/`, decision-0021): its cover, title, artist, length and reel
 * count, "Add to playlist" (the music sheet), "Use audio" (the website's own flow), and its reels
 * in a three-column grid. A tile opens the pager at that reel, paging through the audio's reels.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouterActions, useScreen, useScreenActive } from "hacklet/sdk/react";
import { REELS_FEEDS, type AudioPageValue } from "../shared/reels.ts";
import { durationText } from "../shared/music.ts";
import { useReelPaging } from "./paging.tsx";
import { ScreenState } from "../components/state";
import { Icon } from "../components/ui.tsx";
import { useMusic } from "../music/install.ts";
import { useFeed } from "../ui/data.ts";
import { tap } from "../ui/press.ts";
import { posterOf } from "../ui/video.ts";
import { useReelRows } from "./data.ts";
import { audioSeed, ensureAudio, lastReelsOverlay, markLeaving, noteOpened, pagerParams, showWebsite, type PagerParams } from "./session.ts";

export function AudioScreen() {
  const screen = useScreen();
  const id = screen?.params.id ?? "";
  const context = screen?.params.context || "primary";
  const active = useScreenActive();
  const { navigate, back } = useRouterActions();
  const music = useMusic();
  const page = useFeed<never, AudioPageValue>(REELS_FEEDS.audio, id || null, context);
  const params = useMemo<PagerParams>(() => ({ source: "audio", key: id, context }), [id, context]);
  useLayoutEffect(() => { noteOpened(context); }, [context]);
  const { rows, complete, snapshot } = useReelRows(params);
  const [place, setPlace] = useState<"going" | "here" | "failed">("going");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active || !id) return;
    let live = true;
    setPlace("going");
    void ensureAudio(context, id).then(ok => { if (live) setPlace(ok ? "here" : "failed"); });
    return () => { live = false; };
  }, [active, id, context, attempt]);

  const audio = page.value?.audio ?? audioSeed(id);
  const count = page.value?.reels ?? null;

  // The sentinel under the grid asks for the next reels, as the website's scroll would.
  const sentinel = useRef<HTMLDivElement>(null);
  const tail = rows.at(-1)?.code;
  const [near, setNear] = useState<string>();
  const more = useReelPaging(params, rows, complete, active && place === "here" && near === tail);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !active || complete || !tail || typeof IntersectionObserver !== "function") return;
    const root = element.closest(".au-scroll");
    if (!root) return;
    let visible = false;
    let interacted = false;
    const check = () => setNear(visible && interacted ? tail : undefined);
    const interact = () => { interacted = true; check(); };
    const observer = new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      check();
    }, { root, rootMargin: "400px" });
    root.addEventListener("scroll", interact, { passive: true });
    root.addEventListener("pointerup", interact);
    observer.observe(element);
    return () => {
      root.removeEventListener("scroll", interact);
      root.removeEventListener("pointerup", interact);
      observer.disconnect();
      setNear(undefined);
    };
  }, [active, complete, tail, params]);

  const line = [audio?.durationMs ? durationText(audio.durationMs) : null, count].filter(Boolean).join(" · ");
  return <div className="au-screen">
    <header className="au-top">
      <button type="button" className="rl-icon" aria-label="Back" onClick={() => { if (lastReelsOverlay()) markLeaving(context); back(); }}><Icon name="left" /></button>
      <h1>Audio</h1>
    </header>
    <div className="au-scroll">
      <div className="au-head">
        {audio?.cover ? <img className="au-cover" src={audio.cover} alt="" referrerPolicy="no-referrer" /> : <span className="au-cover blank" aria-hidden="true" />}
        <div className="au-text">
          <h2 dir="auto">{audio?.title ?? (place === "failed" ? "Audio" : " ")}</h2>
          {(audio?.artist || audio?.creator) && <p className="au-artist" dir="auto">{audio.artist ?? audio.creator}</p>}
          {line && <p className="au-line">{line}</p>}
        </div>
      </div>
      <div className="au-buttons">
        <button type="button" className="au-button" disabled={!audio} onClick={() => audio && music.open(audio)}>Add to playlist</button>
        <button type="button" className="au-button primary" onClick={() => showWebsite("audio", { id, ...(context !== "primary" ? { context } : {}) }, context)}>Use audio</button>
      </div>
      <ScreenState name="reels.audio" feed={snapshot} seeded={rows.length > 0} failed={place === "failed"}
        onRetry={() => setAttempt(value => value + 1)} empty={<p className="au-note">No reels yet</p>}
        loading={<div className="au-grid">{Array.from({ length: 9 }, (_, index) => <span key={index} className="au-tile ghost" aria-hidden="true" />)}</div>}>
        <div className="au-grid">
          {rows.map(reel => <button key={reel.code} type="button" className="au-tile" aria-label={`Reel by ${reel.user || "Instagram"}`}
            {...tap(() => navigate({ screen: "reels", params: pagerParams({ source: "audio", key: id, code: reel.code, context }) }))}>
            <img src={posterOf(reel.poster ?? reel.images[0]?.src)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
            {reel.plays && <span className="au-plays"><Icon name="play" filled />{reel.plays}</span>}
          </button>)}
        </div>
      </ScreenState>
      {more.footer}
      <div ref={sentinel} className="au-sentinel" />
    </div>
  </div>;
}
