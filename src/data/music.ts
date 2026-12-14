/**
 * Adding a reel's or post's song to a Spotify or YouTube Music playlist (decision-0017), without a
 * UI framework. The sheet's state lives here, so it outlives the screen that opened it, and the
 * connect flow, which shows a service's website, returns to it.
 *
 * Every read is a feed of the service's page module (`src/page/music/`) and every action one of its
 * commands, which tap the site's own controls in the service's hidden context. The applet sends no
 * request of its own to either site. An add is sent once: it ends `ok`, `duplicate`, `failed` or
 * `unknown`, and only the person's Retry sends it again, after a `failed`.
 */
import type { Hacklet } from "hacklet/sdk";
import { feedStore, type FeedSnapshot, type FeedStore, type Store } from "hacklet/sdk/data";
import { putDocument } from "../alerts/put.ts";
import {
  bestMatch, isService, MUSIC_FEEDS, queryKey, queryOf, searchUrl, SERVICE_IDS, SERVICES, trackUrl,
  type AudioInfo, type MusicAccount, type MusicPlaylist, type MusicReport, type MusicTrack, type MusicWrite, type PlaylistsValue,
  type ServiceId, type TracksValue, type TrackValue,
} from "../shared/music.ts";

/** Search results not here after this long show as slow, with Retry. */
export const SLOW_MS = 9000;
/** ... and as unreadable (the site changed, or no network) after this long. */
const GIVE_UP_MS = 25_000;
/** How long the site's add menu gets to open. */
const MENU_MS = 12_000;
/** An add's deadline: the page module waits 9 s for the site's answer. */
const ADD_DEADLINE_MS = 12_000;
/** The id of the pinned Liked Songs entry. */
export const LIKED = "liked";

export type SearchPhase = "idle" | "loading" | "slow" | "ready" | "none" | "error";
export type MenuPhase = "idle" | "loading" | "ready" | "error";
export type AddPhase = "adding" | "ok" | "duplicate" | "failed" | "unknown";

export interface AddState {
  playlist: MusicPlaylist;
  phase: AddPhase;
  message: string | null;
  at: number;
}

/** What the sheet shows of one service. */
export interface ServiceFlow {
  /** The query searched, `queryKey`'d. */
  query: string | null;
  search: SearchPhase;
  tracks: MusicTrack[];
  /** The match the sheet proposes, and whether Instagram's provider id named it. */
  best: { track: MusicTrack; exact: boolean } | null;
  /** The track the person chose among the results, else the best match. */
  chosen: MusicTrack | null;
  menu: MenuPhase;
  playlists: MusicPlaylist[];
  add: AddState | null;
  /** Why the flow stopped, for the inline error. */
  error: string | null;
}

/** Last known account of each service, stored, so the switcher shows it before the site loads. */
export type KnownAccounts = Partial<Record<ServiceId, MusicAccount & { at: number }>>;

export interface MusicState {
  /** The song the sheet is open for, or null while it is closed. */
  audio: AudioInfo | null;
  service: ServiceId;
  /** The stored preference was read. */
  loaded: boolean;
  accounts: KnownAccounts;
  flows: Record<ServiceId, ServiceFlow>;
  /** The service whose website the connect flow shows, or null. */
  connecting: ServiceId | null;
}

const EMPTY_FLOW: ServiceFlow = Object.freeze({
  query: null, search: "idle", tracks: [], best: null, chosen: null, menu: "idle", playlists: [], add: null, error: null,
}) as ServiceFlow;

const COLLECTION = "music";
const KEY = "prefs";

interface Feeds {
  account: FeedStore<never, MusicAccount>;
  tracks: FeedStore<never, TracksValue>;
  track: FeedStore<never, TrackValue>;
  playlists: FeedStore<never, PlaylistsValue>;
  writes: FeedStore<MusicWrite, never>;
}

export interface MusicData extends Store<MusicState> {
  /** Opens the sheet for `audio`, and starts the search on the chosen service. */
  open(audio: AudioInfo): void;
  close(): void;
  /** Chooses the service, remembered in applet storage. */
  choose(service: ServiceId): void;
  /** The service's account as its page says it now, else as last known; null while unknown. */
  account(service: ServiceId): MusicAccount | null;
  /** The service's feeds, for the components that read them directly. */
  feeds(service: ServiceId): Feeds;
  /** Searches again, or opens the chosen track's add menu again, after an error. */
  retry(service: ServiceId): void;
  /** Takes `track` instead of the best match. */
  pick(service: ServiceId, track: MusicTrack): void;
  /** Adds the chosen track to `playlist`, once. */
  add(service: ServiceId, playlist: MusicPlaylist): Promise<AddPhase>;
  /** The connect flow marks the service shown (and clears it on Done). */
  setConnecting(service: ServiceId | null): void;
  /** Running while a command runs or the sheet is open: the contexts to keep held. */
  readonly running: Store<ReadonlySet<ServiceId>>;
  /** Closes the watches, when Hacklet retires the document. */
  dispose(): void;
}

