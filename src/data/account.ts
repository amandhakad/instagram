import type { Storage, StorageBatch } from "hacklet/sdk";

export let owner: string | null = null;
export let epoch = 0;
const resets = new Set<() => void>();

export function scoped(reset: () => void) {
  resets.add(reset);
  return () => { resets.delete(reset); };
}

/** Null from the page means "unknown" and never reaches this function. */
let known = false;
export function identify(user: string | false) {
  const next = user ? user.toLowerCase() : null;
  if (known && next === owner) return false;
  const changed = known;
  known = true;
  owner = next;
  if (changed) {
    epoch++;
    for (const reset of resets) reset();
  }
  return changed;
}

interface Account { key: string; id?: string; lastUsedMs: number }
interface Index { v: 1; owners: Account[] }
export const keyOf = (user: string) => "acct." + user.toLowerCase();

// Finish queued saves under their original keys before moving any of them on a rename.
let pending = Promise.resolve();
export function ordered<T>(job: () => Promise<T>): Promise<T> {
  const next = pending.then(job);
  pending = next.then(() => {}, () => {});
  return next;
}

const collections = ["settings", "notify", "drafts"] as const;
const legacy = { settings: "app", notify: "marks", drafts: null };

/** A single checked commit claims legacy preferences once, or moves a proven rename. */
export async function indexAccount(storage: Pick<Storage, "get" | "commit">, user: string, id?: string) {
  const key = keyOf(user);
  const { document } = await storage.get<Index>("accounts", "index");
  if (document && (document.value.v !== 1 || !Array.isArray(document.value.owners))) throw new Error("Unknown account index");
  const owners = document?.value.owners ?? [];
  const named = owners.find(entry => entry.key === user);
  if (named?.id && id && named.id !== id) throw new Error("Account id mismatch");
  const previous = id ? owners.find(entry => entry.id === id && entry.key !== user) : undefined;
  const current = { key: user, id: id ?? named?.id, lastUsedMs: Date.now() };
  const index: Index = { v: 1, owners: [...owners.filter(entry => entry !== named && entry !== previous), current] };
  const target = { collection: "accounts", key: "index" };
  const batch: Required<StorageBatch> = {
    checks: [{ ...target, expectedRevision: document?.revision ?? null }],
    puts: [{ ...target, value: index }],
    deletes: [],
  };
  if (!document || previous) {
    for (const collection of collections) {
      const from = previous ? keyOf(previous.key) : legacy[collection];
      if (!from) continue;
      const { document: source } = await storage.get<Record<string, unknown>>(collection, from);
      batch.checks.push({ collection, key: from, expectedRevision: source?.revision ?? null });
      if (!source) continue;
      const value = { ...source.value, v: 1 };
      if (previous && collection === "notify") Object.assign(value, { account: user });
      batch.checks.push({ collection, key, expectedRevision: null });
      batch.puts.push({ collection, key, value });
      if (previous) batch.deletes.push({ collection, key: from });
    }
  }
  await storage.commit(batch);
  const copies = batch.puts.slice(1);
  await Promise.all(copies.map(async item => {
    const { document: copy } = await storage.get<Record<string, unknown>>(item.collection, key);
    if (!copy || Object.entries(item.value as object).some(([field, value]) =>
      JSON.stringify(copy.value[field]) !== JSON.stringify(value))) throw new Error("Account copy unavailable");
  }));
  return { key, accounts: index.owners.map(entry => entry.key), count: index.owners.length, copied: copies.length, renamed: !!previous };
}
