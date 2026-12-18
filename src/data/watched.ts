import type { GridItem, PostView } from "../model.ts";
import { scoped } from "./account.ts";

// The website owns seen receipts. This local cue lasts until a newer story arrives.
let returned = 0;
// A story can replace the Home document. Keep references to the single
// displayed window until the person accepts a new order or refreshes.
export const storyHome = {
  window: null as null | { scope: string; keys: readonly string[]; posts: ReadonlyMap<string, PostView> },
  clear() { this.window = null; },
};
// Only the Explore grid that opened a tile can seed its return.
export const exploreReturn = {
  grid: null as null | { keys: readonly string[]; items: readonly GridItem[]; top: number; pending: boolean; paging: boolean },
  clear() { this.grid = null; },
};
const viewed = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;
function notify() {
  version++;
  for (const listener of listeners) listener();
}
scoped(() => { storyHome.clear(); exploreReturn.clear(); returned = 0; viewed.clear(); notify(); });

export const watched = {
  leaving() { returned = Date.now(); },
  remaining: () => Math.max(0, returned + 2000 - Date.now()),
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  getSnapshot: () => version,
  mark(key: string, item: string) {
    if (viewed.get(key) === item) return;
    viewed.set(key, item);
    if (viewed.size > 150) viewed.delete(viewed.keys().next().value!);
    notify();
  },
  has: (key: string) => viewed.has(key),
  latest(key: string, item: string) {
    if (viewed.has(key) && viewed.get(key) !== item) { viewed.delete(key); notify(); }
  },
};
