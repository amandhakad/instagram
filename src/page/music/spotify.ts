/**
 * open.spotify.com in the `spotify` context (decision-0017). Reads come from the responses the
 * web player receives (`api-partner.spotify.com/pathfinder/`, `spclient`) and from its DOM; every
 * action is a trusted tap on the player's own control. The knowledge of the player is the Spotify
 * applet's (`nirvana-applets/spotify`, `src/page/normalize.ts`, `src/adapter/`), and as there the
 * response shapes are walked by shape where the device did not record them.
 *
 * UNCONFIRMED on a device: the track page's More options button and its menu, the "Add to playlist"
 * submenu (items, "New playlist", "Find a playlist"), the "Already added" dialog, the "Added to"
 * toast, the pathfinder playlist write (`addToPlaylist`) and the library shapes giving covers and
 * counts.
 */
import type { CommandSteps, NetResponse, PageRuntime } from "hacklet/sdk/page";
import {
  MUSIC_FEEDS, queryKey, queryOfUrl, SPOTIFY_ID,
  type MusicAccount, type MusicPlaylist, type MusicReport, type MusicTrack, type PlaylistsValue, type TracksValue, type TrackValue,
} from "../../shared/music.ts";
import {
  ADD_MS, arr, at, clearMark, createWriteLog, https, lastToken, MARK, nextToken, num, obj, onDom, parseJson, str, tapMarked, textOf, valueFeed,
  type AddAnswer, type Json, type WriteLog,
} from "./common.ts";

const MAIN = "#main, main, body";
const MORE = "button[data-testid=more-button], button[aria-label^='More options for']";
const MENU = "#context-menu, [data-testid=context-menu], [role=menu]";
const ITEM = "[role=menuitem], [role=menuitemcheckbox]";
const ADD_ITEM = "Add to playlist";
/** Items of the playlist submenu that are not playlists. */
const NOT_PLAYLIST = /^(new playlist|create playlist|find a playlist|add to playlist|search)$/i;
const TOAST = "[data-testid=toast], [role=status], [role=alert], .encore-announcement, [data-encore-id=snackbar]";

// ---- Responses ---------------------------------------------------------------------------------

/** The image of a `sources` list nearest 300 px wide. */
function imageOf(value: unknown, want = 300): string | null {
  const sources = Array.isArray(value) ? value : arr(at(value, "sources", "items.0.sources", "data.sources"));
  let best: string | null = null;
  let distance = Infinity;
  for (const source of sources) {
    const url = https(obj(source)?.url);
    if (!url) continue;
    const width = num(obj(source)?.width);
    const d = width === null ? 1000 : Math.abs(width - want);
    if (d < distance) { best = url; distance = d; }
  }
  return best;
}

/** `GraphQL` objects often come wrapped as `{ __typename: "…ResponseWrapper", data: {…} }`. */
function unwrap(value: unknown): Json | null {
  let node = obj(value);
  for (let depth = 0; depth < 3 && node; depth++) {
    const type = str(node.__typename) ?? "";
    if (/Wrapper$/.test(type) || (!node.uri && obj(node.data))) node = obj(node.data);
    else break;
  }
  return node;
}

const idOfUri = (uri: unknown, kind: string) => {
  const match = new RegExp(`^spotify:${kind}:([0-9A-Za-z]{22})$`).exec(str(uri) ?? "");
  return match ? match[1]! : null;
};

/** A track object of a response (`uri`, `name`, `artists`, `albumOfTrack`, `duration`, `contentRating`). */
export function trackOf(value: unknown): MusicTrack | null {
  const data = unwrap(value);
  const id = idOfUri(data?.uri, "track") ?? (SPOTIFY_ID.test(str(data?.id) ?? "") ? str(data?.id) : null);
  const title = str(data?.name);
  if (!data || !id || !title) return null;
  const artists = arr(at(data, "artists.items", "firstArtist.items", "otherArtists.items"))
    .map(artist => str(at(artist, "profile.name", "name"), 120)).filter((name): name is string => name !== null);
  return {
    id,
    title,
    artists,
    album: str(at(data, "albumOfTrack.name", "album.name")),
    art: imageOf(at(data, "albumOfTrack.coverArt.sources", "album.coverArt.sources", "coverArt.sources")),
    durationMs: num(at(data, "duration.totalMilliseconds", "trackDuration.totalMilliseconds", "duration_ms")),
    explicit: str(at(data, "contentRating.label")) === "EXPLICIT",
  };
}

