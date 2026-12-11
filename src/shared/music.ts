/**
 * Songs and the music services (decision-0017): the structured audio of an Instagram post or reel,
 * the two services the applet adds songs to, and the feeds their page modules publish. Pure, no UI
 * framework: the page modules, the data layer and the screens all read it.
 */

/** A music service the applet adds songs to, and its context id. */
export type ServiceId = "spotify" | "ytmusic";

export const SERVICE_IDS: readonly ServiceId[] = ["spotify", "ytmusic"];
/** The contexts of the music services, which never show an applet screen. */
export const MUSIC_CONTEXT_IDS: readonly string[] = SERVICE_IDS;

export interface ServiceInfo {
  id: ServiceId;
  name: string;
  /** "Liked Songs" or "Liked Music", when the applet can save there. */
  liked: string | null;
  origin: string;
  /** The service's own sign-in page, which returns to the service afterwards. */
  signIn: string;
}

export const SERVICES: Readonly<Record<ServiceId, ServiceInfo>> = {
  spotify: {
    id: "spotify",
    name: "Spotify",
    liked: "Liked Songs",
    origin: "https://open.spotify.com",
    signIn: "https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F",
  },
  ytmusic: {
    id: "ytmusic",
    name: "YouTube Music",
    liked: null,
    origin: "https://music.youtube.com",
    signIn: "https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&passive=true&continue="
      + encodeURIComponent("https://www.youtube.com/signin?action_handle_signin=true&app=desktop&next=https%3A%2F%2Fmusic.youtube.com%2F"),
  },
};

export const isService = (value: unknown): value is ServiceId => value === "spotify" || value === "ytmusic";

/** The service whose site `url` is on, or null (sign-in pages included). */
export function serviceOfUrl(url: string | null | undefined): ServiceId | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    if (host === "open.spotify.com") return "spotify";
    if (host === "music.youtube.com") return "ytmusic";
  } catch { /* below */ }
  return null;
}

// ---- Instagram's audio ------------------------------------------------------------------------

/** The provider ids an Instagram answer gave for a song, when it gave any. */
export interface ProviderIds {
  /** A Spotify track id (22 base-62 characters). */
  spotify?: string;
  /** A YouTube (Music) video id (11 characters). */
  ytmusic?: string;
  isrc?: string;
}

/** The audio of a reel or post, as Instagram's answer names it. */
export interface AudioInfo {
  /** `song`: licensed music; `original`: the creator's own sound, which no service has. */
  kind: "song" | "original";
  title: string;
  /** The display artist of a song; null for original audio. */
  artist: string | null;
  /** The creator of original audio (a username). */
  creator: string | null;
  cover: string | null;
  /** Instagram's audio asset id (`audio_asset_id`, else the cluster id). */
  audioId: string | null;
  durationMs: number | null;
  explicit: boolean;
  providers: ProviderIds;
  /** Instagram's page of the audio, when its id is known. */
  url: string | null;
}

/** What the search on a service looks for: the title and the main artist, without decorations. */
export function queryOf(audio: Pick<AudioInfo, "title" | "artist">): string {
  const title = audio.title.replace(/\s*[([](feat\.?|ft\.?|with|prod\.?)[^)\]]*[)\]]/gi, "").trim();
  const artist = (audio.artist ?? "").split(/\s*(?:,|&| x | and | feat\.? | ft\.? )\s*/i)[0]?.trim() ?? "";
  return `${title} ${artist}`.replace(/\s+/g, " ").trim().slice(0, 120);
}

/** A query as both sides compare it: trimmed, white space collapsed, lower case. */
export const queryKey = (query: string) => query.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase().slice(0, 120);

// ---- What the services' page modules publish --------------------------------------------------

/** The feeds of the music page modules. Every one is a value feed or a short list, unkeyed. */
export const MUSIC_FEEDS = {
  /** `MusicAccount`, or null without evidence. */
  account: "music.account",
  /** `TracksValue`: the tracks of the search the page shows. */
  tracks: "music.tracks",
  /** `TrackValue`: the track the page shows. */
  track: "music.track",
  /** `PlaylistsValue`: the playlists the site offers to add the open track to. */
  playlists: "music.playlists",
  /** `MusicWrite` records: the site's answers to adds, newest last. */
  writes: "music.writes",
} as const;

export const MUSIC_WRITES_MAX = 20;

export interface MusicAccount {
  signedIn: boolean;
  name: string | null;
  avatar: string | null;
}

export interface MusicTrack {
  /** Spotify's track id or YouTube's video id. */
  id: string;
  title: string;
  artists: string[];
  album: string | null;
  art: string | null;
  durationMs: number | null;
  explicit: boolean;
}

export interface TracksValue {
  /** `queryKey` of the search. */
  query: string;
  tracks: MusicTrack[];
  /** Whether the site said the search found nothing. */
  none: boolean;
}

