import { epoch } from "../data/account.ts";
import { useState } from "react";
import { HackletError } from "hacklet/sdk";
import { ScrollMemory, useRouterActions, useHacklet, useStore } from "hacklet/sdk/react";
import { InlineError, TopBar } from "../components/ui";
import { useData } from "../ui/data";
import type { Settings } from "../settings";

type KindKey = "notifyMessages" | "notifyLikes" | "notifyComments" | "notifyFollows" | "notifyMentions";
const KINDS: { key: KindKey; label: string }[] = [
  { key: "notifyMessages", label: "Messages" },
  { key: "notifyLikes", label: "Likes" },
  { key: "notifyComments", label: "Comments" },
  { key: "notifyFollows", label: "New followers" },
  { key: "notifyMentions", label: "Mentions and tags" },
];

function Switch({ label, sub, on, disabled, onChange }: { label: string; sub?: string; on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  return <label className="row switch-row">
    <span className="row-text"><span>{label}</span>{sub && <span className="muted">{sub}</span>}</span>
    <input aria-label={label} type="checkbox" role="switch" className="switch" checked={on} disabled={disabled} onChange={event => onChange(event.currentTarget.checked)} />
  </label>;
}

/**
 * Settings, an overlay screen opened from the account's own profile. Notifications (decision-0015):
 * the switch turns them on through Hacklet straight from its tap, which asks Android when needed;
 * each kind has its own switch. Everything here is kept in applet storage on the phone.
 */
export function SettingsScreen() {
  const hacklet = useHacklet();
  const { navigate } = useRouterActions();
  const store = useData().settings;
  const { settings, loaded, failed, accounts } = useStore(store);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const can = hacklet.limits.userActions === true;

  const save = (change: Partial<Settings>) => {
    setError(null);
    store.save(change).catch(() => setError("Couldn't save the setting. Try again."));
  };
  const turn = (on: boolean) => {
    if (!on) return save({ notify: false });
    if (!can || asking) return;
    setError(null);
    setAsking(true);
    // Called in the tap itself: Hacklet refuses it later (USER_ACTION_REQUIRED).
    const turn = epoch;
    hacklet.notifications.enable()
      .then(enabled => {
        if (epoch !== turn) return;
        save({ notify: enabled });
        if (!enabled) setError("Android didn't allow notifications. Allow them in Applet info.");
      }, failure => setError(failure instanceof HackletError && failure.code === "USER_ACTION_REQUIRED"
        ? "Tap the switch again to turn notifications on." : "Couldn't turn notifications on."))
      .finally(() => setAsking(false));
  };

  return <>
    <TopBar title="Settings" />
    <ScrollMemory className="screen settings">
      <h2 className="settings-head">Instagram accounts</h2>
      <button type="button" className="row" onClick={() => navigate({ screen: "accounts" })}>
        <span className="row-text">{accounts?.join(", ") || "Switch or add account"}</span>
      </button>
      <h2 className="settings-head">Notifications</h2>
      <Switch label="Notifications" on={settings.notify} disabled={!loaded || asking || (!can && !settings.notify)}
        sub={can ? undefined : "Not available on this phone."} onChange={turn} />
      {failed && <InlineError>Couldn’t load settings. Reopen Instagram to try again.</InlineError>}
      {error && <InlineError>{error}</InlineError>}
      <p className="settings-note muted">They come while Instagram is open on this phone, in front or in the background, from what its pages load anyway. Nothing is notified for the screen you are looking at.</p>
      {settings.notify && <>
        <h2 className="settings-head">Notify me about</h2>
        {KINDS.map(kind => <Switch key={kind.key} label={kind.label} on={settings[kind.key]} onChange={on => save({ [kind.key]: on })} />)}
      </>}
    </ScrollMemory>
  </>;
}
