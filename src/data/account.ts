import type { Storage, StorageBatch } from "hacklet/sdk";
import { metric } from "./metrics.ts";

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

interface Account { key: string; id?: string; isolated?: boolean; lastUsedMs: number }
interface Index { v: 1; owners: Account[] }
export const keyOf = (user: string, id?: string) => id ? "acct:" + id : "acct." + user.toLowerCase();
const accountKey = (entry: Account) => keyOf(entry.key, entry.isolated ? entry.id : undefined);

// Finish queued saves under their original keys before moving any of them on a rename.
let pending = Promise.resolve();
export function ordered<T>(job: () => Promise<T>): Promise<T> {
  const next = pending.then(job);
  pending = next.then(() => {}, () => {});
  return next;
}

const legacy = { settings: "app", notify: "marks", drafts: null };

/** A single checked commit claims legacy preferences once, or moves a proven rename. */
export async function indexAccount(storage: Pick<Storage, "get" | "commit">, user: string, id?: string) {
  const { document } = await storage.get<Index>("accounts", "index");
  if (document && (document.value.v !== 1 || !Array.isArray(document.value.owners))) throw Error("ACCOUNT_INDEX");
  const owners = document?.value.owners ?? [];
  const named = owners.find(entry => entry.key === user);
  const mismatch = named?.id && id && named.id !== id;
  if (mismatch) metric("account", { code: "ID_MISMATCH" });
  const previous = id ? owners.find(entry => entry.id === id && entry.key !== user) : undefined;
  const current: Account = { key: user, id: id ?? named?.id, lastUsedMs: Date.now() };
  if (mismatch || named?.isolated) current.isolated = true;
  const key = accountKey(current);
  const index: Index = { v: 1, owners: [...owners.filter(entry => entry !== named && entry !== previous), current] };
  const target = { collection: "accounts", key: "index" };
  const batch: Required<StorageBatch> = {
    checks: [{ ...target, expectedRevision: document?.revision ?? null }],
    puts: [{ ...target, value: index }],
    deletes: [],
  };
  if (!document || previous) {
    for (const [collection, oldKey] of Object.entries(legacy)) {
      const from = previous ? accountKey(previous) : oldKey;
      if (!from || from === key) continue;
      const { document: source } = await storage.get<Record<string, unknown>>(collection, from);
      batch.checks.push({ collection, key: from, expectedRevision: source?.revision ?? null });
      if (!source) continue;
      if ((await storage.get(collection, key)).document) {
        metric("account", { code: "TARGET_EXISTS" });
        continue;
      }
      const value: Record<string, unknown> = { ...source.value, v: 1 };
      if (previous && collection === "notify") value.account = user;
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
      JSON.stringify(copy.value[field]) !== JSON.stringify(value))) throw Error("ACCOUNT_COPY");
  }));
  return { key, accounts: index.owners.map(entry => entry.key), count: index.owners.length, copied: copies.length, renamed: !!previous };
}
