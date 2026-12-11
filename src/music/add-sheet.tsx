import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useHacklet, useHold, useRevealed, useScreen, useStore } from "hacklet/sdk/react";
import { LIKED, type AddState, type ServiceFlow } from "../data/music.ts";
import {
  durationText, SERVICE_IDS, SERVICES, searchUrl, playlistUrl,
  type AudioInfo, type MusicAccount, type MusicPlaylist, type MusicTrack, type ServiceId,
} from "../shared/music.ts";
import { BottomSheet } from "./bottom-sheet.tsx";
import { showService, useMusic } from "./install.ts";
import { songLine } from "./song-row.tsx";
import "./music.css";

/** Screens drawn over video, where the sheet is dark whatever the theme. */
const DARK_SCREENS = new Set(["media", "reels", "reel"]);
/** The playlist filter shows from this many playlists. */
const FILTER_FROM = 7;
const TOAST_MS = 4000;
/** A service whose page has not said within this long whether it is signed in offers Connect. */
const CHECK_MS = 8000;

export interface AddToPlaylistSheetProps {
  /** `auto` (default): dark over the media viewer and Reels, else the theme. */
  tone?: "auto" | "dark" | "theme";
}

/**
 * The add-to-playlist sheet, rendered once by the shell and opened with `useMusic().open(audio)`
 * (or a `SongRow` tap). A header with the song, a Spotify / YouTube Music switcher with each
 * service's connection, then: a connect card, or the best match, the other results and the
 * playlists of the service's own add menu.
 */
export function AddToPlaylistSheet({ tone = "auto" }: AddToPlaylistSheetProps) {
  const music = useMusic();
  const state = useStore(music);
  const running = useStore(music.running);
  // The service's hidden page keeps running while the sheet is open or a command runs on it.
  useHold(running.has("spotify"), { context: "spotify", level: "running" });
  useHold(running.has("ytmusic"), { context: "ytmusic", level: "running" });
  const screen = useScreen();
  const revealed = useRevealed();
  const dark = tone === "dark" || (tone === "auto" && ((screen && DARK_SCREENS.has(screen.id)) || revealed === "primary"));
  const audio = state.audio;
  // While a service's website shows (connecting), the sheet waits under it, closed.
  const open = audio !== null && state.connecting === null;
  const last = useRef<AudioInfo | null>(audio);
  if (audio) last.current = audio;
  const shown = audio ?? last.current;
  return <BottomSheet open={open} onClose={() => music.close()} label={shown ? `Add ${shown.title} to a playlist` : "Add to a playlist"}
    tone={dark ? "dark" : "theme"} header={shown && <SheetHeader audio={shown} />}>
    {shown && <SheetBody audio={shown} />}
  </BottomSheet>;
}

function SheetHeader({ audio }: { audio: AudioInfo }) {
  const music = useMusic();
  const state = useStore(music);
  return <div className="music-head">
    <div className="music-song">
      <Art src={audio.cover} size={56} label="" round={false} />
      <div className="music-song-text">
        <h2 dir="auto">{audio.kind === "original" ? "Original audio" : audio.title}</h2>
        <p dir="auto">{audio.kind === "original" ? audio.creator ?? "" : audio.artist ?? ""}</p>
      </div>
    </div>
    {audio.kind === "song" && <div className="music-switch" role="tablist" aria-label="Service">
      {SERVICE_IDS.map(id => <ServiceTab key={id} id={id} selected={state.service === id} account={music.account(id)} onSelect={() => music.choose(id)} />)}
    </div>}
  </div>;
}