export interface TrackValue {
  id: string;
  track: MusicTrack | null;
}

export interface MusicPlaylist {
  /** The site's id (a Spotify playlist id, a YouTube playlist id) when known, else the title. */
  id: string;
  title: string;
  art: string | null;
  count: number | null;
  /** The playlist's page on the service, when its id is known. */
  url: string | null;
}

export interface PlaylistsValue {
  /** The track whose menu offers these playlists, or null when no menu is open. */
  track: string | null;
  items: MusicPlaylist[];
}

/** One add's answer from the site. */
export interface MusicWrite {
  seq: number;
  at: number;
  /** The add it answered, when exactly one waited. */
  token: string | null;
  ok: boolean;
  /** The site said the track is in the playlist already. */
  duplicate?: boolean;
  error?: string;
}

/** What `music.add` and `music.like` report when they click nothing. */
export type MusicStatus =
  | "would-click" // dry run: every proof held
  | "signed-out"
  | "not-found" // the page is not the track meant, or the playlist is not offered
  | "ambiguous"
  | "no-control" // the site's control is missing or does not prove itself: the site changed
  | "satisfied" // already saved
  | "bad-args";

export interface MusicReport {
  dryRun: boolean;
  status: MusicStatus;
  reason?: string;
}

// ---- URLs -------------------------------------------------------------------------------------

/** The service's own search page for `query`. */
export function searchUrl(service: ServiceId, query: string): string {
  return service === "spotify"
    ? `${SERVICES.spotify.origin}/search/${encodeURIComponent(query)}/tracks`
    : `${SERVICES.ytmusic.origin}/search?q=${encodeURIComponent(query).replace(/%20/g, "+")}`;
}

/** The service's page of one track. */
export function trackUrl(service: ServiceId, id: string): string {
  return service === "spotify" ? `${SERVICES.spotify.origin}/track/${encodeURIComponent(id)}` : `${SERVICES.ytmusic.origin}/watch?v=${encodeURIComponent(id)}`;
}

/** The service's page of one playlist. */
export function playlistUrl(service: ServiceId, id: string): string {
  return service === "spotify" ? `${SERVICES.spotify.origin}/playlist/${encodeURIComponent(id)}` : `${SERVICES.ytmusic.origin}/playlist?list=${encodeURIComponent(id)}`;
}

export const SPOTIFY_ID = /^[0-9A-Za-z]{22}$/;
export const YOUTUBE_ID = /^[0-9A-Za-z_-]{11}$/;

/** The search query a service's search page shows, from its URL. */
export function queryOfUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "open.spotify.com") {
      const match = /^\/search\/([^/]+)/.exec(parsed.pathname);
      return match ? decodeURIComponent(match[1]!) : null;
    }
    if (parsed.hostname === "music.youtube.com" && parsed.pathname === "/search") return parsed.searchParams.get("q");
  } catch { /* below */ }
  return null;
}

// ---- Matching ---------------------------------------------------------------------------------

const fold = (text: string) => text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/\s*[([](feat|ft|with|prod|remaster|official)[^)\]]*[)\]]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** How well a track matches the audio: title and artist, 0 to 3. */
export function matchScore(audio: Pick<AudioInfo, "title" | "artist">, track: MusicTrack): number {
  const title = fold(audio.title);
  const name = fold(track.title);
  let score = 0;
  if (title && name === title) score += 2;
  else if (title && (name.startsWith(title) || title.startsWith(name))) score += 1;
  const artist = fold(audio.artist ?? "");
  if (artist && track.artists.some(each => { const folded = fold(each); return folded && (artist.includes(folded) || folded.includes(artist)); })) score += 1;
  return score;
}

/**
 * The best match among a service's results: the provider id Instagram gave (`exact`), else the
 * site's first result unless a later one of the first five matches the title and artist better.
 */
export function bestMatch(audio: AudioInfo, service: ServiceId, tracks: readonly MusicTrack[], exact?: MusicTrack | null): { track: MusicTrack; exact: boolean } | null {
  const id = audio.providers[service];
  if (exact && id && exact.id === id) return { track: exact, exact: true };
  const byId = id ? tracks.find(track => track.id === id) : undefined;
  if (byId) return { track: byId, exact: true };
  if (tracks.length === 0) return null;
  let best = tracks[0]!;
  let bestScore = matchScore(audio, best);
  for (const track of tracks.slice(1, 5)) {
    const score = matchScore(audio, track);
    if (score > bestScore) { best = track; bestScore = score; }
  }
  return { track: best, exact: false };
}

/** "3:42", "1:02:05". */
export function durationText(ms: number | null | undefined): string | null {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return null;
  const seconds = Math.round(ms / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** The milliseconds of "3:42" or "1:02:05", or null. */
export function parseDuration(text: string | null | undefined): number | null {
  const match = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec((text ?? "").trim());
  if (!match) return null;
  return ((Number(match[1] ?? 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000;
}
