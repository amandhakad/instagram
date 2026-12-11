/**
 * music.youtube.com in the `ytmusic` context (decision-0017). Reads come from the `youtubei/v1`
 * answers the site's page receives and from its DOM; every action is a trusted tap on the site's
 * own control: a result's (or the player bar's) Action menu, "Save to playlist", then one
 * playlist of the site's dialog.
 *
 * UNCONFIRMED on a device: the row and player bar menu selectors, the "Save to playlist" dialog
 * (`ytmusic-add-to-playlist-renderer`, `ytmusic-playlist-add-to-option-renderer`), the
 * `playlist/get_add_to_playlist`, `browse/edit_playlist` and `account/account_menu` answers, and
 * whether a full page load's first results arrive as a tapped answer or only in the DOM.
 */
import type { CommandSteps, NetResponse, PageRuntime } from "hacklet/sdk/page";
import {
  MUSIC_FEEDS, parseDuration, queryKey, queryOfUrl, YOUTUBE_ID,
  type MusicAccount, type MusicPlaylist, type MusicReport, type MusicTrack, type PlaylistsValue, type TracksValue, type TrackValue,
} from "../../shared/music.ts";
import {
  ADD_MS, arr, at, clearMark, createWriteLog, https, lastToken, MARK, nextToken, num, obj, onDom, parseJson, str, tapMarked, textOf, valueFeed,
  type AddAnswer, type Json, type WriteLog,
} from "./common.ts";

const ROW = "ytmusic-responsive-list-item-renderer";
const MENU_BUTTON = "ytmusic-menu-renderer button[aria-label='Action menu'], ytmusic-menu-renderer tp-yt-paper-icon-button[aria-label='Action menu'], ytmusic-menu-renderer yt-button-shape button[aria-label='More actions']";
const MENU_ITEM = "ytmusic-menu-navigation-item-renderer, ytmusic-menu-service-item-renderer, ytmusic-toggle-menu-service-item-renderer";
const SAVE_ITEM = "Save to playlist";
const DIALOG = "ytmusic-add-to-playlist-renderer";
const OPTION = "ytmusic-playlist-add-to-option-renderer";
const PLAYER_BAR = "ytmusic-player-bar";

// ---- Answers -----------------------------------------------------------------------------------

const runsText = (value: unknown) => arr(at(value, "runs")).map(run => str(obj(run)?.text, 300) ?? "").join("").trim() || str(at(value, "simpleText"));

/** The thumbnail nearest 300 px wide of a `thumbnails` list. */
function thumbOf(value: unknown): string | null {
  let best: string | null = null;
  let distance = Infinity;
  for (const thumb of arr(value)) {
    const url = https(obj(thumb)?.url);
    if (!url) continue;
    const d = Math.abs((num(obj(thumb)?.width) ?? 300) - 300);
    if (d < distance) { best = url; distance = d; }
  }
  return best;
}

const pageTypeOf = (run: unknown) => str(at(run, "navigationEndpoint.browseEndpoint.browseEndpointContextSupportedConfigs.browseEndpointContextMusicConfig.pageType"));