/** The tracks of a `searchV2` answer, the top result first when it is a track. */
export function searchTracksOf(json: unknown): MusicTrack[] | null {
  const root = obj(at(json, "data.searchV2"));
  if (!root) return null;
  const found = new Map<string, MusicTrack>();
  const add = (value: unknown) => {
    const track = trackOf(value);
    if (track && !found.has(track.id) && found.size < 20) found.set(track.id, track);
  };
  for (const item of arr(at(root, "topResultsV2.itemsV2", "topResults.itemsV2"))) add(at(item, "item.data", "item"));
  for (const item of arr(at(root, "tracksV2.items", "tracks.items"))) add(at(item, "item.data", "item", "track", "data"));
  return [...found.values()];
}

/** The account's playlists from a library answer, by id: covers and counts for the menu's items. */
function playlistsOf(json: unknown): MusicPlaylist[] {
  const items = arr(at(json, "data.me.libraryV3.items", "data.me.library.items"));
  const out: MusicPlaylist[] = [];
  for (const entry of items) {
    const data = unwrap(at(entry, "item.data", "item"));
    const id = idOfUri(data?.uri ?? at(entry, "item._uri"), "playlist");
    const title = str(data?.name);
    if (!id || !title) continue;
    out.push({
      id, title,
      art: imageOf(at(data, "images.items.0.sources", "images.items.0")),
      count: num(at(data, "content.totalCount", "totalCount")),
      url: `https://open.spotify.com/playlist/${id}`,
    });
  }
  return out;
}

/** A pathfinder data root or error path of a playlist write. */
const PLAYLIST_WRITE = /^(add|addTo|addItemsTo)(Playlist|PlaylistItems|ItemsToPlaylist)/i;
/** A library (Liked Songs) write. */
const LIBRARY_WRITE = /^(add|save)[A-Za-z]*?(Library|Libraries)/;

/** What a tapped response says of an add, or null for any other response. */
export function addAnswerOf(response: NetResponse): AddAnswer | null {
  let url: URL;
  try { url = new URL(response.url); } catch { return null; }
  if (url.protocol !== "https:" || !/(^|\.)spotify\.com$/.test(url.hostname)) return null;
  const failed = response.status < 200 || response.status >= 300;
  if (url.pathname.startsWith("/pathfinder/")) {
    if (response.method === "GET") return null;
    const json = obj(parseJson(response.body));
    const roots = Object.keys(obj(json?.data) ?? {});
    const errors = arr(json?.errors);
    const errorRoot = errors.map(error => str(arr(obj(error)?.path)[0])).find(Boolean) ?? null;
    const root = roots.find(key => PLAYLIST_WRITE.test(key) || LIBRARY_WRITE.test(key)) ?? (errorRoot && (PLAYLIST_WRITE.test(errorRoot) || LIBRARY_WRITE.test(errorRoot)) ? errorRoot : null);
    if (!root) return failed && /playlist/i.test(response.body.slice(0, 500)) ? { ok: false, error: `http ${response.status}`, weak: true } : null;
    if (failed || errors.length) return { ok: false, error: str(obj(errors[0])?.message, 120) ?? `http ${response.status}` };
    return { ok: true };
  }
  if (/\/playlist\/v2\/playlist\/[^/]+\/changes$/.test(url.pathname) && response.method === "POST") {
    return failed ? { ok: false, error: `http ${response.status}` } : { ok: true };
  }
  if (url.pathname.startsWith("/collection/v2/write") && response.method === "POST") {
    return failed ? { ok: false, error: `http ${response.status}` } : { ok: true };
  }
  return null;
}

// ---- The page ----------------------------------------------------------------------------------

function accountOf(doc: Document, profile: { name: string | null; avatar: string | null }): MusicAccount | null {
  if (doc.readyState === "loading") return null;
  const widget = doc.querySelector("[data-testid=user-widget-link], button[data-testid=user-widget-link]");
  const signedIn = !!(widget || doc.querySelector("[data-testid=gears-button], [data-testid=floating-now-playing-bar] [data-testid=add-button]"));
  if (signedIn) {
    const label = str(widget?.getAttribute("aria-label"), 120);
    const img = widget?.querySelector("img")?.getAttribute("src");
    return { signedIn: true, name: profile.name ?? label, avatar: profile.avatar ?? https(img) };
  }
  if (doc.querySelector("[data-testid=login-button], [data-testid=signup-button], a[href*='accounts.spotify.com'][href*='login']")) {
    return { signedIn: false, name: null, avatar: null };
  }
  return null;
}

