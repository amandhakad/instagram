import type { Router } from "hacklet/sdk/router";
import { epoch, identify, scoped } from "./account.ts";
import { deliveredHome, elapsed, measuring, metric } from "./metrics.ts";
import type { Hacklet } from "hacklet/sdk";
import { createScheduler, feedStore, type FeedSnapshot, type FeedStore, type Store } from "hacklet/sdk/data";
import type { GridItem, PersonRow, PostView, ProfileHeader } from "../model.ts";
import { FEEDS, watchId, type SearchValue, type SessionValue } from "../shared/feeds.ts";
import { createRefreshes } from "./refresh.ts";
import { createActions, type Actions } from "./actions.ts";
import { createKnown, type Known } from "./known.ts";
import { createDrafts } from "./drafts.ts";
import { createSettings, type SettingsStore } from "../settings.ts";

export type { FeedSnapshot } from "hacklet/sdk/data";

/** The website contexts: Home and profiles, Search and Explore, and Messages. */
export const CONTEXTS = ["primary", "explore", "direct"] as const;

/** Only the page's public projection can reach these twenty slots. */
export function replayable(context: string, name: string, key?: string) {
  return context === "primary" && name === FEEDS.preview && key !== undefined && /^(?:[0-9]|1[0-9])$/.test(key);
}

