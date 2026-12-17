import { scoped } from "./account.ts";

// The website owns seen receipts. This local cue lasts until a newer story arrives.
let returned = 0;
const viewed = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;
function notify() {
  version++;
  for (const listener of listeners) listener();
}
scoped(() => { returned = 0; viewed.clear(); notify(); });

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
