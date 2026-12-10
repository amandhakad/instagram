import type { Genesis } from "@nirvanacp/sdk";
import { createScheduler, feedStore, type FeedSnapshot, type FeedStore, type Store } from "@nirvanacp/sdk/data";
import type { GridItem, PersonRow, PostView, ProfileHeader } from "../model.ts";
import { FEEDS, profileKey, watchId, type SearchValue, type SessionValue } from "../shared/feeds.ts";
import { createActions, type Actions } from "./actions.ts";
import { createKnown, type Known } from "./known.ts";
import { createSettings, type SettingsStore } from "../settings.ts";

export type { FeedSnapshot } from "@nirvanacp/sdk/data";

/** The website contexts: Home and profiles, Search and Explore, and Messages. */
export const CONTEXTS = ["primary", "explore", "direct"] as const;

/**
 * Feeds whose watches persist, so the last copy shows at once on the next start, in Home's context
 * only: Home's For you and the stories tray (kept pending the product owner's acceptance, see
 * `.specs/current.md`), and the profile and posts grid of the applet's own account or of an account
 * an answer said is public. A private account's profile, activity, Direct and every other list
 * reload and never reach the disk.
 */
export function persisted(context: string, name: string, key: string | undefined, publicUser: (user: string) => boolean): boolean {
  if (context !== "primary") return false;
  if (name === FEEDS.home) return key === "foryou";
  if (name === FEEDS.stories) return true;
  if (name === FEEDS.grid) return key?.startsWith("posts:") === true && publicUser(key.slice("posts:".length));
  if (name === FEEDS.profile) return key !== undefined && publicUser(key);
  return false;
}

/**
 * The host's watches a context holds outside the stores here: the router's account and ready
 * watches (two while a handover runs), the session in Home's context, and spares; and, while
 * notifications are on, up to two of `src/alerts/watch.ts` (the badges in each context, with the
 * activity rows in Home's or the inbox rows in Messages').
 */
const FIXED_WATCHES = 7;

/** What a screen reads while it has no page key yet. */
export const NO_FEED: FeedSnapshot<never, never> = Object.freeze({
  status: "loading", keys: [], items: [], value: null, complete: false, truncated: false, updatedAt: null, error: null,
});

/** A store that never changes, for a screen without a page key. */
export const EMPTY_STORE: Store<FeedSnapshot<never, never>> = { subscribe: () => () => {}, getSnapshot: () => NO_FEED };

/** What a screen reads when every open store is held by a mounted screen and no watch is left. */
export const FULL_FEED: FeedSnapshot<never, never> = Object.freeze({
  ...NO_FEED, status: "error", error: { code: "QUOTA_EXCEEDED" as const, message: "Too many screens are open. Go back and try again." },
});

/** A store with the count of the screens subscribed to it, which the LRU never closes. */
export interface HeldStore<R = unknown, V = unknown> extends FeedStore<R, V> {
  readonly holders: number;
}

/** `store` counting its outside subscribers; the data layer's own subscription goes to `store`. */
export function held<R, V>(store: FeedStore<R, V>): HeldStore<R, V> {
  let holders = 0;
  return {
    get watch() { return store.watch; },
    get holders() { return holders; },
    getSnapshot: () => store.getSnapshot(),
    subscribe(listener) {
      holders += 1;
      const off = store.subscribe(listener);
      let on = true;
      return () => {
        if (!on) return;
        on = false;
        holders -= 1;
        off();
      };
    },
    close: () => store.close(),
  };
}

/**
 * The store to close so that `open` keeps at most `max`: the least recently used one no screen
 * holds. Undefined when none needs closing, null when every candidate is held.
 */
export function evictable(open: ReadonlyMap<string, { holders: number }>, max: number, keep: string): string | null | undefined {
  if (open.size <= max) return undefined;
  for (const [id, store] of open) if (id !== keep && store.holders === 0) return id;
  return null;
}

/**
 * The data layer: stores with `subscribe` and `getSnapshot` and no UI framework, so any renderer
 * reads the same data (see `src/view/renderer.ts`).
 */
export interface AppData {
  /**
   * The store of a feed in a context, for one key (keyed feeds) or none, opened on first use and
   * kept while used recently.
   */
  feed<R = unknown, V = unknown>(name: string, key: string | undefined, context: string): FeedStore<R, V>;
  /** The account Instagram's navigation shows, or false signed out; persisted. */
  session: FeedStore<never, SessionValue>;
  /** Posts, tiles and profiles seen already, so a tap draws its destination at once. */
  known: Known;
  /** Likes, saves, follows and comments. */
  actions: Actions;
  /** The applet's settings, kept in applet storage. */
  settings: SettingsStore;
  /**
   * Bumped when Instagram shows another account (or none) than before: every store closed and
   * every context's kept pages forgotten, so no screen shows the last account's data.
   */
  epoch: Store<number>;
  close(): void;
}

