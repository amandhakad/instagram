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
  const { back, setLeaveGuard } = useRouterActions();
  const [file, select] = useState(draft?.file);
  const [caption, edit] = useState(draft?.caption ?? "");
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const [attached, lock] = useState(draft?.attached ?? false);
  const handed = useRef(false);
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
  const website = () => {
    if (busy || handed.current || turn !== epoch || !site.state.url) return;
    setLeaveGuard(null);
    handed.current = true;
    returning = { file, caption, attached, release: clear };
    if (!attached) void site.command("openCreate");
    reviewWebsite(site.state.url, "primary");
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
    if (!file || !owner || busy || attached || writing) return;
    wait(true);
    say("Opening the Instagram editor…");
    try {
      const dryRun = localStorage.getItem("instagram.dryRun") === "1";
      const opened = await site.command("openCreate", {}, { deadlineMs: 5000 });
      if (turn !== epoch || !mounted.current) return;
      if (opened.outcome !== "done") return say("Open Create on Instagram to continue.");
      const result = await site.command<{ status?: string }>("create.attach", { account: owner, file: file.id, dryRun }, { deadlineMs: 8000 });
      if (turn !== epoch || !mounted.current) return;
      const editor = result.outcome === "done" && !result.value?.status && result.action.outcome === "observed";
      metric("create.attach", { outcome: result.outcome, status: result.value?.status, editor, dryRun });
      if (result.value?.status === "located") return say("Dry run. Found the photo input. Nothing was attached.");
      if (result.action.partial || String(result.action.outcome) === "unknown") {
        lock(true);
        return say("Check the editor on Instagram before trying again.");
      }
      if (result.value?.status === "unavailable" || result.outcome === "failed") return say("Couldn't identify the photo input. Use Post on Instagram.");
      lock(true);
      say(editor ? "Check your photo in the Instagram editor. Paste your caption there before sharing." : "Check the editor on Instagram before trying again.");
    } finally { wait(false); }
  };
  return <BottomSheet open label="Create" onClose={() => back()} low={file ? 0.88 : 0.44} high={0.94} expand={!!file}
    header={<h2 className="rl-sheet-title">{file ? "New post" : "Create"}</h2>}>
    <div className="rl-options create-post">
      {file ? <>
        <img src={file.previewUrl} alt="Selected photo" />
        {!attached && <button type="button" className="link" disabled={busy} onClick={() => { clear(); select(undefined); }}>Remove photo</button>}
        <textarea rows={3} placeholder="Write a caption…" aria-label="Caption" maxLength={2200} value={caption} onChange={event => edit(event.target.value)} />
        {caption && <button type="button" className="secondary" onClick={() => void copy(caption).then(ok => say(ok ? "Caption copied" : "Select the caption to copy it."))}>Copy caption</button>}
        {!attached && <button className="primary" type="button" disabled={busy || writing || !owner} onClick={() => void next()}>Next</button>}
        {!busy && <WebAction label="Finish in Instagram" open={website} />}
      </> : <>
        {hacklet.limits.userActions ? <button type="button" className="rl-option" disabled={busy} onClick={choose}>Post a photo</button> : <WebAction label="Post in Instagram" open={website} />}
        <WebAction label="Story in Instagram" open={website} />
        <WebAction label="Reel options in Instagram" open={website} />
      </>}
      <p className="muted" role="status">{message || "Choose one JPEG. Instagram handles editing and publishing. Its mobile menu may only offer Post and Story."}</p>
    </div>
  </BottomSheet>;
}
