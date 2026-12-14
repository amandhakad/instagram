import { useLayoutEffect, useRef, useState } from "react";
import type { AudioInfo } from "../shared/music.ts";
import { useMusic } from "./install.ts";
import "./music.css";

export interface SongRowProps {
  audio: AudioInfo;
  /** What a tap does; by default it opens the add-to-playlist sheet for `audio`. */
  onOpen?: (audio: AudioInfo) => void;
  /** `dark` over video (Reels, the media viewer); `theme` follows the applet's theme. */
  tone?: "dark" | "theme";
  className?: string;
}

/** "Title · Artist", or "Original audio · creator". */
export function songLine(audio: AudioInfo): string {
  if (audio.kind === "original") return `Original audio · ${audio.creator ?? audio.artist ?? "creator"}`;
  return audio.artist ? `${audio.title} · ${audio.artist}` : audio.title;
}

/**
 * The music chip of a post or reel: a spinning cover disc, the song's line scrolling when it does
 * not fit, and a "+" that says the song can be added. One 44 dp tap target; it opens the sheet.
 */
export function SongRow({ audio, onOpen, tone = "theme", className }: SongRowProps) {
  const music = useMusic();
  const line = songLine(audio);
  const box = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const outer = box.current;
    const inner = text.current;
    if (!outer || !inner) return;
    const measure = () => setScrolls(inner.scrollWidth > outer.clientWidth + 1);
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [line]);
  const song = audio.kind === "song";
  const label = song ? `Song: ${audio.title}${audio.artist ? ` by ${audio.artist}` : ""}. Add to a playlist` : `${line}. Can't be added to a playlist`;
  return <button type="button" className={["song-row", tone === "dark" ? "dark" : "", className ?? ""].filter(Boolean).join(" ")}
    aria-label={label} onClick={() => (onOpen ? onOpen(audio) : music.open(audio))}>
    <span className={song ? "song-disc spinning" : "song-disc"} aria-hidden="true">
      {audio.cover ? <img src={audio.cover} alt="" referrerPolicy="no-referrer" decoding="async" /> : <span className="song-disc-note">♪</span>}
    </span>
    <span className={scrolls ? "song-line scrolls" : "song-line"} ref={box} aria-hidden="true">
      <span ref={text}>{line}</span>
      {scrolls && <span>{line}</span>}
    </span>
    <span className={song ? "song-plus" : "song-plus off"} aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12" /></svg>
    </span>
  </button>;
}