function ServiceTab({ id, selected, account, onSelect }: { id: ServiceId; selected: boolean; account: MusicAccount | null; onSelect: () => void }) {
  const status = account === null ? "Checking" : account.signedIn ? account.name ?? "Connected" : "Not connected";
  return <button type="button" role="tab" aria-selected={selected} className={selected ? "music-tab on" : "music-tab"} onClick={onSelect}
    aria-label={`${SERVICES[id].name}, ${account === null ? "checking connection" : account.signedIn ? "connected" : "not connected"}`}>
    <span className={`music-badge ${id}`} aria-hidden="true">
      {account?.signedIn && account.avatar ? <img src={account.avatar} alt="" referrerPolicy="no-referrer" /> : <ServiceGlyph id={id} />}
      <span className={account === null ? "music-dot" : account.signedIn ? "music-dot on" : "music-dot off"} />
    </span>
    <span className="music-tab-text"><b>{SERVICES[id].name}</b><small>{status}</small></span>
  </button>;
}

function ServiceGlyph({ id }: { id: ServiceId }) {
  return id === "spotify"
    ? <svg viewBox="0 0 24 24" className="glyph"><path d="M6.5 9.5c3.8-1.2 7.8-.9 11 .9M7.2 12.6c3-.9 6.3-.6 8.9.8M7.9 15.5c2.4-.6 4.8-.4 6.8.6" /></svg>
    : <svg viewBox="0 0 24 24" className="glyph"><circle cx="12" cy="12" r="6.5" /><path d="M10.5 9.5v5l4-2.5z" /></svg>;
}

function SheetBody({ audio }: { audio: AudioInfo }) {
  const music = useMusic();
  const state = useStore(music);
  const hacklet = useHacklet();
  const service = state.service;
  const account = music.account(service);
  const unknown = audio.kind !== "original" && (!state.loaded || account === null);
  const [late, setLate] = useState<ServiceId | null>(null);
  useEffect(() => {
    if (!unknown) return;
    const timer = setTimeout(() => setLate(service), CHECK_MS);
    return () => clearTimeout(timer);
  }, [unknown, service]);
  if (audio.kind === "original") {
    return <section className="music-original">
      <p>{songLine(audio)} is {audio.creator ? `${audio.creator}'s` : "the creator's"} own sound. It isn't a released song, so Spotify and YouTube Music don't have it.</p>
      <button type="button" className="music-primary" disabled aria-disabled="true">Add to playlist</button>
    </section>;
  }
  const flow = state.flows[service];
  if (unknown) return late === service ? <ConnectCard service={service} onConnect={() => showService(hacklet, service)} /> : <ConnectSkeleton />;
  if (!account!.signedIn) return <ConnectCard service={service} onConnect={() => showService(hacklet, service)} />;
  return <Connected service={service} flow={flow} />;
}

function ConnectSkeleton() {
  return <div className="music-pad" role="status" aria-busy="true" aria-label="Checking the connection">
    <div className="music-skel card" /><div className="music-skel line" /><div className="music-skel line short" />
  </div>;
}

function ConnectCard({ service, onConnect }: { service: ServiceId; onConnect: () => void }) {
  const name = SERVICES[service].name;
  return <section className="music-connect">
    <span className={`music-badge big ${service}`} aria-hidden="true"><ServiceGlyph id={service} /></span>
    <h3>Connect {name}</h3>
    <p>Sign in on {name}'s own website to add songs to your playlists. The applet never sees or types your password.</p>
    <button type="button" className="music-primary" onClick={onConnect}>Connect {name}</button>
    <p className="music-fine">When you're signed in, tap Done to come back here.</p>
  </section>;
}

