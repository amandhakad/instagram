import type { Hacklet } from "hacklet/sdk";
import { ordered } from "./account.ts";
import { putDocument } from "../alerts/put.ts";

interface DraftDocument { v: 1; texts: Record<string, string> }

/** Only edits made here. Never copy a website composer, message, caption or reply prefix. */
export function createDrafts(hacklet: Pick<Hacklet, "storage" | "debug">) {
  let key: string | undefined;
  let turn = 0;
  let texts: Record<string, string> = {};
  let ready = false;
  let failed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };
  const error = (started: number) => {
    if (started !== turn) return;
    failed = true;
    hacklet.debug("drafts", { event: "storage-failed" });
    notify();
  };
  function flush() {
    if (!timer || !key) return;
    clearTimeout(timer);
    timer = undefined;
    const target = key;
    const started = turn;
    const value: DraftDocument = { v: 1, texts: { ...texts } };
    void ordered(() => putDocument(hacklet.storage, "drafts", target, value, false))
      .catch(() => error(started));
  }
  function select(next?: string) {
    if (key === next) return;
    flush();
    key = next;
    const started = ++turn;
    texts = {};
    ready = failed = false;
    notify();
    if (!next) return;
    void ordered(async () => {
      const { document } = await hacklet.storage.get<DraftDocument>("drafts", next);
      if (started !== turn) return;
      if (document && (document.value.v !== 1 || !document.value.texts)) throw new Error("Unknown draft format");
      texts = { ...document?.value.texts };
      ready = true;
      notify();
    }).catch(() => error(started));
  }
  function edit(id: string, text: string) {
    if (!ready || !key) return;
    if (text) texts[id] = text;
    else delete texts[id];
    clearTimeout(timer);
    timer = setTimeout(flush, 250);
    notify();
  }
  return {
    select, edit, flush,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    read: (id: string) => ready ? texts[id] ?? "" : null,
    failed: () => failed,
  };
}
