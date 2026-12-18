import { createContext, useContext, useState, useSyncExternalStore } from "react";
import { useRevealed, useScreenActive, useStore } from "hacklet/sdk/react";
import { EMPTY_STORE, type AppData, type FeedSnapshot } from "../data/index.ts";

function observeVisibility(update: () => void) {
  document.addEventListener("visibilitychange", update);
  return () => document.removeEventListener("visibilitychange", update);
}

export function useVisibleScreen() {
  const active = useScreenActive();
  const visible = useSyncExternalStore(observeVisibility, () => !document.hidden);
  const website = useRevealed();
  return active && visible && !website;
}

export const DataContext = createContext<AppData | null>(null);

/** The data layer, for screens. */
export function useData(): AppData {
  const data = useContext(DataContext);
  if (!data) throw new Error("useData needs the app's DataContext");
  return data;
}

/**
 * A keyed feed of a context for the page `key` names (see `pageKeys`). Without a key, such as
 * while the context shows another screen's page, it reads as loading.
 */
export function useFeed<R = unknown, V = unknown>(name: string, key: string | null, context: string): FeedSnapshot<R, V> {
  const data = useData();
  // A new account closed the stores: read again, from fresh ones.
  useStore(data.epoch);
  return useStore(key !== null ? data.feed<R, V>(name, key, context) : EMPTY_STORE) as FeedSnapshot<R, V>;
}

/** A feed of a context without keys (the stories tray, notifications, the inbox), read while `on`. */
export function useList<R = unknown>(name: string, context: string, on = true): FeedSnapshot<R, never> {
  const data = useData();
  useStore(data.epoch);
  return useStore(on ? data.feed<R, never>(name, undefined, context) : EMPTY_STORE) as FeedSnapshot<R, never>;
}

/** Keep drafts out of render state shared by other rows and threads. */
export function useDraft(id: string) {
  const { drafts, epoch, settings } = useData();
  const turn = useStore(epoch);
  const text = useSyncExternalStore(drafts.subscribe, () => drafts.read(id));
  const unavailable = useStore(settings).failed;
  const failed = useSyncExternalStore(drafts.subscribe, drafts.failed) || unavailable;
  const [local, setLocal] = useState({ id, value: "" });
  const edit = (value: string) => {
    if (epoch.getSnapshot() !== turn) return;
    if (text === null && failed) setLocal({ id, value });
    else drafts.edit(id, value);
  };
  const clear = (sent: string) => {
    if (text === null && failed) setLocal(old => old.id === id && old.value === sent ? { id, value: "" } : old);
    else if (drafts.read(id) === sent) edit("");
  };
  return { text: text ?? (local.id === id ? local.value : ""), loading: text === null && !failed, failed, edit, clear };
}
