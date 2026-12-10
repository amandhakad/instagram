// putDocument against a storage that keeps the host's rule: every modification carries a check of
// the revision it replaces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { putDocument } from "../src/alerts/put.ts";

function hostStorage() {
  const docs = new Map();
  let revision = 0;
  const id = (collection, key) => `${collection}/${key}`;
  return {
    docs,
    async get(collection, key) { return { document: docs.get(id(collection, key)) ?? null, namespaceRevision: revision }; },
    async commit({ checks = [], puts = [] }) {
      for (const put of puts) {
        const check = checks.find(c => c.collection === put.collection && c.key === put.key);
        if (!check) throw Object.assign(new Error("Every modification requires a revision check"), { code: "INVALID_ARGUMENT" });
        if ((docs.get(id(put.collection, put.key))?.revision ?? null) !== check.expectedRevision) throw Object.assign(new Error("conflict"), { code: "CONFLICT" });
      }
      revision++;
      for (const put of puts) docs.set(id(put.collection, put.key), { key: put.key, value: put.value, revision });
      return { namespaceRevision: revision };
    },
  };
}

test("an unchecked put is refused, as the host does", async () => {
  const storage = hostStorage();
  await assert.rejects(storage.commit({ puts: [{ collection: "notify", key: "marks", value: 1 }] }));
});

test("putDocument creates, then replaces, a document", async () => {
  const storage = hostStorage();
  await putDocument(storage, "notify", "marks", { a: 1 });
  await putDocument(storage, "notify", "marks", { a: 2 });
  assert.deepEqual(storage.docs.get("notify/marks").value, { a: 2 });
});

test("a write between the read and the commit is retried once over the newer revision", async () => {
  const storage = hostStorage();
  await putDocument(storage, "notify", "marks", 1);
  const get = storage.get.bind(storage);
  let raced = false;
  storage.get = async (collection, key) => {
    const read = await get(collection, key);
    if (!raced) { raced = true; await storage.commit({ checks: [{ collection, key, expectedRevision: read.document.revision }], puts: [{ collection, key, value: "other" }] }); }
    return read;
  };
  await putDocument(storage, "notify", "marks", 3);
  assert.equal(storage.docs.get("notify/marks").value, 3);
});
