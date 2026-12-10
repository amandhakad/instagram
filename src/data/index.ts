import type { Genesis } from "@nirvanacp/sdk";
import { createScheduler, feedStore, type FeedSnapshot, type FeedStore, type Store } from "@nirvanacp/sdk/data";
import type { GridItem, PersonRow, PostView, ProfileHeader } from "../model.ts";
import { FEEDS, watchId, type SearchValue, type SessionValue } from "../shared/feeds.ts";
import { createActions, type Actions } from "./actions.ts";
import { createKnown, type Known } from "./known.ts";

export type { FeedSnapshot } from "@nirvanacp/sdk/data";

/** The website contexts: Home and profiles, Search and Explore, and Messages. */
export const CONTEXTS = ["primary", "explore", "direct"] as const;

/**
 * Feeds whose watches persist, so the last copy shows at once on the next start: Home's For you,
 * the stories tray, profiles and their posts grids, in Home's context only. Direct messages and
 * every other list reload; the host bounds what persists.
 */
function persisted(context: string, name: string, key: string | undefined): boolean {
  if (context !== "primary") return false;
  if (name === FEEDS.home) return key === "foryou";
  if (name === FEEDS.grid) return key?.startsWith("posts:") === true;
  return name === FEEDS.stories || name === FEEDS.profile;
}

/**
 * The host's watches a context holds outside the stores here: the router's account and ready
 * watches (two while a handover runs), the session in Home's context, and spares.
 */
const FIXED_WATCHES = 5;

/** What a screen reads while it has no page key yet. */
export const NO_FEED: FeedSnapshot<never, never> = Object.freeze({
  status: "loading", keys: [], items: [], value: null, complete: false, truncated: false, updatedAt: null, error: null,
});

/** A store that never changes, for a screen without a page key. */
export const EMPTY_STORE: Store<FeedSnapshot<never, never>> = { subscribe: () => () => {}, getSnapshot: () => NO_FEED };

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
  /**
   * Bumped when Instagram shows another account (or none) than before: every store closed and
   * every context's kept pages forgotten, so no screen shows the last account's data.
   */
  epoch: Store<number>;
  close(): void;
}

export function createAppData(genesis: Genesis): AppData {
  const scheduler = createScheduler();
  // Each store holds one of its context's watches; past `watchesMax` Genesis refuses new ones.
  const openMax = Math.max(1, genesis.limits.watchesMax - FIXED_WATCHES);
  const open = new Map<string, Map<string, FeedStore<any, any>>>();
  const known = createKnown();
  const actions = createActions(genesis);
  const learning = new Map<string, () => void>();

  // Posts, tiles and profiles the stores deliver fill the table of known ones.
  const learn = (id: string, name: string, store: FeedStore<any, any>) => {
    const snapshot = () => store.getSnapshot();
    const read = name === FEEDS.home ? () => known.learnPosts(snapshot().items as PostView[])
      : name === FEEDS.post ? () => { const post = snapshot().value as PostView | null; if (post) known.learnPosts([post]); }
      : name === FEEDS.grid ? () => known.learnTiles(snapshot().items as GridItem[])
      : name === FEEDS.profile ? () => { const header = snapshot().value as ProfileHeader | null; if (header) known.learnProfile(header); }
      : name === FEEDS.people ? () => known.learnPeople(snapshot().items as PersonRow[])
      : name === FEEDS.search ? () => { const found = snapshot().value as SearchValue | null; if (found) known.learnPeople(found.people); }
      : null;
    if (!read) return;
    read();
    learning.set(id, store.subscribe(read));
  };
  const shut = (id: string, store: FeedStore<any, any>) => {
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
    // Drops the copies Genesis and the watches kept of the last account's pages, the persisted ones too.
    for (const id of CONTEXTS) genesis.context(id).forget({ keepInputs: true });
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
        store = feedStore<R, V>(genesis.context(context), name, { key, id, persist: persisted(context, name, key), scheduler });
        learn(id, name, store);
      }
      stores.set(id, store);
      while (stores.size > openMax) {
        const [oldest, closing] = stores.entries().next().value!;
        stores.delete(oldest);
        shut(oldest, closing);
      }
      return store as FeedStore<R, V>;
    },
    session,
    known,
    actions,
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
