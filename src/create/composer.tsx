import { useEffect, useRef, useState } from "react";
import { useFilePicker, useHacklet, useRouterActions, useStore } from "hacklet/sdk/react";
import { useData } from "../ui/data";
import { owner, epoch } from "../data/account";
import { metric } from "../data/metrics";
import { WebAction, copy } from "../sheets/share";
import { BottomSheet } from "../music/bottom-sheet";
import "./create.css";

export function CreateScreen() {
  const hacklet = useHacklet();
  const { actions } = useData();
  const { files, pick, clear } = useFilePicker();
  const { back, setLeaveGuard, viewWebsite } = useRouterActions();
  const [caption, edit] = useState("");
  const [message, say] = useState("");
  const [busy, wait] = useState(false);
  const [attached, lock] = useState(false);
  const mounted = useRef(true);
  const writing = useStore(actions.running).has("primary");
  const file = files[0];
  const site = hacklet.context("primary");
  const turn = epoch;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!file && !caption) return;
    setLeaveGuard("Discard this post draft?");
    return () => setLeaveGuard(null);
  }, [file, caption, setLeaveGuard]);
  const website = () => {
    setLeaveGuard(null);
    if (!attached) void site.command("openCreate");
    viewWebsite("primary");
  };
  const choose = () => {
    wait(true);
    void pick({ accept: ["image/jpeg"] }).catch(() => say("Couldn't open the picker. Try again or continue on Instagram."))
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
      metric("create.attach", { outcome: result.outcome, status: result.value?.status, dryRun });
      if (result.value?.status === "located") return say("Dry run. Found the photo input. Nothing was attached.");
      if (result.action.partial || String(result.action.outcome) === "unknown") {
        lock(true);
        return say("Check the editor on Instagram before trying again.");
      }
      if (result.value?.status === "unavailable" || result.outcome === "failed") return say("Couldn't identify the photo input. Use Post on Instagram.");
      lock(true);
      say(result.outcome === "done" ? "Check your photo in the Instagram editor. Paste your caption there before sharing." : "Check the editor on Instagram before trying again.");
    } finally { wait(false); }
  };
  return <BottomSheet open label="Create" onClose={() => back()} low={file ? 0.88 : 0.44} high={0.94} expand={!!file}
    header={<h2 className="rl-sheet-title">{file ? "New post" : "Create"}</h2>}>
    <div className="rl-options create-post">
      {file ? <>
        <img src={file.previewUrl} alt="Selected photo" />
        {!attached && <button type="button" className="link" disabled={busy} onClick={clear}>Remove photo</button>}
        <textarea rows={3} placeholder="Write a caption…" aria-label="Caption" maxLength={2200} value={caption} onChange={event => edit(event.target.value)} />
        {caption && <button type="button" className="secondary" onClick={() => void copy(caption).then(ok => say(ok ? "Caption copied" : "Select the caption to copy it."))}>Copy caption</button>}
        {!attached && <button className="primary" type="button" disabled={busy || writing || !owner} onClick={() => void next()}>Next</button>}
        <WebAction label="Finish in Instagram" open={website} />
      </> : <>
        {hacklet.limits.userActions ? <button type="button" className="rl-option" disabled={busy} onClick={choose}>Post a photo</button> : <WebAction label="Post in Instagram" open={website} />}
        <WebAction label="Story in Instagram" open={website} />
        <WebAction label="Reel options in Instagram" open={website} />
      </>}
      <p className="muted" role="status">{message || "Choose one JPEG. Instagram handles editing and publishing. Its mobile menu may only offer Post and Story."}</p>
    </div>
  </BottomSheet>;
}