/** A `musicResponsiveListItemRenderer` that is a song or a video, as a track. */
export function trackOfItem(item: unknown): (MusicTrack & { song: boolean }) | null {
  const node = obj(item);
  if (!node) return null;
  const columns = arr(node.flexColumns).map(column => at(column, "musicResponsiveListItemFlexColumnRenderer.text"));
  const titleRun = arr(at(columns[0], "runs"))[0];
  const id = str(at(node, "playlistItemData.videoId")) ?? str(at(titleRun, "navigationEndpoint.watchEndpoint.videoId"))
    ?? str(at(node, "overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint.watchEndpoint.videoId"));
  const title = runsText(columns[0]);
  if (!id || !YOUTUBE_ID.test(id) || !title) return null;
  const runs = columns.slice(1).flatMap(column => arr(at(column, "runs")));
  const artists = runs.filter(run => pageTypeOf(run) === "MUSIC_PAGE_TYPE_ARTIST").map(run => str(obj(run)?.text, 120)).filter((n): n is string => n !== null);
  const album = runs.filter(run => pageTypeOf(run) === "MUSIC_PAGE_TYPE_ALBUM").map(run => str(obj(run)?.text, 200))[0] ?? null;
  const texts = runs.map(run => str(obj(run)?.text, 60) ?? "");
  const duration = texts.map(text => parseDuration(text)).find(ms => ms !== null) ?? parseDuration(runsText(at(node, "fixedColumns.0.musicResponsiveListItemFixedColumnRenderer.text")));
  const type = str(at(titleRun, "navigationEndpoint.watchEndpoint.watchEndpointMusicSupportedConfigs.watchEndpointMusicConfig.musicVideoType"))
    ?? str(at(node, "overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.playNavigationEndpoint.watchEndpoint.watchEndpointMusicSupportedConfigs.watchEndpointMusicConfig.musicVideoType"));
  // Rows of the Songs shelf name no kind; the mixed results start with "Song" or "Video".
  const song = type === "MUSIC_VIDEO_TYPE_ATV" || texts[0] === "Song";
  if (artists.length === 0) {
    // Plain runs, " • " separated: "Song • Artist • Album • 3:42"; the first after the kind is the artist.
    const plain = texts.filter(text => text && text !== " • " && text !== "Song" && text !== "Video" && parseDuration(text) === null);
    if (plain[0]) artists.push(plain[0]);
  }
  return {
    id, title, artists, album, song,
    art: thumbOf(at(node, "thumbnail.musicThumbnailRenderer.thumbnail.thumbnails")),
    durationMs: duration ?? null,
    explicit: arr(node.badges).some(badge => str(at(badge, "musicInlineBadgeRenderer.icon.iconType")) === "MUSIC_EXPLICIT_BADGE"),
  };
}

/** The songs of a search answer, then its videos; the top result first. */
export function searchTracksOf(json: unknown): MusicTrack[] | null {
  if (!obj(at(json, "contents.tabbedSearchResultsRenderer")) && !obj(at(json, "continuationContents.musicShelfContinuation"))) return null;
  const songs: MusicTrack[] = [];
  const videos: MusicTrack[] = [];
  const seen = new Set<string>();
  const walk = (value: unknown, depth: number) => {
    if (depth > 14 || songs.length >= 20 || value === null || typeof value !== "object") return;
    if (Array.isArray(value)) { for (const item of value) walk(item, depth + 1); return; }
    const node = value as Json;
    const item = obj(node.musicResponsiveListItemRenderer);
    if (item) {
      const track = trackOfItem(item);
      if (track && !seen.has(track.id)) {
        seen.add(track.id);
        const { song, ...rest } = track;
        (song ? songs : videos).push(rest);
      }
      return;
    }
    const card = obj(node.musicCardShelfRenderer);
    if (card) {
      const id = str(at(card, "title.runs.0.navigationEndpoint.watchEndpoint.videoId"));
      const title = runsText(card.title);
      if (id && YOUTUBE_ID.test(id) && title && !seen.has(id)) {
        seen.add(id);
        const runs = arr(at(card, "subtitle.runs"));
        songs.push({
          id, title,
          artists: runs.filter(run => pageTypeOf(run) === "MUSIC_PAGE_TYPE_ARTIST").map(run => str(obj(run)?.text, 120)).filter((n): n is string => n !== null),
          album: runs.filter(run => pageTypeOf(run) === "MUSIC_PAGE_TYPE_ALBUM").map(run => str(obj(run)?.text, 200))[0] ?? null,
          art: thumbOf(at(card, "thumbnail.musicThumbnailRenderer.thumbnail.thumbnails")),
          durationMs: runs.map(run => parseDuration(str(obj(run)?.text, 20))).find(ms => ms !== null) ?? null,
          explicit: false,
        });
      }
    }
    for (const child of Object.values(node)) walk(child, depth + 1);
  };
  walk(json, 0);
  return [...songs, ...videos].slice(0, 20);
}

