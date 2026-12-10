/**
 * The applet's settings: one document `app` in the `settings` collection of applet storage, held
 * in a store without a UI framework, so the notifications and the Settings screen read the same.
 */
import type { Genesis } from "@nirvanacp/sdk";
import { putDocument } from "./alerts/put.ts";
import type { Store } from "@nirvanacp/sdk/data";

export interface Settings {
  /** Notifications are on: turned on from Settings, where Genesis said they are allowed (decision-0015). */
  notify: boolean;
  /** The kinds that notify. */
  notifyMessages: boolean;
  notifyLikes: boolean;
  notifyComments: boolean;
  notifyFollows: boolean;
  notifyMentions: boolean;
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  notify: false,
  notifyMessages: true,
  notifyLikes: true,
  notifyComments: true,
  notifyFollows: true,
  notifyMentions: true,
});

const COLLECTION = "settings";
const KEY = "app";

/** The stored values over the defaults, field by field, so an older or damaged document never breaks a screen. */
export function settingsOf(stored: unknown): Settings {
  const value = stored && typeof stored === "object" ? stored as Record<string, unknown> : {};
  const out = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (typeof value[key] === "boolean") out[key] = value[key] as boolean;
  }
  return out;
}

export interface SettingsState { settings: Settings; loaded: boolean }

export interface SettingsStore extends Store<SettingsState> {
  /** Shows the change at once and stores the whole document. */
  save(change: Partial<Settings>): Promise<void>;
}

export function createSettings(genesis: Pick<Genesis, "storage" | "debug">): SettingsStore {
  let state: SettingsState = { settings: DEFAULT_SETTINGS, loaded: false };
  const listeners = new Set<() => void>();
  const set = (next: SettingsState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  /** Changes made before the stored document was read, applied over it. */
  let early: Partial<Settings> = {};
  genesis.storage.get(COLLECTION, KEY)
    .then(({ document }) => document?.value, () => undefined)
    .then(value => set({ settings: { ...settingsOf(value), ...early }, loaded: true }));

  let queue: Promise<void> = Promise.resolve();
  return {
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => state,
    save(change) {
      if (!state.loaded) early = { ...early, ...change };
      set({ ...state, settings: { ...state.settings, ...change } });
      const value = state.settings;
      queue = queue.then(() => putDocument(genesis.storage, COLLECTION, KEY, value))
        .then(() => undefined, () => { genesis.debug("settings.save", { ok: false }); });
      return queue;
    },
  };
}
