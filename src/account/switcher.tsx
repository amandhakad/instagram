import { useRef, useState, useEffect } from "react";
import { useHacklet, useRouter, useStore } from "hacklet/sdk/react";
import { epoch, owner } from "../data/account";
import { metric } from "../data/metrics";
import { finishAccountLogin } from "../navigation";
import { profileUrl, validUser } from "../model";
import { useData } from "../ui/data";
import { Avatar, Icon } from "../components/ui";
import { BottomSheet } from "../music/bottom-sheet";
import "./account.css";

function waitFor(store: { subscribe(check: () => void): () => void }, ready: () => boolean, ms: number) {
  if (ready()) return Promise.resolve();
  return new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); off(); resolve(); };
    const timer = setTimeout(finish, ms);
    const off = store.subscribe(() => { if (ready()) finish(); });
  });
}
type List = { names?: string[]; summary?: Record<string, number | boolean> };

export function AccountSwitcher() {
  const hacklet = useHacklet();
  const { active, back } = useRouter();
  const { settings, actions, session, epoch: ownerChanges } = useData();
  const me = useStore(session).value;
  const { accounts } = useStore(settings);
  const [live, update] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, say] = useState("");
  const primary = hacklet.context("primary");
  const from = useRef({ active, index: primary.state.index, url: primary.state.url ?? "" }).current;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const names = [...new Set([owner, ...(accounts ?? []), ...live].filter(validUser))];
  const close = () => {
    if (busy) return;
    if (primary.state.index === from.index + 1) void primary.back();
    back();
  };
  const start = async (target?: string, inspect = false) => {
    const account = owner;
    if (!account || busy || actions.switching.getSnapshot()) return;
    const generation = epoch;
    const current = () => alive.current && generation === epoch && owner === account;
    actions.switching.set(true);
    setBusy(inspect ? "list" : target ?? "+");
    say("Finishing…");
    const reveal = () => {
      if (current()) finishAccountLogin(from.active, from.index, from.url);
    };
    try {
      await waitFor(actions.running, () => !actions.running.getSnapshot().size, 2000);
      if (!current()) return;
      if (actions.running.getSnapshot().size) return say("A change is still pending. Check it before switching accounts.");
      say(target ? "Switching accounts…" : "Opening Instagram…");
      const url = profileUrl(account);
      if (primary.state.url?.toLowerCase() !== url) await primary.navigate(url);
      if (!current()) return;
      if (!hacklet.limits.userActions) return reveal();
      const opened = await primary.command("accounts.open", { account }, { deadlineMs: 7000, onNavigate: "retry" });
      if (!current()) return;
      const result = await primary.command<List>("accounts.read", { account }, { deadlineMs: 2000 });
      if (!current()) return;
      const list = result.value;
      metric("accounts.dialog", { ...list?.summary, open: opened.outcome, read: result.outcome });
      update(list?.names ?? []);
      if (inspect && list?.names?.length) {
        say("Choose an account to switch.");
        return;
      }
      if (inspect) {
        say(list?.summary?.login ? "Instagram asks for sign-in. Use Add Instagram account to continue." : "No account list found. Check Instagram's account menu.");
        return;
      }
      if (!target && list?.summary?.add === 1) await primary.command("accounts.add", { account }, { deadlineMs: 6500 });
      if (target && list?.names?.includes(target) && localStorage.getItem("instagram.dryRun") !== "1") {
        if (!current()) return;
        const switched = await primary.command("accounts.switch", { account, target }, { deadlineMs: 7000 });
        metric("accounts.switch", { outcome: switched.outcome });
        if (switched.outcome === "done" || switched.action.outcome === "unknown") {
          // The session feed retires this overlay and takes the new owner Home.
          await waitFor(ownerChanges, () => owner !== account || generation !== epoch, 5000);
          if (current()) say("Check which account is active on Instagram.");
          return;
        }
      }
      reveal();
    } catch {
      if (current()) say("Couldn't open the account menu. Try again from your profile.");
    } finally {
      // changeOwner already releases the old lock. Never release a newer owner's lock.
      if (generation === epoch) actions.switching.set(false);
      if (current()) setBusy(null);
    }
  };
  return <BottomSheet open label="Instagram accounts" low={0.48} high={0.85} onClose={close}
    header={<h2 className="rl-sheet-title">Instagram accounts</h2>}>
    {names.map(name => <button type="button" className="row" key={name} aria-current={name === owner || undefined}
      disabled={!!busy} onClick={() => name === owner ? close() : void start(name)}>
      <Avatar name={name} src={me && name === owner ? me.avatar : null} size={52} />
      <span className="row-text">{name}</span>
      {name === owner ? <span aria-label="Active account">✓</span> : busy === name ? "…" : <Icon name="external" />}
    </button>)}
    {hacklet.limits.userActions && <button type="button" className="row" disabled={!!busy || !owner} onClick={() => void start(undefined, true)}>Check for other accounts</button>}
    <button type="button" className="row" disabled={!!busy || !owner} onClick={() => void start()}>
      <Icon name="plus" /> {hacklet.limits.userActions ? "Add Instagram account" : "Switch accounts in website"} <Icon name="external" />
    </button>
    <p role="status" className="muted padded">{message || "Sign in or finish switching on Instagram."}</p>
  </BottomSheet>;
}