/** The track of a `player` answer (`videoDetails`). */
function playerTrackOf(json: unknown): MusicTrack | null {
  const details = obj(at(json, "videoDetails"));
  const id = str(details?.videoId);
  const title = str(details?.title);
  if (!details || !id || !YOUTUBE_ID.test(id) || !title) return null;
  const seconds = num(details.lengthSeconds);
  return {
    id, title,
    artists: [str(details.author, 120)?.replace(/ - Topic$/, "")].filter((n): n is string => !!n),
    album: null,
    art: thumbOf(at(details, "thumbnail.thumbnails")),
    durationMs: seconds ? seconds * 1000 : null,
    explicit: false,
  };
}

/** The playlists a `get_add_to_playlist` answer offers, with whether each holds the track already. */
function addOptionsOf(json: unknown): (MusicPlaylist & { holds: boolean })[] | null {
  const renderer = arr(at(json, "contents")).map(item => obj(at(item, "addToPlaylistRenderer"))).find(Boolean);
  if (!renderer) return null;
  return arr(renderer.playlists).map((item): (MusicPlaylist & { holds: boolean }) | null => {
    const option = obj(at(item, "playlistAddToOptionRenderer"));
    const id = str(option?.playlistId);
    const title = runsText(option?.title);
    if (!option || !id || !title) return null;
    return {
      id, title,
      art: thumbOf(at(option, "thumbnail.thumbnails", "thumbnailRenderer.musicThumbnailRenderer.thumbnail.thumbnails")),
      count: num(/(\d[\d,]*)/.exec(runsText(option.shortBylineText) ?? "")?.[1]?.replace(/,/g, "")),
      url: `https://music.youtube.com/playlist?list=${encodeURIComponent(id)}`,
      holds: str(option.containsSelectedVideos) === "ALL",
    };
  }).filter((option): option is MusicPlaylist & { holds: boolean } => option !== null);
}

/** What an `edit_playlist` answer says of an add, or null for any other response. */
export function addAnswerOf(response: NetResponse): AddAnswer | null {
  if (!/\/youtubei\/v1\/browse\/edit_playlist/.test(response.url)) return null;
  if (response.status < 200 || response.status >= 300) return { ok: false, error: `http ${response.status}` };
  const json = obj(parseJson(response.body));
  const status = str(json?.status);
  if (status === "STATUS_SUCCEEDED") return { ok: true };
  const text = JSON.stringify(json ?? {}).slice(0, 4000);
  if (/already/i.test(text)) return { ok: false, duplicate: true, error: "duplicate" };
  return { ok: false, error: status ?? "no status" };
}

function accountMenuOf(json: unknown): { name: string | null; avatar: string | null } | null {
  let found: Json | null = null;
  const walk = (value: unknown, depth: number) => {
    if (found || depth > 12 || value === null || typeof value !== "object") return;
    const node = value as Json;
    if (obj(node.activeAccountHeaderRenderer)) { found = obj(node.activeAccountHeaderRenderer); return; }
    for (const child of Object.values(node)) walk(child, depth + 1);
  };
  walk(json, 0);
  if (!found) return null;
  return { name: runsText((found as Json).accountName), avatar: thumbOf(at(found, "accountPhoto.thumbnails")) };
}

// ---- The page ----------------------------------------------------------------------------------

function accountOf(doc: Document, profile: { name: string | null; avatar: string | null }): MusicAccount | null {
  if (doc.readyState === "loading") return null;
  const avatar = doc.querySelector("ytmusic-settings-button img, ytmusic-settings-button yt-img-shadow img");
  if (avatar) return { signedIn: true, name: profile.name, avatar: profile.avatar ?? https(avatar.getAttribute("src")) };
  if (doc.querySelector("a.sign-in-link, ytmusic-nav-bar a[href*='ServiceLogin'], a[href*='accounts.google.com/ServiceLogin']")) return { signedIn: false, name: null, avatar: null };
  return null;
}

