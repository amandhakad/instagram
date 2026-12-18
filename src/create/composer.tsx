import { useEffect, useRef, useState } from "react";
import type { PickedFile } from "hacklet/sdk";
import { reviewWebsite } from "../navigation";
import { useHacklet, useRouterActions, useStore } from "hacklet/sdk/react";
import { useData } from "../ui/data";
import { owner, epoch, scoped } from "../data/account";
import { metric } from "../data/metrics";
import { WebAction, copy } from "../sheets/share";
import { BottomSheet } from "../music/bottom-sheet";
import "./create.css";

// The website removes the overlay. Keep its handle only for this visit.
type Draft = { file?: PickedFile; caption: string; attached: boolean; release(): void };
let returning: Draft | undefined;
scoped(() => { returning?.release(); returning = undefined; });

export function CreateScreen() {
  const hacklet = useHacklet();
  const { actions } = useData();
  const [draft] = useState(() => returning);
  const { back, setLeaveGuard, onConfirmLeave } = useRouterActions();
  const [discard, confirmDiscard] = useState<(() => void) | null>(null);
  const [file, select] = useState(draft?.file);
  const [caption, edit] = useState(draft?.caption ?? "");
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const [attached, lock] = useState(draft?.attached ?? false);
  const handed = useRef(false);
  const attaching = useRef(false);
  const held = useRef(file);
  const clear = () => {
    const current = held.current;
    held.current = undefined;
    if (current) void hacklet.files.release([current.id]).catch(() => {});
  };
  const mounted = useRef(true);
  const writing = useStore(actions.running).has("primary");
  const site = hacklet.context("primary");
  const turn = epoch;
  useEffect(() => {
    mounted.current = true;
    if (draft && returning === draft) {
      returning = undefined;
      metric("create.return", { photo: !!file, caption: !!caption, attached });
    }
    return () => {
      mounted.current = false;
      if (!handed.current) clear();
    };
  }, []);
  useEffect(() => {
    if (!file && !caption) return;
    setLeaveGuard("Discard this post draft?");
    const stop = onConfirmLeave((_message, leave) => {
      if (!handed.current && mounted.current) confirmDiscard(() => leave);
    });
    return () => { stop(); setLeaveGuard(null); };
  }, [file, caption, setLeaveGuard, onConfirmLeave]);
  const reveal = (sent: boolean) => {
    if (handed.current || turn !== epoch || !site.state.url || !mounted.current) return;
    setLeaveGuard(null);
    handed.current = true;
    returning = { file, caption, attached: sent, release: clear };
    if (!file) void site.command("openCreate");
    reviewWebsite(site.state.url, "primary");
  };
  const website = () => {
    if (busy || attaching.current) return;
    if (file && !attached) void next();
    else reveal(attached);
  };
  const choose = () => {
    wait(true);
    void hacklet.files.pick({ accept: ["image/jpeg"] }).then(([picked]) => {
      if (!picked) return;
      if (!mounted.current || turn !== epoch) return hacklet.files.release([picked.id]);
      held.current = picked;
      select(picked);
    }).catch(() => say("Couldn't open the picker. Try again or continue on Instagram."))
      .finally(() => wait(false));
  };
  const next = async () => {
    if (!file || !owner || busy || attached || writing || attaching.current || turn !== epoch) return;
    attaching.current = true;
    wait(true);
    let attempted = false;
    const live = () => turn === epoch && mounted.current;
    const editorOpen = async () => {
      if (!attempted || !live()) return false;
      try {
        return (await site.command<boolean>("create.editor", {}, { deadlineMs: 1200 })).value === true;
      } catch { return false; }
    };
    const showEditor = () => {
      lock(true);
      reveal(true);
    };
    say("Opening the Instagram editor…");
    try {
      const dryRun = localStorage.getItem("instagram.dryRun") === "1";
      const opened = await site.command("openCreate", {}, { deadlineMs: 5000 });
      if (turn !== epoch || !mounted.current) return;
      if (opened.outcome !== "done") return say("Open Create on Instagram to continue.");
      const args = { account: owner, file: file.id, dryRun };
      const generation = site.state.generation;
      // The dialog appears before its entrance transition finishes.
      await new Promise(resolve => setTimeout(resolve, 250));
      if (!live()) return;
      if (generation !== site.state.generation) return say("Instagram changed pages. Open Create again.");
      const selected = await site.command<{ status?: string }>("create.post", args, { deadlineMs: 2000 });
      if (!live()) return;
      metric("create.selection", { outcome: selected.outcome, status: selected.value?.status });
      if (selected.value?.status === "located") return say("Dry run. Found the photo input. Nothing was attached.");
      if (selected.outcome !== "done" || selected.value?.status || generation !== site.state.generation)
        return say("Couldn't select Post. Open Create on Instagram to continue.");
      attempted = true;
      const result = await site.command<{ status?: string }>("create.attach", args, { deadlineMs: 8000 });
      if (turn !== epoch || !mounted.current) return;
      // Delivery only proves the file events ran. The user asked to open
      // Instagram, so reveal this document even if the editor is still mounting.
      const delivered = result.outcome === "done" && !result.value?.status && result.action.outcome === "observed";
      const possible = delivered || result.outcome === "retry" || result.action.partial || result.action.outcome === "unknown" ||
        (result.action.completedSteps ?? 0) > 0;
      const editor = possible && await editorOpen();
      if (!live()) return;
      metric("create.attach", { outcome: result.outcome, status: result.value?.status, delivered, editor, dryRun });
      if (possible) return showEditor();
      say("Couldn't identify the photo input. Use Post on Instagram.");
    } catch {
      const editor = await editorOpen();
      if (!live()) return;
      if (attempted) metric("create.attach", { outcome: "lost", editor, dryRun: false });
      if (attempted) return showEditor();
      say("Couldn't open Create. Try again.");
    } finally { attaching.current = false; wait(false); }
  };
  return <>
    <BottomSheet open={!discard} label="Create" onClose={() => back()} low={file ? 0.88 : 0.44} high={0.94} expand={!!file}
      header={<h2 className="rl-sheet-title">{file ? "New post" : "Create"}</h2>}>
      <div className="rl-options create-post">
        {file ? <>
          <img src={file.previewUrl} alt="Selected photo" />
          {!attached && <button type="button" className="link" disabled={busy} onClick={() => { clear(); select(undefined); }}>Remove photo</button>}
          <span>Caption</span>
          <textarea name="post-caption" disabled={busy} rows={3} placeholder="Write a caption…" aria-label="Caption" maxLength={2200} value={caption} onChange={event => edit(event.target.value)} />
          {caption && <button type="button" className="secondary" onClick={() => void copy(caption).then(ok => say(ok ? "Caption copied" : "Select the caption to copy it."))}>Copy caption</button>}
          {!attached && <button className="primary" type="button" disabled={busy || writing || !owner} onClick={website} aria-label="Next, open Instagram editor">Next ↗</button>}
          {!busy && (attached || !writing && owner) && <WebAction label="Finish in Instagram" open={website} />}
        </> : <>
          {hacklet.limits.userActions ? <button type="button" className="rl-option" disabled={busy} onClick={choose}>Post a photo</button> : <WebAction label="Post in Instagram" open={website} />}
          <WebAction label="Story in Instagram" open={website} />
          <WebAction label="Reel options in Instagram" open={website} />
        </>}
        <p className="muted" role="status">{message || "Choose one JPEG. Instagram handles editing and publishing. Its mobile menu may only offer Post and Story."}</p>
      </div>
    </BottomSheet>
    {discard && <BottomSheet open label="Discard this post draft?" low={0.36} high={0.36}
      onClose={() => confirmDiscard(null)} header={<h2 className="rl-sheet-title">Discard this post draft?</h2>}>
      <button type="button" className="rl-option" onClick={() => confirmDiscard(null)}>Keep editing</button>
      <button type="button" className="rl-option danger" onClick={() => {
        confirmDiscard(null);
        discard();
      }}>Discard draft</button>
    </BottomSheet>}
  </>;
}
