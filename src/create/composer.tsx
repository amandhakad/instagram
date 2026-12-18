import { useEffect, useId, useRef, useState } from "react";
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
  const { back, setLeaveGuard } = useRouterActions();
  const [file, select] = useState(draft?.file);
  const [caption, edit] = useState(draft?.caption ?? "");
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const [attached, lock] = useState(draft?.attached ?? false);
  const handed = useRef(false);
  const attaching = useRef(false);
  const captionId = "post-caption-" + useId();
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
    return () => setLeaveGuard(null);
  }, [file, caption, setLeaveGuard]);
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
    if (file && !attached) void next(true);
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
  const next = async (finish = false) => {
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
      if (finish) return reveal(true);
      say("Check your photo in the Instagram editor. Paste your caption there before sharing.");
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
      if (!live() || generation !== site.state.generation) return;
      const selected = await site.command<{ status?: string }>("create.post", args, { deadlineMs: 2000 });
      if (!live()) return;
      if (selected.value?.status === "located") return say("Dry run. Found the photo input. Nothing was attached.");
      if (selected.outcome !== "done" || selected.value?.status || generation !== site.state.generation)
        return say("Couldn't select Post. Open Create on Instagram to continue.");
      attempted = true;
      const result = await site.command<{ status?: string }>("create.attach", args, { deadlineMs: 8000 });
      if (turn !== epoch || !mounted.current) return;
      // Navigation can retire the original command after the picker accepted
      // its file. Only inspect the destination. Never attach a second time.
      const observed = result.outcome === "done" && !result.value?.status && result.action.outcome === "observed";
      const editor = observed || await editorOpen();
      if (turn !== epoch || !mounted.current) return;
      metric("create.attach", { outcome: result.outcome, status: result.value?.status, editor, dryRun });
      if (editor) return showEditor();
      if (result.action.partial || result.action.outcome === "unknown" || (result.action.completedSteps ?? 0) >= 1) {
        lock(true);
        return say("Check the editor on Instagram before trying again.");
      }
      if (result.value?.status === "unavailable" || result.outcome === "failed") return say("Couldn't identify the photo input. Use Post on Instagram.");
      lock(true);
      say("Check the editor on Instagram before trying again.");
    } catch {
      const editor = await editorOpen();
      if (!live()) return;
      if (attempted) metric("create.attach", { outcome: "lost", editor, dryRun: false });
      if (editor) return showEditor();
      lock(attempted);
      say(attempted ? "Check the editor on Instagram before trying again." : "Couldn’t open Create. Try again.");
    } finally { attaching.current = false; wait(false); }
  };
  return <BottomSheet open label="Create" onClose={() => back()} low={file ? 0.88 : 0.44} high={0.94} expand={!!file}
    header={<h2 className="rl-sheet-title">{file ? "New post" : "Create"}</h2>}>
    <div className="rl-options create-post">
      {file ? <>
        <img src={file.previewUrl} alt="Selected photo" />
        {!attached && <button type="button" className="link" disabled={busy} onClick={() => { clear(); select(undefined); }}>Remove photo</button>}
        <label id={captionId + "-label"} htmlFor={captionId}>Caption</label>
        <textarea id={captionId} name="post-caption" aria-labelledby={captionId + "-label"} disabled={busy} rows={3} placeholder="Write a caption…" aria-label="Caption" maxLength={2200} value={caption} onChange={event => edit(event.target.value)} />
        {caption && <button type="button" className="secondary" onClick={() => void copy(caption).then(ok => say(ok ? "Caption copied" : "Select the caption to copy it."))}>Copy caption</button>}
        {!attached && <button className="primary" type="button" disabled={busy || writing || !owner} onClick={() => void next()}>Next</button>}
        {!busy && (attached || !writing && owner) && <WebAction label="Finish in Instagram" open={website} />}
      </> : <>
        {hacklet.limits.userActions ? <button type="button" className="rl-option" disabled={busy} onClick={choose}>Post a photo</button> : <WebAction label="Post in Instagram" open={website} />}
        <WebAction label="Story in Instagram" open={website} />
        <WebAction label="Reel options in Instagram" open={website} />
      </>}
      <p className="muted" role="status">{message || "Choose one JPEG. Instagram handles editing and publishing. Its mobile menu may only offer Post and Story."}</p>
    </div>
  </BottomSheet>;
}