const videoIdOf = (href: string | null | undefined) => /[?&]v=([0-9A-Za-z_-]{11})/.exec(href ?? "")?.[1] ?? null;

/** The result rows of the search page, for a search whose answer was not tapped. */
function rowsOf(doc: Document): MusicTrack[] {
  const out: MusicTrack[] = [];
  for (const row of doc.querySelectorAll(`ytmusic-card-shelf-renderer, ${ROW}`)) {
    const link = row.querySelector("a[href*='watch?v=']");
    const id = videoIdOf(link?.getAttribute("href"));
    if (!id || out.some(track => track.id === id)) continue;
    const title = textOf(row.querySelector(".title a, .title, yt-formatted-string.title") ?? link, 200);
    if (!title) continue;
    const artists = [...row.querySelectorAll(".secondary-flex-columns a[href*='channel/'], .subtitle a[href*='channel/']")].map(a => textOf(a, 120)).filter(Boolean);
    const album = textOf(row.querySelector("a[href*='browse/MPRE']"), 200) || null;
    const texts = (textOf(row.querySelector(".secondary-flex-columns, .subtitle"), 300) ?? "").split(" • ");
    out.push({
      id, title, artists, album,
      art: https(row.querySelector("img")?.getAttribute("src")),
      durationMs: texts.map(text => parseDuration(text)).find(ms => ms !== null) ?? null,
      explicit: !!row.querySelector("[aria-label='Explicit']"),
    });
    if (out.length >= 20) break;
  }
  return out;
}

const dialogOf = (doc: Document) => [...doc.querySelectorAll(DIALOG)].find(dialog => dialog.querySelector(OPTION)) ?? null;
const optionTitle = (option: Element) => textOf(option.querySelector("#title, .title, yt-formatted-string") ?? option, 200);

// ---- Start and commands ------------------------------------------------------------------------

let writes: WriteLog | null = null;
let offered: (MusicPlaylist & { holds: boolean })[] = [];
let menuTrack: string | null = null;
let pendingAdd: { token: string; title: string } | null = null;