const FULL_STORE: FeedStore<never, never> = {
  subscribe: () => () => {},
  getSnapshot: () => FULL_FEED,
  close: () => {},
  get watch(): never { throw new Error("No watch: too many screens are open"); },
};

export function createAppData(genesis: Genesis): AppData {
  const scheduler = createScheduler();
  // Each store holds one of its context's watches; past `watchesMax` Genesis refuses new ones.
  const openMax = Math.max(1, genesis.limits.watchesMax - FIXED_WATCHES);
  const open = new Map<string, Map<string, HeldStore<any, any>>>();
  const known = createKnown();
  const actions = createActions(genesis);
  const settings = createSettings(genesis);
  const learning = new Map<string, () => void>();
  /** Accounts whose profile answer said public, by profile key; memory only. */
  const publicUsers = new Set<string>();

  // Posts, tiles and profiles the stores deliver fill the table of known ones.
  const learn = (id: string, name: string, store: FeedStore<any, any>) => {
    const snapshot = () => store.getSnapshot();
    const read = name === FEEDS.home ? () => known.learnPosts(snapshot().items as PostView[])
      : name === FEEDS.post ? () => { const post = snapshot().value as PostView | null; if (post) known.learnPosts([post]); }
      : name === FEEDS.grid ? () => known.learnTiles(snapshot().items as GridItem[])
      : name === FEEDS.profile ? () => {
        const header = snapshot().value as ProfileHeader | null;
        if (!header) return;
        known.learnProfile(header);
        // Only an answer says public: the DOM cannot tell a followed private account from a public one.
        if (header.private === false && header.id) publicUsers.add(profileKey(header.user));
        else publicUsers.delete(profileKey(header.user));
      }
      : name === FEEDS.people ? () => known.learnPeople(snapshot().items as PersonRow[])
      : name === FEEDS.search ? () => { const found = snapshot().value as SearchValue | null; if (found) known.learnPeople(found.people); }
      : null;
    if (!read) return;
    read();
    learning.set(id, store.subscribe(read));
  };
  const shut = (id: string, store: HeldStore<any, any>) => {
    learning.get(id)?.();
    learning.delete(id);
    store.close();
  };
  const shutAll = () => {
    for (const stores of open.values()) for (const [id, store] of stores) shut(id, store);
    open.clear();
  };

  const session = feedStore<never, SessionValue>(genesis.context("primary"), FEEDS.session, { persist: true, scheduler });
  const nameOf = (value: SessionValue | null) => (value === null ? null : value === false ? false : value.user.toLowerCase());
  let account = nameOf(session.getSnapshot().value);
  const isPublic = (user: string) => (typeof account === "string" && account === user) || publicUsers.has(user);
  let epoch = 0;
  const epochListeners = new Set<() => void>();
  const unwatchSession = session.subscribe(() => {
    const snapshot = session.getSnapshot();
    const now = nameOf(snapshot.value);
    if (snapshot.status !== "ready" || now === null || now === account) return;
    const changed = account !== null;
    account = now;
    if (!changed) return;
    shutAll();
    known.clear();
    actions.clear();
    publicUsers.clear();
    // Drops the copies Genesis and the watches kept of the last account's pages, the persisted ones
    // too; a write still pending was the last account's and settles as unknown.
    for (const id of CONTEXTS) genesis.context(id).forget({ keepInputs: false });
    epoch += 1;
    for (const listener of epochListeners) listener();
  });

  return {
    feed<R, V>(name: string, key: string | undefined, context: string) {
      let stores = open.get(context);
      if (!stores) open.set(context, stores = new Map());
      const id = watchId(name, key, context);
      let store = stores.get(id);
      if (store) stores.delete(id);
      else {
        // A screen under the stack still reads every held store: with no other free, refuse.
        if (stores.size >= openMax && evictable(stores, openMax - 1, id) === null) return FULL_STORE as FeedStore<R, V>;
        store = held(feedStore<R, V>(genesis.context(context), name, { key, id, persist: persisted(context, name, key, isPublic), scheduler }));
        learn(id, name, store);
      }
      stores.set(id, store);
      for (let oldest = evictable(stores, openMax, id); oldest; oldest = evictable(stores, openMax, id)) {
        const closing = stores.get(oldest)!;
        stores.delete(oldest);
        shut(oldest, closing);
      }
      return store as FeedStore<R, V>;
    },
    session,
    known,
    actions,
    settings,
    epoch: {
      subscribe(listener) { epochListeners.add(listener); return () => { epochListeners.delete(listener); }; },
      getSnapshot: () => epoch,
    },
    close() {
      unwatchSession();
      shutAll();
      session.close();
    },
  };
}