function Connected({ service, flow }: { service: ServiceId; flow: ServiceFlow }) {
  const music = useMusic();
  const hacklet = useHacklet();
  const [others, setOthers] = useState(false);
  const name = SERVICES[service].name;
  const audio = useStore(music).audio;
  const searching = flow.search === "loading" || flow.search === "slow" || flow.search === "idle";
  return <>
    <section className="music-section" aria-labelledby="music-best">
      <div className="music-section-head">
        <h3 id="music-best">Best match</h3>
        {flow.best && <span className={flow.best.exact ? "music-chip exact" : "music-chip"}>{flow.best.exact ? "Exact match" : "Top result"}</span>}
      </div>
      {searching ? <>
        <TrackSkeleton />
        {flow.search === "slow" && <p className="music-note" role="status">{name} is slow to answer. <button type="button" className="music-link" onClick={() => music.retry(service)}>Retry</button></p>}
      </> : flow.search === "error" ? <InlineRetry message={flow.error ?? `Couldn't read ${name}.`} onRetry={() => music.retry(service)} />
        : flow.search === "none" || !flow.chosen ? <div className="music-empty">
          <p>No match on {name} for “{audio ? songLine(audio) : ""}”.</p>
          {audio && <button type="button" className="music-secondary" onClick={() => showService(hacklet, service, searchUrl(service, `${audio.title} ${audio.artist ?? ""}`.trim()))}>Search on {name}</button>}
        </div>
        : <>
          <TrackCard track={flow.chosen} selected />
          {flow.tracks.length > 1 && <button type="button" className="music-link more" aria-expanded={others} onClick={() => setOthers(value => !value)}>
            {others ? "Hide other results" : "Not this one?"}
          </button>}
          {others && <ul className="music-results" aria-label="Other results">
            {flow.tracks.filter(track => track.id !== flow.chosen?.id).slice(0, 8).map(track => <li key={track.id}>
              <button type="button" className="music-result" onClick={() => { music.pick(service, track); setOthers(false); }}
                aria-label={`Choose ${track.title} by ${track.artists.join(", ")}`}>
                <TrackCard track={track} />
              </button>
            </li>)}
          </ul>}
        </>}
    </section>
    {(flow.chosen || searching) && flow.search !== "none" && flow.search !== "error" && <Playlists service={service} flow={flow} />}
  </>;
}

function TrackCard({ track, selected }: { track: MusicTrack; selected?: boolean }) {
  const meta = [track.album, durationText(track.durationMs)].filter(Boolean).join(" · ");
  return <div className={selected ? "music-track selected" : "music-track"}>
    <Art src={track.art} size={selected ? 64 : 48} label="" />
    <div className="music-track-text">
      <b dir="auto">{track.title}</b>
      <span dir="auto">{track.explicit && <i className="music-explicit" aria-label="Explicit">E</i>}{track.artists.join(", ") || "Unknown artist"}</span>
      {meta && <small dir="auto">{meta}</small>}
    </div>
  </div>;
}

function TrackSkeleton() {
  return <div className="music-track" role="status" aria-busy="true" aria-label="Finding the song">
    <span className="music-skel art" />
    <div className="music-track-text"><span className="music-skel line" /><span className="music-skel line short" /><span className="music-skel line tiny" /></div>
  </div>;
}

function Playlists({ service, flow }: { service: ServiceId; flow: ServiceFlow }) {
  const music = useMusic();
  const hacklet = useHacklet();
  const [filter, setFilter] = useState("");
  const filterId = useId();
  const name = SERVICES[service].name;
  const items = flow.playlists;
  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? items.filter(item => item.id === LIKED || item.title.toLowerCase().includes(needle)) : items;
  }, [items, filter]);
  const add = flow.add;
  const adding = add?.phase === "adding";
  return <section className="music-section" aria-labelledby="music-lists">
    <div className="music-section-head"><h3 id="music-lists">Add to playlist</h3></div>
    {items.length >= FILTER_FROM && <label className="music-filter" htmlFor={filterId}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 21l-5.2-5.2M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0" /></svg>
      <input id={filterId} type="search" value={filter} placeholder="Find a playlist" aria-label="Find a playlist" onChange={event => setFilter(event.target.value)} />
    </label>}
    {flow.menu === "error" && <InlineRetry message={`Couldn't open ${name}'s playlists. The site may have changed.`} onRetry={() => music.retry(service)} />}
    {add && add.phase !== "adding" && add.phase !== "ok" && add.phase !== "duplicate" && <AddProblem service={service} add={add} onRetry={() => music.retry(service)}
      onOpen={() => openPlaylist(hacklet, service, add.playlist)} />}
    {flow.menu === "loading" || (flow.menu === "idle" && items.length === 0) ? <PlaylistSkeleton />
      : <ul className="music-lists" aria-busy={adding}>
        {shown.map(item => {
          const mine = add?.playlist.id === item.id ? add.phase : null;
          return <li key={item.id}>
            <button type="button" className="music-list" disabled={adding && mine !== "adding"} aria-busy={mine === "adding"}
              aria-label={`Add to ${item.title}${item.count !== null ? `, ${item.count} songs` : ""}`} onClick={() => void music.add(service, item)}>
              {item.id === LIKED ? <span className="music-liked" aria-hidden="true"><svg viewBox="0 0 24 24" className="filled"><path d="M12 20s-8-4.9-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.1-8 11-8 11z" /></svg></span>
                : <Art src={item.art} size={48} label="" />}
              <span className="music-list-text"><b dir="auto">{item.title}</b>{item.count !== null && <small>{item.count} {item.count === 1 ? "song" : "songs"}</small>}</span>
              <span className="music-list-state" aria-hidden="true">
                {mine === "adding" ? <span className="music-spinner" /> : mine === "ok" || mine === "duplicate" ? <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : null}
              </span>
            </button>
          </li>;
        })}
        {shown.length === 0 && <li className="music-note">No playlist matches “{filter}”.</li>}
      </ul>}
    <Toast service={service} add={add} />
  </section>;
}

