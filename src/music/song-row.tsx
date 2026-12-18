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

export function SongRow({ audio, onOpen, tone = "theme", className }: SongRowProps) {
  const music = useMusic();
  const line = songLine(audio);
  const song = audio.kind === "song";
  const label = song ? `Song: ${audio.title}${audio.artist ? ` by ${audio.artist}` : ""}. Add to a playlist` : `${line}. Can't be added to a playlist`;
  return <button type="button" className={["song-row", tone === "dark" ? "dark" : "", className ?? ""].filter(Boolean).join(" ")}
    aria-label={label} onClick={() => (onOpen ? onOpen(audio) : music.open(audio))}>
    <span className="song-disc" aria-hidden="true">
      {audio.cover ? <img src={audio.cover} alt="" referrerPolicy="no-referrer" decoding="async" /> : <span className="song-disc-note">♪</span>}
    </span>
    <span className="song-line" aria-hidden="true">{line}</span>
    <span className={song ? "song-plus" : "song-plus off"} aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12" /></svg>
    </span>
  </button>;
}