/** The track rows of the search page, for a search whose answer was not tapped. */
function rowsOf(doc: Document): MusicTrack[] {
  const out: MusicTrack[] = [];
  for (const row of doc.querySelectorAll("[data-testid=tracklist-row], [data-testid=track-row]")) {
    const link = row.querySelector("a[href*='/track/']");
    const id = /\/track\/([0-9A-Za-z]{22})/.exec(link?.getAttribute("href") ?? "")?.[1];
    const title = textOf(link, 200);
    if (!id || !title || out.some(track => track.id === id)) continue;
    const artists = [...row.querySelectorAll("a[href*='/artist/']")].map(a => textOf(a, 120)).filter(Boolean);
    const album = textOf(row.querySelector("a[href*='/album/']"), 200) || null;
    const time = [...row.querySelectorAll("div, span")].map(node => node.childElementCount === 0 ? textOf(node, 10) : "").find(text => /^\d{1,2}:\d{2}$/.test(text));
    const [m, s] = (time ?? "").split(":").map(Number);
    out.push({
      id, title, artists, album,
      art: https(row.querySelector("img")?.getAttribute("src")),
      durationMs: time ? (m! * 60 + s!) * 1000 : null,
      explicit: !!row.querySelector("[aria-label='Explicit'], [title='Explicit']"),
    });
    if (out.length >= 20) break;
  }
  return out;
}

const trackIdOfUrl = (href: string) => /\/track\/([0-9A-Za-z]{22})/.exec(href)?.[1] ?? null;

/** The open menu (the last one, a submenu over its parent). */
const menus = (doc: Document) => [...doc.querySelectorAll(MENU)].filter(menu => menu.querySelector(ITEM));

/**
 * The items of the open "Add to playlist" submenu that are playlists, or null when it is not open:
 * the submenu is the menu that offers "New playlist" or a playlist filter.
 */
function menuPlaylists(doc: Document): Element[] | null {
  const sub = menus(doc).find(menu => [...menu.querySelectorAll(ITEM)].some(item => /^(new playlist|create playlist)$/i.test(textOf(item, 60)))
    || menu.querySelector("input[placeholder*='playlist' i]"));
  if (!sub) return null;
  return [...sub.querySelectorAll(ITEM)].filter(item => {
    const text = textOf(item, 200);
    return text && !NOT_PLAYLIST.test(text);
  });
}

const titleOf = (item: Element) => textOf(item.querySelector("span") ?? item, 200);

// ---- Start and commands ------------------------------------------------------------------------

let writes: WriteLog | null = null;
const playlistsSeen = new Map<string, MusicPlaylist>();
let menuTrack: string | null = null;
let pendingAdd: { token: string; title: string } | null = null;

