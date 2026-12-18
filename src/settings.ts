/** Notifications and Settings share one store for the verified account. */
import { indexAccount, ordered } from "./data/account.ts";
import type { Hacklet } from "hacklet/sdk";
import { putDocument } from "./alerts/put.ts";
import type { Store } from "hacklet/sdk/data";

export interface Settings {
  /** Notifications are on: turned on from Settings, where Hacklet said they are allowed (decision-0015). */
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

/** The stored values over the defaults, field by field, so an older or damaged document never breaks a screen. */
export function settingsOf(stored: unknown): Settings {
  const value = stored && typeof stored === "object" ? stored as Record<string, unknown> : {};
  const out = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    if (typeof value[key] === "boolean") out[key] = value[key] as boolean;
  }
  return out;
}

export interface SettingsState { settings: Settings; loaded: boolean; key?: string; accounts?: string[]; count?: number; failed?: boolean }

export interface SettingsStore extends Store<SettingsState> {
  select(user: string | null, id?: string): void;
  /** Shows the change at once and stores the whole document. */
  save(change: Partial<Settings>): Promise<void>;
}

export function createSettings(hacklet: Pick<Hacklet, "storage" | "debug">): SettingsStore {
  let state: SettingsState = { settings: DEFAULT_SETTINGS, loaded: false };
  const listeners = new Set<() => void>();
  const set = (next: SettingsState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  let generation = 0;
  return {
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => state,
    select(user, id) {
      const turn = ++generation;
      set({ settings: DEFAULT_SETTINGS, loaded: false });
      if (!user) return;
      void ordered(async () => {
        if (turn !== generation) return;
        const { key, accounts, count, copied, renamed } = await indexAccount(hacklet.storage, user, id);
        const { document } = await hacklet.storage.get(COLLECTION, key);
        if (turn !== generation) return;
        hacklet.debug("account", { event: "indexed", count, copied, renamed });
        set({ settings: settingsOf(document?.value), loaded: true, key, accounts, count });
      }).catch(() => {
        if (turn !== generation) return;
        hacklet.debug("account", { event: "storage-failed" });
        set({ settings: DEFAULT_SETTINGS, loaded: false, failed: true });
      });
    },
    async save(change) {
      const { key, settings } = state;
      if (!key) return;
      const next = { ...settings, ...change };
      set({ ...state, settings: next });
      await ordered(async () => {
        try {
          await putDocument(hacklet.storage, COLLECTION, key, { v: 1, ...next }, false);
        } catch (error) {
          hacklet.debug("settings.save", { ok: false });
          const { document } = await hacklet.storage.get(COLLECTION, key);
          if (state.settings === next) set({ ...state, settings: settingsOf(document?.value) });
          throw error;
        }
      });
    },
  };
}
