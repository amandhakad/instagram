import { pageTitle } from "../shared/title";
import { useHacklet } from "hacklet/sdk/react";
import { Icon } from "../components/ui";
import { useData } from "../ui/data";
import { reviewWebsite } from "../navigation";

export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

export function WebAction({ label, open }: { label: string; open(): void }) {
  return <button type="button" className="rl-option website-cue" onClick={open}>{label}<Icon name="external" /></button>;
}

/** Android can supply its own escaped page title for a URL-only share. */
export function profileShare(url: string) {
  const user = new URL(url).pathname.split("/")[1];
  const title = pageTitle("@" + user + " • Instagram");
  return { title, text: title + "\n" + url };
}

export function LinkActions({ url, context, close, profile = false }: {
  url: string; context: string; close(): void; profile?: boolean;
}) {
  const hacklet = useHacklet();
  const { actions } = useData();
  const notify = (text: string) => actions.notice.set({ context, text });
  const website = () => { close(); reviewWebsite(url, context); };
  return <div className="rl-options">
    {hacklet.limits.userActions ? <button type="button" className="rl-option" onClick={() => {
      void hacklet.share(profile ? profileShare(url) : { url, title: "Instagram" }).catch(() => notify("Couldn't open sharing."));
      close();
    }}>{profile ? "Share profile" : "Share to…"}</button> : <WebAction label="Share in website" open={website} />}
    <button type="button" className="rl-option" onClick={() => {
      void copy(url).then(ok => notify(ok ? "Link copied" : "Couldn't copy the link."));
      close();
    }}>Copy link</button>
    {!profile && <WebAction label="Send in Instagram" open={website} />}
  </div>;
}