export function startSpotify(page: PageRuntime): void {
  page.net.block({ types: ["media", "font"] });
  writes = createWriteLog(page, MUSIC_FEEDS.writes);
  const account = valueFeed<MusicAccount>(page, MUSIC_FEEDS.account);
  const tracks = valueFeed<TracksValue>(page, MUSIC_FEEDS.tracks);
  const track = valueFeed<TrackValue>(page, MUSIC_FEEDS.track);
  const playlists = valueFeed<PlaylistsValue>(page, MUSIC_FEEDS.playlists);
  const profile = { name: null as string | null, avatar: null as string | null };
  let tappedQuery: string | null = null;
  let tappedTrack: string | null = null;

  page.net.tap(["/pathfinder/", "spclient", "/collection/v2/", "/playlist/v2/"], response => {
    const answer = addAnswerOf(response);
    if (answer) { writes?.receive(answer); return; }
    if (response.status < 200 || response.status >= 300 || response.body.length > 2_000_000) return;
    const json = parseJson(response.body);
    if (!json) return;
    const found = searchTracksOf(json);
    const query = queryOfUrl(page.location.href);
    if (found && query) {
      tappedQuery = queryKey(query);
      tracks.set({ query: tappedQuery, tracks: found, none: found.length === 0 });
    }
    const union = at(json, "data.trackUnion");
    const one = union ? trackOf(union) : null;
    if (one) { tappedTrack = one.id; track.set({ id: one.id, track: one }); }
    const me = obj(at(json, "data.me.profile"));
    if (me) {
      profile.name = str(me.name ?? me.username, 120) ?? profile.name;
      profile.avatar = imageOf(at(me, "avatar.sources", "avatar")) ?? profile.avatar;
    }
    for (const playlist of playlistsOf(json)) playlistsSeen.set(playlist.title, playlist);
  });

  onDom(page, doc => {
    const href = doc.location.href;
    account.set(accountOf(doc, profile));
    const query = queryOfUrl(href);
    if (query && tappedQuery !== queryKey(query)) {
      const rows = rowsOf(doc);
      const none = rows.length === 0 && !!doc.querySelector("[data-testid=search-no-results], [data-testid=empty-state]");
      if (rows.length || none) tracks.set({ query: queryKey(query), tracks: rows, none });
    }
    const id = trackIdOfUrl(href);
    if (id && tappedTrack !== id) {
      const title = textOf(doc.querySelector(`${MAIN} h1`), 200);
      if (title) {
        track.set({ id, track: {
          id, title,
          artists: [...doc.querySelectorAll("[data-testid=creator-link], a[href*='/artist/']")].slice(0, 4).map(a => textOf(a, 120)).filter(Boolean),
          album: textOf(doc.querySelector("main a[href*='/album/']"), 200) || null,
          art: https(doc.querySelector("main img")?.getAttribute("src")),
          durationMs: null, explicit: false,
        } });
      }
    }
    const items = menuPlaylists(doc);
    playlists.set(items ? {
      track: menuTrack,
      items: items.map(item => {
        const title = titleOf(item);
        return playlistsSeen.get(title) ?? { id: title, title, art: https(item.querySelector("img")?.getAttribute("src")), count: null, url: null };
      }),
    } : { track: null, items: [] });
    // The player's own words settle a waiting add no response answered.
    if (pendingAdd && writes) {
      const pending = pendingAdd;
      const toast = [...doc.querySelectorAll(TOAST)].map(node => textOf(node, 200)).join(" ");
      if (/already (added|in)/i.test(toast) || [...doc.querySelectorAll("[role=dialog]")].some(d => /already added/i.test(textOf(d, 300)))) {
        writes.settle(pending.token, { ok: false, duplicate: true, error: "duplicate" });
        pendingAdd = null;
      } else if (toast.toLowerCase().includes(`added to ${pending.title}`.toLowerCase())) {
        writes.settle(pending.token, { ok: true });
        pendingAdd = null;
      }
    }
  });
}

const report = (status: MusicReport["status"], dryRun: boolean, reason?: string): MusicReport => ({ dryRun, status, ...(reason ? { reason } : {}) });

function signedOut(doc: Document): boolean {
  return !!doc.querySelector("[data-testid=login-button], a[href*='accounts.spotify.com'][href*='login']")
    && !doc.querySelector("[data-testid=user-widget-link]");
}

interface TrackArgs { id?: unknown; dryRun?: unknown }
interface AddArgs extends TrackArgs { playlist?: unknown }

/** Opens the track's menu and its "Add to playlist" submenu, whose items `music.playlists` then lists. */
export function openAdd(doc: Document, args: TrackArgs): MusicReport | CommandSteps | { satisfied: true } {
  const dryRun = args?.dryRun === true;
  const id = typeof args?.id === "string" && SPOTIFY_ID.test(args.id) ? args.id : null;
  if (!id) return report("bad-args", dryRun, "no track id");
  if (signedOut(doc)) return report("signed-out", dryRun);
  if (trackIdOfUrl(doc.location.href) !== id) return report("not-found", dryRun, "the page is not the track");
  if (menuPlaylists(doc) && menuTrack === id) return { satisfied: true };
  const buttons = [...doc.querySelectorAll(MORE)].filter(button =>
    !button.closest("[data-testid=tracklist-row], [data-testid=track-row], [data-testid=floating-now-playing-bar], [data-testid=now-playing-bar]"));
  if (buttons.length !== 1) return report(buttons.length ? "ambiguous" : "no-control", dryRun, `${buttons.length} More options buttons`);
  if (dryRun) return report("would-click", true);
  clearMark(doc);
  const token = nextToken("menu");
  buttons[0]!.setAttribute(MARK, token);
  menuTrack = id;
  return {
    steps: [
      tapMarked(token),
      { op: "wait", for: { target: { css: ITEM, text: ADD_ITEM, exact: true }, state: "visible" }, timeoutMs: 3000 },
      { op: "click", target: { css: ITEM, text: ADD_ITEM, exact: true, strict: true }, input: "trusted", timeoutMs: 2000 },
    ],
    until: now => menuPlaylists(now) !== null,
    deadlineMs: 8000,
  };
}