function PlaylistSkeleton() {
  return <ul className="music-lists" role="status" aria-busy="true" aria-label="Loading playlists">
    {[0, 1, 2, 3].map(index => <li key={index} className="music-list"><span className="music-skel art" /><span className="music-list-text"><span className="music-skel line" /><span className="music-skel line tiny" /></span></li>)}
  </ul>;
}

function AddProblem({ service, add, onRetry, onOpen }: { service: ServiceId; add: AddState; onRetry: () => void; onOpen: () => void }) {
  if (add.phase === "unknown") {
    return <div className="music-error" role="alert">
      <p>{add.message ?? `${SERVICES[service].name} didn't confirm.`}</p>
      {add.playlist.url && <button type="button" className="music-link" onClick={onOpen}>Open {add.playlist.title}</button>}
    </div>;
  }
  return <InlineRetry message={add.message ?? `Couldn't add to ${add.playlist.title}.`} onRetry={onRetry} />;
}

function InlineRetry({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="music-error" role="alert"><p>{message}</p><button type="button" className="music-link" onClick={onRetry}>Retry</button></div>;
}

/** "Added to <playlist>", with Open, for a few seconds after an add the site confirmed. */
function Toast({ service, add }: { service: ServiceId; add: AddState | null }) {
  const hacklet = useHacklet();
  const [hidden, setHidden] = useState<number | null>(null);
  const live = add && (add.phase === "ok" || add.phase === "duplicate") && hidden !== add.at ? add : null;
  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(() => setHidden(live.at), TOAST_MS);
    return () => clearTimeout(timer);
  }, [live]);
  return <div className="music-toast-slot" aria-live="polite">
    {live && <div className="music-toast" role="status">
      <span>{live.phase === "ok" ? `Added to ${live.playlist.title}` : `Already in ${live.playlist.title}`}</span>
      {live.playlist.url && <button type="button" onClick={() => openPlaylist(hacklet, service, live.playlist)}>Open</button>}
    </div>}
  </div>;
}

function openPlaylist(hacklet: ReturnType<typeof useHacklet>, service: ServiceId, playlist: MusicPlaylist) {
  const url = playlist.url ?? (playlist.id !== playlist.title && playlist.id !== LIKED ? playlistUrl(service, playlist.id) : null);
  if (url) showService(hacklet, service, url);
}

/** A cover; a flat tile while none or while it loads, so nothing moves when it arrives. */
function Art({ src, size, label, round = false }: { src: string | null; size: number; label: string; round?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  return <span className={round ? "music-art round" : "music-art"} style={{ width: size, height: size }}>
    {src && failed !== src && <img src={src} alt={label} width={size} height={size} referrerPolicy="no-referrer" decoding="async" onError={() => setFailed(src)} />}
  </span>;
}