export function startYtmusic(page: PageRuntime): void {
  page.net.block({ types: ["media", "font"] });
  writes = createWriteLog(page, MUSIC_FEEDS.writes);
  const account = valueFeed<MusicAccount>(page, MUSIC_FEEDS.account);
  const tracks = valueFeed<TracksValue>(page, MUSIC_FEEDS.tracks);
  const track = valueFeed<TrackValue>(page, MUSIC_FEEDS.track);
  const playlists = valueFeed<PlaylistsValue>(page, MUSIC_FEEDS.playlists);
  const profile = { name: null as string | null, avatar: null as string | null };
  let tappedQuery: string | null = null;
  let tappedTrack: string | null = null;

  page.net.tap(["/youtubei/v1/"], response => {
    const answer = addAnswerOf(response);
    if (answer) { writes?.receive(answer); return; }
    if (response.status < 200 || response.status >= 300 || response.body.length > 3_000_000) return;
    const json = parseJson(response.body);
    if (!json) return;
    if (/\/search/.test(response.url)) {
      const found = searchTracksOf(json);
      const query = queryOfUrl(page.location.href);
      if (found && query && !/continuation=|ctoken=/.test(response.url)) {
        tappedQuery = queryKey(query);
        tracks.set({ query: tappedQuery, tracks: found, none: found.length === 0 });
      }
    } else if (/\/player/.test(response.url)) {
      const one = playerTrackOf(json);
      if (one) { tappedTrack = one.id; track.set({ id: one.id, track: one }); }
    } else if (/get_add_to_playlist/.test(response.url)) {
      offered = addOptionsOf(json) ?? offered;
    } else if (/account_menu/.test(response.url)) {
      const me = accountMenuOf(json);
      if (me) { profile.name = me.name ?? profile.name; profile.avatar = me.avatar ?? profile.avatar; }
    }
  });

  onDom(page, doc => {
    const href = doc.location.href;
    account.set(accountOf(doc, profile));
    const query = queryOfUrl(href);
    if (query && tappedQuery !== queryKey(query)) {
      const rows = rowsOf(doc);
      const none = rows.length === 0 && !!doc.querySelector("ytmusic-message-renderer, yt-formatted-string.text[id='no-results']");
      if (rows.length || none) tracks.set({ query: queryKey(query), tracks: rows, none });
    }
    const id = /\/watch/.test(new URL(href).pathname) ? videoIdOf(href) : null;
    if (id && tappedTrack !== id) {
      const bar = doc.querySelector(PLAYER_BAR);
      const title = textOf(bar?.querySelector(".title"), 200);
      if (title) {
        track.set({ id, track: {
          id, title,
          artists: [...(bar?.querySelectorAll(".byline a[href*='channel/']") ?? [])].map(a => textOf(a, 120)).filter(Boolean),
          album: textOf(bar?.querySelector(".byline a[href*='browse/MPRE']"), 200) || null,
          art: https(bar?.querySelector("img.image, img")?.getAttribute("src")),
          durationMs: null, explicit: false,
        } });
      }
    }
    const dialog = dialogOf(doc);
    playlists.set(dialog ? {
      track: menuTrack,
      items: [...dialog.querySelectorAll(OPTION)].map(option => {
        const title = optionTitle(option);
        const known = offered.find(item => item.title === title);
        if (known) { const { holds: _holds, ...rest } = known; return rest; }
        return { id: title, title, art: https(option.querySelector("img")?.getAttribute("src")), count: null, url: null };
      }).filter(item => item.title),
    } : { track: null, items: [] });
    if (pendingAdd && writes) {
      const toast = textOf(doc.querySelector("tp-yt-paper-toast#toast, ytmusic-notification-action-renderer, yt-notification-action-renderer"), 300);
      if (/already/i.test(toast)) { writes.settle(pendingAdd.token, { ok: false, duplicate: true, error: "duplicate" }); pendingAdd = null; }
      else if (toast.toLowerCase().includes(`saved to ${pendingAdd.title}`.toLowerCase()) || toast.toLowerCase().includes(`added to ${pendingAdd.title}`.toLowerCase())) {
        writes.settle(pendingAdd.token, { ok: true });
        pendingAdd = null;
      }
    }
  });
}

const report = (status: MusicReport["status"], dryRun: boolean, reason?: string): MusicReport => ({ dryRun, status, ...(reason ? { reason } : {}) });

const signedOut = (doc: Document) => !doc.querySelector("ytmusic-settings-button img")
  && !!doc.querySelector("a.sign-in-link, ytmusic-nav-bar a[href*='ServiceLogin']");

interface TrackArgs { id?: unknown; dryRun?: unknown }
interface AddArgs extends TrackArgs { playlist?: unknown }

/** The Action menu buttons for video `id`: the result rows that link to it, or the player bar on its watch page. */
function menuButtonsFor(doc: Document, id: string): Element[] {
  const rows = [...doc.querySelectorAll(ROW)].filter(row => videoIdOf(row.querySelector("a[href*='watch?v=']")?.getAttribute("href")) === id);
  const fromRows = rows.map(row => row.querySelector(MENU_BUTTON)).filter((b): b is Element => b !== null);
  if (fromRows.length) return fromRows.slice(0, 1); // the same song in two shelves is one target
  if (videoIdOf(doc.location.href) === id) return [...doc.querySelectorAll(`${PLAYER_BAR} ${MENU_BUTTON.split(", ").join(`, ${PLAYER_BAR} `)}`)];
  return [];
}