/** Step failures that prove the click was never sent. */
const NO_CLICK = new Set(["TARGET_NOT_FOUND", "NOT_ACTIONABLE", "AMBIGUOUS_TARGET", "INVALID_STEPS", "INVALID_ARGUMENT", "PRECONDITION_FAILED"]);

/** The music data of the applet, created once per connection. */

export function createMusicData(hacklet: Hacklet): MusicData {
  const listeners = new Set<() => void>();
  let state: MusicState = {
    audio: null, service: "spotify", loaded: false, accounts: {}, connecting: null,
    flows: { spotify: EMPTY_FLOW, ytmusic: EMPTY_FLOW },
  };
  const emit = () => { for (const listener of listeners) listener(); };
  const set = (change: Partial<MusicState>) => { state = { ...state, ...change }; emit(); };
  const setFlow = (service: ServiceId, change: Partial<ServiceFlow>) => {
    state = { ...state, flows: { ...state.flows, [service]: { ...state.flows[service], ...change } } };
    emit();
  };

  let runningSet: ReadonlySet<ServiceId> = new Set();
  const runningListeners = new Set<() => void>();
  const busy = new Map<ServiceId, number>();
  const setBusy = (service: ServiceId, delta: number) => {
    busy.set(service, Math.max(0, (busy.get(service) ?? 0) + delta));
    const next = new Set(SERVICE_IDS.filter(id => (busy.get(id) ?? 0) > 0 || (state.audio !== null && state.audio.kind === "song" && id === state.service)));
    if (next.size !== runningSet.size || [...next].some(id => !runningSet.has(id))) {
      runningSet = next;
      for (const listener of runningListeners) listener();
    }
  };

  // ---- Storage ----
  const save = () => {
    const value = { service: state.service, accounts: state.accounts };
    putDocument(hacklet.storage, COLLECTION, KEY, value).catch(() => hacklet.debug("music.prefs", { saved: false }));
  };
  hacklet.storage.get(COLLECTION, KEY).then(({ document }) => {
    const value = document?.value as { service?: unknown; accounts?: unknown } | undefined;
    const accounts: KnownAccounts = {};
    const stored = value?.accounts && typeof value.accounts === "object" ? value.accounts as Record<string, unknown> : {};
    for (const id of SERVICE_IDS) {
      const a = stored[id] as Partial<MusicAccount & { at: number }> | undefined;
      if (a && typeof a.signedIn === "boolean") accounts[id] = { signedIn: a.signedIn, name: typeof a.name === "string" ? a.name : null, avatar: typeof a.avatar === "string" ? a.avatar : null, at: Number(a.at) || 0 };
    }
    set({ loaded: true, accounts: { ...accounts, ...state.accounts }, service: isService(value?.service) && !state.audio ? value.service : state.service });
  }, () => set({ loaded: true }));

  // ---- Feeds ----
  const opened = new Map<ServiceId, Feeds>();
  const offs = new Map<ServiceId, () => void>();
  const checks = new Map<ServiceId, () => void>();
  const feeds = (service: ServiceId): Feeds => {
    let found = opened.get(service);
    if (found) return found;
    const context = hacklet.context(service);
    found = {
      account: feedStore<never, MusicAccount>(context, MUSIC_FEEDS.account),
      tracks: feedStore<never, TracksValue>(context, MUSIC_FEEDS.tracks),
      track: feedStore<never, TrackValue>(context, MUSIC_FEEDS.track),
      playlists: feedStore<never, PlaylistsValue>(context, MUSIC_FEEDS.playlists),
      writes: feedStore<MusicWrite, never>(context, MUSIC_FEEDS.writes),
    };
    opened.set(service, found);
    const f = found;
    // The account, as the page says it, is remembered for the switcher; signing out mid-flow resets it.
    const onAccount = () => {
      const value = f.account.getSnapshot().value;
      if (!value) return;
      const before = state.accounts[service];
      if (!before || before.signedIn !== value.signedIn || before.name !== value.name || before.avatar !== value.avatar) {
        set({ accounts: { ...state.accounts, [service]: { ...value, at: Date.now() } } });
        save();
      }
      if (!value.signedIn && state.flows[service] !== EMPTY_FLOW) setFlow(service, { ...EMPTY_FLOW });
      if (value.signedIn && state.audio && state.flows[service].search === "idle" && state.service === service) void search(service);
    };
    const onTracks = () => {
      const flow = state.flows[service];
      const value = f.tracks.getSnapshot().value;
      if (!value || !flow.query || value.query !== flow.query || !state.audio) return;
      if (flow.search === "ready" && flow.tracks === value.tracks) return;
      const best = bestMatch(state.audio, service, value.tracks, f.track.getSnapshot().value?.track ?? null);
      setFlow(service, { search: value.none || value.tracks.length === 0 ? "none" : "ready", tracks: value.tracks, best, chosen: flow.chosen ?? best?.track ?? null, error: null });
      if (best && !flow.chosen) void prepare(service, best.track);
    };
    const onTrack = () => {
      const flow = state.flows[service];
      const value = f.track.getSnapshot().value;
      const wanted = state.audio?.providers[service];
      if (!value?.track || !wanted || value.id !== wanted || flow.best?.exact) return;
      const best = { track: value.track, exact: true };
      setFlow(service, { best, chosen: best.track, search: "ready", tracks: flow.tracks.some(t => t.id === best.track.id) ? flow.tracks : [best.track, ...flow.tracks], error: null });
      void prepare(service, best.track);
    };
    const onPlaylists = () => {
      const flow = state.flows[service];
      const value = f.playlists.getSnapshot().value;
      if (!value || !flow.chosen || value.track !== flow.chosen.id || value.items.length === 0) return;
      setFlow(service, { menu: "ready", playlists: withLiked(service, value.items) });
    };
    checks.set(service, () => { onTracks(); onTrack(); });
    const unsubs = [f.account.subscribe(onAccount), f.tracks.subscribe(onTracks), f.track.subscribe(onTrack), f.playlists.subscribe(onPlaylists)];
    offs.set(service, () => unsubs.forEach(off => off()));
    return found;
  };

  const withLiked = (service: ServiceId, items: MusicPlaylist[]): MusicPlaylist[] => {
    const liked = SERVICES[service].liked;
    const rest = items.filter(item => item.id !== LIKED && item.title !== liked);
    return liked ? [{ id: LIKED, title: liked, art: null, count: null, url: service === "spotify" ? "https://open.spotify.com/collection/tracks" : null }, ...rest] : rest;
  };

  // ---- Flows ----
  const timers = new Map<ServiceId, ReturnType<typeof setTimeout>[]>();
  const clearTimers = (service: ServiceId) => { for (const t of timers.get(service) ?? []) clearTimeout(t); timers.set(service, []); };
  const later = (service: ServiceId, ms: number, run: () => void) => { timers.set(service, [...(timers.get(service) ?? []), setTimeout(run, ms)]); };

  /** Loads the service's search page (or the exact track's page) in its hidden context. */
  async function search(service: ServiceId, force = false): Promise<void> {
    const audio = state.audio;
    if (!audio || audio.kind !== "song") return;
    const query = queryKey(queryOf(audio));
    const flow = state.flows[service];
    if (!force && flow.query === query && flow.search !== "idle" && flow.search !== "error") return;
    feeds(service);
    clearTimers(service);
    setFlow(service, { ...EMPTY_FLOW, query, search: "loading" });
    const exact = audio.providers[service];
    later(service, SLOW_MS, () => { if (state.flows[service].search === "loading") setFlow(service, { search: "slow" }); });
    later(service, GIVE_UP_MS, () => {
      const now = state.flows[service].search;
      if (now === "loading" || now === "slow") setFlow(service, { search: "error", error: "Couldn't read the results. The site may have changed, or the network is slow." });
    });
    // Results the page published for this query already show at once; the page loads again anyway.
    checks.get(service)?.();
    try {
      // Spotify's track page tells the track by its id; else the search page lists the results.
      const url = exact && service === "spotify" ? trackUrl(service, exact) : searchUrl(service, queryOf(audio));
      await hacklet.context(service).navigate(url, { mode: "replace" });
    } catch {
      setFlow(service, { search: "error", error: `Couldn't open ${SERVICES[service].name}.` });
    }
  }

  /**
   * Spotify's add menu is the track page's: puts that page up when the context shows another.
   * YouTube Music's is a result row's (or the player bar's), which the search page already shows.
   */
  async function ensureTrack(service: ServiceId, track: MusicTrack): Promise<boolean> {
    if (service !== "spotify") return true;
    const context = hacklet.context(service);
    if (context.state.url.includes(`/track/${track.id}`)) return true;
    await context.navigate(trackUrl(service, track.id), { mode: "replace" });
    return waitFor(feeds(service).track, value => value?.id === track.id, MENU_MS);
  }

  /** Puts the chosen track's page up and opens the site's add menu, so the playlists list. */
  async function prepare(service: ServiceId, track: MusicTrack): Promise<void> {
    const f = feeds(service);
    setFlow(service, { menu: "loading", playlists: [] });
    setBusy(service, 1);
    try {
      const context = hacklet.context(service);
      if (!await ensureTrack(service, track)) throw new Error("track page");
      if (state.flows[service].chosen?.id !== track.id) return;
      const result = await context.invoke<MusicReport>("music.openAdd", { id: track.id }, { deadlineMs: MENU_MS, onNavigate: "retry" });
      const report = result.value && typeof result.value === "object" && "status" in result.value ? result.value : null;
      if (report?.status === "signed-out") { setFlow(service, { menu: "idle" }); return; }
      if (report && report.status !== "satisfied") throw new Error(report.reason ?? report.status);
      if (result.outcome !== "observed" && !report) {
        const got = await waitFor(f.playlists, value => value?.track === track.id && value.items.length > 0, 1500);
        if (!got) throw new Error(result.code ?? result.outcome);
      }
      const value = f.playlists.getSnapshot().value;
      if (value?.track === track.id && value.items.length) setFlow(service, { menu: "ready", playlists: withLiked(service, value.items) });
      else if (state.flows[service].menu === "loading") {
        const got = await waitFor(f.playlists, v => v?.track === track.id && v.items.length > 0, 3000);
        if (!got) throw new Error("no playlists");
      }
    } catch (error) {
      if (state.flows[service].chosen?.id === track.id) {
        hacklet.debug("music.menu", { service, error: String(error).slice(0, 120) });
        setFlow(service, { menu: "error", playlists: withLiked(service, []) });
      }
    } finally {
      setBusy(service, -1);
    }
  }

  async function add(service: ServiceId, playlist: MusicPlaylist): Promise<AddPhase> {
    const flow = state.flows[service];
    const track = flow.chosen;
    if (!track || flow.add?.phase === "adding") return flow.add?.phase ?? "failed";
    const done = (phase: AddPhase, message: string | null = null) => {
      setFlow(service, { add: { playlist, phase, message, at: Date.now() } });
      return phase;
    };
    done("adding");
    setBusy(service, 1);
    const context = hacklet.context(service);
    try {
      const liked = playlist.id === LIKED;
      if (!await ensureTrack(service, track)) return done("failed", `${SERVICES[service].name} didn't open the song.`);
      if (!liked) {
        // The site closes its menu after each add: open it again (a no-op while it is open).
        const menu = await context.invoke<MusicReport>("music.openAdd", { id: track.id }, { deadlineMs: MENU_MS });
        const report = menu.value && typeof menu.value === "object" && "status" in menu.value ? menu.value : null;
        if (report?.status === "signed-out") return done("failed", `Signed out of ${SERVICES[service].name}.`);
        if (report && report.status !== "satisfied") return done("failed", `${SERVICES[service].name}'s menu didn't open.`);
        if (menu.outcome !== "observed") return done("failed", `${SERVICES[service].name}'s menu didn't open.`);
      }
      const result = await context.invoke<MusicReport>(liked ? "music.like" : "music.add", liked ? { id: track.id } : { playlist: playlist.title }, { deadlineMs: ADD_DEADLINE_MS });
      const report = result.value && typeof result.value === "object" && "status" in result.value ? result.value : null;
      if (report) {
        if (report.status === "satisfied") return done("duplicate");
        if (report.status === "signed-out") return done("failed", `Signed out of ${SERVICES[service].name}.`);
        if (report.status === "not-found") return done("failed", `${playlist.title} isn't offered for this song.`);
        return done("failed", `${SERVICES[service].name} didn't show its add button. The site may have changed.`);
      }
      // The steps ran (or their deadline passed): the site's answer decides.
      const answer = await context.invoke<{ write: MusicWrite | null }>("music.result", {}, { deadlineMs: 3000 });
      const write = answer.value?.write ?? null;
      if (write?.duplicate) { void context.invoke("music.close", {}, { deadlineMs: 3000 }); return done("duplicate"); }
      if (write?.ok) return done("ok");
      if (write) return done("failed", `${SERVICES[service].name} said no (${write.error ?? "failed"}).`);
      // Only a code that proves no click was sent may offer Retry; any other may follow a click.
      if (result.outcome === "failed" && !result.completedSteps && NO_CLICK.has(result.code ?? "")) return done("failed", `Couldn't tap ${SERVICES[service].name}'s control.`);
      return done("unknown", `${SERVICES[service].name} didn't confirm. Check the playlist before adding again.`);
    } catch {
      return done("unknown", `${SERVICES[service].name} didn't confirm. Check the playlist before adding again.`);
    } finally {
      setBusy(service, -1);
    }
  }

  function accountOf(service: ServiceId): MusicAccount | null {
    const live = opened.get(service)?.account.getSnapshot().value ?? null;
    if (live) return live;
    const known = state.accounts[service];
    return known ? { signedIn: known.signedIn, name: known.name, avatar: known.avatar } : null;
  }

  const reset = () => {
    for (const id of SERVICE_IDS) {
      clearTimers(id);
      if (state.flows[id].menu === "ready" || state.flows[id].menu === "loading") void hacklet.context(id).invoke("music.close", {}, { deadlineMs: 3000 }).catch(() => {});
    }
    state = { ...state, flows: { spotify: EMPTY_FLOW, ytmusic: EMPTY_FLOW } };
  };

  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => state,
    open(audio) {
      if (state.audio && state.audio.audioId === audio.audioId && state.audio.title === audio.title) { set({ audio }); return; }
      reset();
      set({ audio });
      setBusy(state.service, 0);
      if (audio.kind === "song") {
        feeds(state.service);
        if (accountOf(state.service)?.signedIn !== false) void search(state.service);
      }
    },
    close() {
      reset();
      set({ audio: null });
      setBusy(state.service, 0);
    },
    choose(service) {
      if (service === state.service) return;
      set({ service });
      setBusy(service, 0);
      save();
      if (state.audio?.kind === "song") {
        feeds(service);
        if (accountOf(service)?.signedIn !== false) void search(service);
      }
    },
    account: accountOf,
    feeds,
    retry(service) {
      const flow = state.flows[service];
      if (flow.search === "error" || flow.search === "slow" || flow.search === "idle") void search(service, true);
      else if (flow.chosen && flow.menu === "error") void prepare(service, flow.chosen);
      else if (flow.add?.phase === "failed") void add(service, flow.add.playlist);
    },
    pick(service, track) {
      const flow = state.flows[service];
      if (flow.chosen?.id === track.id) return;
      setFlow(service, { chosen: track, add: null });
      void prepare(service, track);
    },
    add,
    setConnecting(service) {
      set({ connecting: service });
      if (service !== null || state.audio?.kind !== "song") return;
      // Back from the service's website, which may have left the song's page: search, or open the menu again.
      const flow = state.flows[state.service];
      if (flow.search === "idle" || flow.search === "error") void search(state.service, true);
      else if (flow.chosen) void prepare(state.service, flow.chosen);
    },
    running: {
      subscribe(listener) { runningListeners.add(listener); return () => runningListeners.delete(listener); },
      getSnapshot: () => runningSet,
    },
    dispose() {
      for (const id of SERVICE_IDS) clearTimers(id);
      for (const off of offs.values()) off();
      for (const f of opened.values()) Object.values(f).forEach(store => (store as FeedStore).close());
      opened.clear();
      listeners.clear();
    },
  };
}

/** Resolves true once `store`'s value passes `test`, false after `ms`. */
function waitFor<V>(store: Store<FeedSnapshot<never, V>>, test: (value: V | null) => boolean, ms: number): Promise<boolean> {
  return new Promise(resolve => {
    if (test(store.getSnapshot().value)) { resolve(true); return; }
    let off = () => {};
    const timer = setTimeout(() => { off(); resolve(false); }, ms);
    off = store.subscribe(() => {
      if (!test(store.getSnapshot().value)) return;
      clearTimeout(timer);
      off();
      resolve(true);
    });
  });
}