/** Eligibility alone is insufficient. All watches stay in memory until ownership is verified. */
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
const FIXED_WATCHES = 8;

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
export function held<R, V>(store: FeedStore<R, V>, keepList = false): HeldStore<R, V> {
  let holders = 0;
  let last: FeedSnapshot<R, V> | undefined;
  let stale: FeedSnapshot<R, V> | undefined;
  const read = () => {
    const next = store.getSnapshot();
    const recovering = next.status === "loading" || next.status === "stale" ||
      (keepList && (next.status === "error" || !next.complete));
    if (last && recovering && !next.items.length && next.value === null && !next.window?.keys.length) {
      // A reset can deliver an empty partial list before the first new rows.
      // Preserve any refresh error alongside the last usable picture.
      if (!stale || stale.error !== next.error) stale = { ...last, status: "stale", error: next.error };
      return stale;
    }
    if (next !== last) {
      last = next.items.length || next.value !== null || next.window?.keys.length ? next : undefined;
      stale = undefined;
    }
    return next;
  };
  return {
    get watch() { return store.watch; },
    get holders() { return holders; },
    getSnapshot: read,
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
    close() { last = stale = undefined; store.close(); },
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
  /** The account Instagram's navigation shows, or false signed out. */
  session: FeedStore<never, SessionValue>;
  /** Posts, tiles and profiles seen already, so a tap draws its destination at once. */
  known: Known;
  /** Likes, saves, follows and comments. */
  actions: Actions;
  refresh: ReturnType<typeof createRefreshes>;
  /** The applet's settings, kept in applet storage. */
  settings: SettingsStore;
  drafts: ReturnType<typeof createDrafts>;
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

export function createAppData(hacklet: Hacklet, router: Router, resetHome: () => boolean): AppData {
  const scheduler = createScheduler();
  // Each store holds one of its context's watches; past `watchesMax` Hacklet refuses new ones.
  const openMax = Math.max(1, Math.min(26, hacklet.limits.watchesMax) - FIXED_WATCHES);
  const open = new Map<string, Map<string, HeldStore<any, any>>>();
  const known = createKnown();
  const settings = createSettings(hacklet);
  const drafts = createDrafts(hacklet);
  const detachDrafts = settings.subscribe(() => drafts.select(settings.getSnapshot().key));
  let firstHome = true;
  const learning = new Map<string, () => void>();

  // Posts, tiles and profiles the stores deliver fill the table of known ones.
  const learn = (id: string, name: string, store: FeedStore<any, any>) => {
    const snapshot = () => store.getSnapshot();
    const read = name === FEEDS.home ? () => {
      const items = snapshot().items;
      known.learnPosts(items as PostView[]);
      if (firstHome && items.length && measuring()) {
        firstHome = false;
        deliveredHome(!!items[0].embedded);
      }
    }
      : name === FEEDS.post ? () => { const post = snapshot().value as PostView | null; if (post) known.learnPosts([post]); }
      : name === FEEDS.grid ? () => known.learnTiles(snapshot().items as GridItem[])
      : name === FEEDS.profile ? () => {
        const header = snapshot().value as ProfileHeader | null;
        if (!header) return;
        known.learnProfile(header);
      }
      : name === FEEDS.people ? () => known.learnPeople(snapshot().items as PersonRow[])
      : name === FEEDS.search ? () => { const found = snapshot().value as SearchValue | null; if (found) known.learnPeople(found.people); }
      : null;
    if (!read) return;
    read();
    learning.set(id, store.subscribe(read));
  };
  const sample = () => {
    if (!measuring()) return;
    let stores = 0;
    for (const context of open.values()) stores += context.size;
    metric("stores", { open: stores, watches: stores + 1, maps: { ...known.sizes(), learning: learning.size } });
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

  const session = feedStore<never, SessionValue>(hacklet.context("primary"), FEEDS.session, { scheduler });
  let account: string | false | null = null;
  let id: string | undefined;
  const actions = createActions(hacklet, router, session);
  const refresh = createRefreshes(router, actions);
  const epochListeners = new Set<() => void>();
  const unregister = scoped(() => {
    settings.select(null);
    shutAll();
    known.clear();
    refresh.clear();
    actions.changeOwner();
    // Drops the copies Hacklet and the watches kept of the last account's pages, the persisted ones
    // too; a write still pending was the last account's and settles as unknown.
    hacklet.save({ router: null, app: null });
    const paths = { primary: "/", explore: "/explore/", direct: "/direct/inbox/" };
    for (const id of CONTEXTS) {
      const context = hacklet.context(id);
      const started = context.state.generation > 0 || context.state.loading;
      void hacklet.forgetCached(id).catch(() => metric("account", { event: "cache-clear-failed" }));
      context.forget({ keepInputs: false, retireSource: true });
      if (started && id === "primary" && resetHome()) continue;
      if (started) void context.navigate("https://www.instagram.com" + paths[id], { mode: "replace" })
        .catch(() => { /* Keep the old document retired until the next navigation. */ });
    }
    hacklet.entities.clear();
    for (const listener of epochListeners) listener();
  });
  const sync = () => {
    const { status, value } = session.getSnapshot();
    if (status !== "ready" || value === null) return;
    const next = value && value.user.toLowerCase();
    const numeric = value ? value.id : undefined;
    if (account === next && (!numeric || id === numeric)) return;
    const same = account === next;
    account = next;
    id = numeric;
    const changed = identify(next);
    if (!same && measuring()) metric("account", { event: changed ? "changed" : "known", ms: elapsed(), count: next ? 1 : 0 });
    if (next) settings.select(next, numeric);
  };
  const unwatchSession = session.subscribe(sync);
  sync();

  return {
    feed<R, V>(name: string, key: string | undefined, context: string) {
      let stores = open.get(context);
      if (!stores) open.set(context, stores = new Map());
      const id = watchId(name, key, context);
      let store = stores.get(id);
      const created = !store;
      if (store) stores.delete(id);
      else {
        // A screen under the stack still reads every held store: with no other free, refuse.
        if (stores.size >= openMax && evictable(stores, openMax - 1, id) === null) return FULL_STORE as FeedStore<R, V>;
        store = held(feedStore<R, V>(hacklet.context(context), name, {
          key, id, scheduler, persist: replayable(context, name, key), windowed: name === FEEDS.grid && key !== "explore",
        }), name === FEEDS.home || name === FEEDS.grid || name === FEEDS.threads || name === "requests" ||
          name === FEEDS.comments || name === FEEDS.messages || name === FEEDS.people || name === FEEDS.profile);
        learn(id, name, store);
      }
      stores.set(id, store);
      for (let oldest = evictable(stores, openMax, id); oldest; oldest = evictable(stores, openMax, id)) {
        const closing = stores.get(oldest)!;
        stores.delete(oldest);
        shut(oldest, closing);
      }
      if (created) sample();
      return store as FeedStore<R, V>;
    },
    session,
    known,
    actions, refresh,
    settings,
    drafts,
    epoch: {
      subscribe(listener) { epochListeners.add(listener); return () => { epochListeners.delete(listener); }; },
      getSnapshot: () => epoch,
    },
    close() {
      refresh.clear();
      actions.stopChecks();
      actions.clear();
      unwatchSession();
      unregister();
      settings.select(null);
      detachDrafts();
      shutAll();
      session.close();
    },
  };
}