/** Opens the Action menu of the track, then "Save to playlist", whose dialog `music.playlists` then lists. */
export function openAdd(doc: Document, args: TrackArgs): MusicReport | CommandSteps | { satisfied: true } {
  const dryRun = args?.dryRun === true;
  const id = typeof args?.id === "string" && YOUTUBE_ID.test(args.id) ? args.id : null;
  if (!id) return report("bad-args", dryRun, "no video id");
  if (signedOut(doc)) return report("signed-out", dryRun);
  if (dialogOf(doc) && menuTrack === id) return { satisfied: true };
  const buttons = menuButtonsFor(doc, id);
  if (buttons.length !== 1) return report(buttons.length ? "ambiguous" : "no-control", dryRun, `${buttons.length} Action menus for the track`);
  if (dryRun) return report("would-click", true);
  clearMark(doc);
  const token = nextToken("menu");
  buttons[0]!.setAttribute(MARK, token);
  menuTrack = id;
  offered = [];
  return {
    steps: [
      tapMarked(token),
      { op: "wait", for: { target: { css: MENU_ITEM, text: SAVE_ITEM, exact: true }, state: "visible" }, timeoutMs: 3000 },
      { op: "click", target: { css: `tp-yt-iron-dropdown:not([aria-hidden=true]) :is(${MENU_ITEM})`, text: SAVE_ITEM, exact: true, strict: true }, input: "trusted", timeoutMs: 2000 },
    ],
    until: now => dialogOf(now) !== null,
    deadlineMs: 9000,
  };
}

/** Taps the one playlist of the open dialog titled `playlist`, once, and waits for the site's answer. */
export function add(doc: Document, args: AddArgs): MusicReport | CommandSteps {
  const dryRun = args?.dryRun === true;
  const title = typeof args?.playlist === "string" ? args.playlist.trim() : "";
  if (!title) return report("bad-args", dryRun, "no playlist");
  if (signedOut(doc)) return report("signed-out", dryRun);
  const dialog = dialogOf(doc);
  if (!dialog) return report("not-found", dryRun, "the playlist dialog is not open");
  if (offered.find(item => item.title === title)?.holds) return report("satisfied", dryRun, "the playlist holds the track");
  const matches = [...dialog.querySelectorAll(OPTION)].filter(option => optionTitle(option) === title);
  if (matches.length !== 1) return report(matches.length ? "ambiguous" : "not-found", dryRun, `${matches.length} playlists titled so`);
  const control = matches[0]!.querySelector("button, #button, tp-yt-paper-item") ?? matches[0]!;
  if (dryRun) return report("would-click", true);
  clearMark(doc);
  const token = nextToken("add");
  control.setAttribute(MARK, token);
  writes?.expect(token);
  pendingAdd = { token, title };
  setTimeout(() => clearMark(doc, token), ADD_MS + 1000);
  return { steps: [tapMarked(token)], until: () => writes?.resultOf(token) != null, deadlineMs: ADD_MS };
}

/** YouTube Music has no Liked Songs to save to here: its like is a rating, which the applet does not set. */
export function like(_doc: Document, args: TrackArgs): MusicReport {
  return report("no-control", args?.dryRun === true, "YouTube Music saves through playlists only");
}

export function result(doc: Document) {
  clearMark(doc);
  const token = lastToken("add");
  const write = token ? writes?.resultOf(token) ?? null : null;
  if (token) writes?.end(token);
  return { token, write };
}

/** Closes the dialog or menu without adding. */
export function close(doc: Document): CommandSteps | { satisfied: true } {
  pendingAdd = null;
  menuTrack = null;
  const open = () => !!dialogOf(doc) || !!doc.querySelector("tp-yt-iron-dropdown:not([aria-hidden=true]) ytmusic-menu-popup-renderer");
  if (!open()) return { satisfied: true };
  return { steps: [{ op: "press", key: "Escape" }], until: now => !dialogOf(now), deadlineMs: 2000 };
}