/** Taps the one playlist of the open submenu titled `playlist`, once, and waits for the player's answer. */
export function add(doc: Document, args: AddArgs): MusicReport | CommandSteps {
  const dryRun = args?.dryRun === true;
  const title = typeof args?.playlist === "string" ? args.playlist.trim() : "";
  if (!title) return report("bad-args", dryRun, "no playlist");
  if (signedOut(doc)) return report("signed-out", dryRun);
  const items = menuPlaylists(doc);
  if (!items) return report("not-found", dryRun, "the playlist menu is not open");
  const matches = items.filter(item => titleOf(item) === title);
  if (matches.length !== 1) return report(matches.length ? "ambiguous" : "not-found", dryRun, `${matches.length} items titled so`);
  if (dryRun) return report("would-click", true);
  clearMark(doc);
  const token = nextToken("add");
  matches[0]!.setAttribute(MARK, token);
  writes?.expect(token);
  pendingAdd = { token, title };
  setTimeout(() => clearMark(doc, token), ADD_MS + 1000);
  return { steps: [tapMarked(token)], until: () => writes?.resultOf(token) != null, deadlineMs: ADD_MS };
}

/** Saves the track to Liked Songs with the track page's own switch. */
export function like(doc: Document, args: TrackArgs): MusicReport | CommandSteps {
  const dryRun = args?.dryRun === true;
  const id = typeof args?.id === "string" && SPOTIFY_ID.test(args.id) ? args.id : null;
  if (!id) return report("bad-args", dryRun, "no track id");
  if (signedOut(doc)) return report("signed-out", dryRun);
  if (trackIdOfUrl(doc.location.href) !== id) return report("not-found", dryRun, "the page is not the track");
  const switches = [...doc.querySelectorAll("main [data-testid=add-button], main button[aria-label*='Liked Songs']")].filter(button =>
    !button.closest("[data-testid=tracklist-row], [data-testid=track-row], [data-testid=floating-now-playing-bar]"));
  if (switches.length !== 1) return report(switches.length ? "ambiguous" : "no-control", dryRun, `${switches.length} save switches`);
  const control = switches[0]!;
  const label = control.getAttribute("aria-label") ?? "";
  if (control.getAttribute("aria-checked") === "true" || /remove from/i.test(label)) return report("satisfied", dryRun);
  if (!/liked songs|save|add/i.test(label)) return report("no-control", dryRun, "the switch does not name Liked Songs");
  if (dryRun) return report("would-click", true);
  clearMark(doc);
  const token = nextToken("add");
  control.setAttribute(MARK, token);
  writes?.expect(token);
  setTimeout(() => clearMark(doc, token), ADD_MS + 1000);
  return {
    steps: [tapMarked(token)],
    until: now => {
      if (writes?.resultOf(token)) return true;
      const flipped = now.querySelector(`[${MARK}="${token}"]`)?.getAttribute("aria-checked") === "true";
      if (flipped && writes?.waiting() === 1) writes.settle(token, { ok: true });
      return flipped;
    },
    deadlineMs: ADD_MS,
  };
}

/** The answer to the last add or like, and clears the marks. */
export function result(doc: Document) {
  clearMark(doc);
  const token = lastToken("add");
  const write = token ? writes?.resultOf(token) ?? null : null;
  if (token) writes?.end(token);
  return { token, write };
}

/** Closes an open menu or dialog without adding: "Don't add" on a duplicate, else Escape. */
export function close(doc: Document): CommandSteps | { satisfied: true } {
  pendingAdd = null;
  menuTrack = null;
  const dialog = [...doc.querySelectorAll("[role=dialog]")].find(d => /already added/i.test(textOf(d, 300)));
  if (dialog) return { steps: [{ op: "click", target: { css: "[role=dialog] button", text: "Don't add", exact: true, strict: true }, timeoutMs: 1500 }], deadlineMs: 3000 };
  if (menus(doc).length === 0) return { satisfied: true };
  return { steps: [{ op: "press", key: "Escape" }], until: now => menus(now).length === 0, deadlineMs: 2000 };
}
