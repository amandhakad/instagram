/**
 * The audio of a post or reel as structured data (`AudioInfo`), from Instagram's media answers and,
 * for a post read from the page, from the audio link under its username. Pure: no DOM and no
 * globals, so it runs in Node against a fixture.
 *
 * Seen in v1 media answers: `clips_metadata.music_info.music_asset_info` (`title`,
 * `display_artist`, `cover_artwork_uri`, `cover_artwork_thumbnail_uri`, `duration_in_ms`,
 * `is_explicit`, `audio_asset_id`, `audio_cluster_id`) and `clips_metadata.original_sound_info`
 * (`original_audio_title`, `ig_artist.username`, `audio_asset_id`, `duration_in_ms`). A post with a
 * song carries the same `music_info` under `music_metadata`. UNCONFIRMED: where Instagram puts a
 * provider's id when it gives one (an "Add to Spotify" song); any string under a key that names a
 * provider is probed, a few levels deep, so a new place is found without a change here.
 */
import { ORIGIN } from "../model.ts";
import { SPOTIFY_ID, YOUTUBE_ID, type AudioInfo, type ProviderIds } from "../shared/music.ts";

type Json = Record<string, unknown>;

const obj = (value: unknown): Json | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : null);
const str = (value: unknown, max = 200): string | null => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
  return text || null;
};
const num = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};
const id = (value: unknown): string | null => (typeof value === "string" && /^\d{1,30}$/.test(value) ? value : typeof value === "number" && Number.isSafeInteger(value) ? String(value) : null);
const https = (value: unknown): string | null => {
  const text = str(value, 2000);
  return text && text.startsWith("https://") ? text : null;
};

/** A Spotify track id from an id, a `spotify:track:` uri or an open.spotify.com track link. */
export function spotifyIdOf(value: unknown): string | null {
  const text = str(value, 300);
  if (!text) return null;
  if (SPOTIFY_ID.test(text)) return text;
  const match = /(?:spotify:track:|open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/)([0-9A-Za-z]{22})/.exec(text);
  return match ? match[1]! : null;
}

/** A YouTube video id from an id or a youtube.com or youtu.be link. */
export function youtubeIdOf(value: unknown): string | null {
  const text = str(value, 300);
  if (!text) return null;
  if (YOUTUBE_ID.test(text) && /[A-Za-z]/.test(text) && !/^\d+$/.test(text)) return text;
  const match = /(?:[?&]v=|youtu\.be\/)([0-9A-Za-z_-]{11})/.exec(text);
  return match ? match[1]! : null;
}

/**
 * The provider ids under `value`: any string whose key names Spotify, YouTube or an ISRC, at most
 * four levels deep. UNCONFIRMED shapes; see the module comment.
 */
export function providersOf(value: unknown, depth = 4, found: ProviderIds = {}): ProviderIds {
  const node = obj(value);
  if (!node || depth < 0) return found;
  for (const [key, child] of Object.entries(node)) {
    if (typeof child === "string") {
      if (!found.spotify && /spotify/i.test(key)) found.spotify = spotifyIdOf(child) ?? undefined;
      if (!found.ytmusic && /youtube|yt_?music|ytm/i.test(key)) found.ytmusic = youtubeIdOf(child) ?? undefined;
      if (!found.isrc && /^isrc$/i.test(key) && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(child)) found.isrc = child;
    } else if (obj(child)) {
      // An object under a provider's key (`spotify_track_metadata: { id }`) names that provider's id.
      const provider = /spotify/i.test(key) ? "spotify" : /youtube|yt_?music|ytm/i.test(key) ? "ytmusic" : null;
      if (provider === "spotify" && !found.spotify) found.spotify = spotifyIdOf(obj(child)!.id) ?? spotifyIdOf(obj(child)!.uri) ?? spotifyIdOf(obj(child)!.url) ?? undefined;
      if (provider === "ytmusic" && !found.ytmusic) found.ytmusic = youtubeIdOf(obj(child)!.id) ?? youtubeIdOf(obj(child)!.video_id) ?? youtubeIdOf(obj(child)!.url) ?? undefined;
      providersOf(child, depth - 1, found);
    }
  }
  for (const key of Object.keys(found) as (keyof ProviderIds)[]) if (found[key] === undefined) delete found[key];
  return found;
}

const audioUrl = (asset: string | null) => (asset ? `${ORIGIN}/reels/audio/${asset}/` : null);

/** The audio of a v1 media object, or null when it names none. */
export function audioOf(media: unknown): AudioInfo | null {
  const clips = obj(obj(media)?.clips_metadata);
  const musicInfo = obj(clips?.music_info) ?? obj(obj(media)?.music_metadata)?.music_info;
  const music = obj(obj(musicInfo)?.music_asset_info);
  if (music) {
    const title = str(music.title, 150);
    if (title) {
      const asset = id(music.audio_asset_id) ?? id(music.audio_cluster_id) ?? id(music.id);
      return {
        kind: "song",
        title,
        artist: str(music.display_artist, 150),
        creator: null,
        cover: https(music.cover_artwork_thumbnail_uri) ?? https(music.cover_artwork_uri),
        audioId: asset,
        durationMs: num(music.duration_in_ms),
        explicit: music.is_explicit === true,
        providers: providersOf({ asset: music, consumption: obj(musicInfo)?.music_consumption_info }),
        url: audioUrl(asset),
      };
    }
  }
  const original = obj(clips?.original_sound_info);
  if (original) {
    const artist = obj(original.ig_artist);
    const creator = str(artist?.username, 30);
    const asset = id(original.audio_asset_id) ?? id(original.audio_asset_id_str);
    return {
      kind: "original",
      title: str(original.original_audio_title, 150) ?? "Original audio",
      artist: null,
      creator,
      cover: https(artist?.profile_pic_url),
      audioId: asset,
      durationMs: num(original.duration_in_ms),
      explicit: false,
      providers: {},
      url: audioUrl(asset),
    };
  }
  return null;
}

/**
 * The audio a post's page names in the link under its username (`/reels/audio/<id>/`):
 * "Artist · Title" for a song, "username · Original audio" for the creator's own sound.
 */
export function audioOfLink(text: string | null | undefined, href: string | null | undefined): AudioInfo | null {
  const asset = /^\/reels\/audio\/(\d{1,30})\/?/.exec(href ?? "")?.[1] ?? null;
  const label = str(text, 200);
  if (!asset || !label) return null;
  const [first, ...rest] = label.split(/\s+·\s+/);
  const second = rest.join(" · ") || null;
  const base = { cover: null, audioId: asset, durationMs: null, explicit: false, providers: {}, url: audioUrl(asset) };
  if (second && /^original audio$/i.test(second)) return { ...base, kind: "original", title: "Original audio", artist: null, creator: first ?? null };
  if (/^original audio$/i.test(label)) return { ...base, kind: "original", title: "Original audio", artist: null, creator: null };
  return second ? { ...base, kind: "song", title: second, artist: first ?? null, creator: null } : { ...base, kind: "song", title: label, artist: null, creator: null };
}
