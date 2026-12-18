/**
 * One document written over whatever is stored. The host takes a write only with a check of the
 * revision it replaces ("Every modification requires a revision check"), so this reads that
 * revision just before and sends it; a write by someone else between the two fails the check, and
 * the write is tried once more over the newer revision.
 */
import type { Storage } from "hacklet/sdk";

export async function putDocument(storage: Pick<Storage, "get" | "commit">, collection: string, key: string, value: unknown, retry = true): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const { document } = await storage.get(collection, key);
    try {
      await storage.commit({ checks: [{ collection, key, expectedRevision: document?.revision ?? null }], puts: [{ collection, key, value }] });
      return;
    } catch (error) {
      if (!retry || attempt >= 1) throw error;
    }
  }
}
