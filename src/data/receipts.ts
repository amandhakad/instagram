import type { Hacklet } from "hacklet/sdk";

/** Hacklet 0.0.3 can reuse a journal lease after restart. Keep the logical
 * field stable for recovery, but never reuse a sequence space for a grant. */
export async function reserveReceipt({ storage, actions }: Hacklet, account: string, field: string) {
  const address = { collection: "receipts", key: account + ":" + field };
  const { document } = await storage.get<{ v: 1; key: string }>(address.collection, address.key);
  if (document && (document.value.v !== 1 || !document.value.key)) throw new Error("Unknown receipt pointer");
  const previous = await actions.lookup(account, document?.value.key ?? field);
  // A superseded grant never ran. It still counts against the host's unread quota.
  for (const item of previous) if (item.state === "superseded") await item.consume();
  const prior = previous.find(item => item.state === "unknown" || item.state === "dispatching")
    ?? previous.find(item => item.state !== "superseded");
  if (prior) return { prior, key: document?.value.key ?? field };

  const key = crypto.randomUUID();
  await storage.commit({
    checks: [{ ...address, expectedRevision: document?.revision ?? null }],
    puts: [{ ...address, value: { v: 1, key } }],
  });
  return {
    key,
    async release() {
      // perform can lose its consume reply. Never orphan an unread receipt.
      const [unread, saved] = await Promise.all([
        actions.lookup(account, key),
        storage.get<{ key: string }>(address.collection, address.key),
      ]);
      if (unread.length || saved.document?.value.key !== key) return;
      await storage.commit({
        checks: [{ ...address, expectedRevision: saved.document.revision }],
        deletes: [address],
      });
    },
  };
}
