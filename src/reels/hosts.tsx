/**
 * The screens of Reels' own pages (decision-0021). Instagram's `/reels/`, `/reel/<code>/` and
 * `/reels/audio/<id>/` are hosts: black, and in front with no overlay a host opens its overlay
 * (the pager or the audio page). Overlays are never remounted by the page's own history entries.
 *
 * In front again after the person closed the Reels overlays, a host whose entry is theirs (at or past
 * the history index they opened on) steps the page back too, so Back leaves Reels rather than
 * opening the pager again. After the website was shown for something only
 * it does (Send, Use audio), the host opens the overlay the person left.
 */
import { useLayoutEffect } from "react";
import { useRevealed, useScreen, useScreenActive, useTransition } from "hacklet/sdk/react";
import { useData } from "../ui/data.ts";
import { pagerParams, resolveHost } from "./session.ts";

function useHost(open: (() => { screen: string; params: Record<string, string> }) | null) {
  const active = useScreenActive();
  const screen = useScreen();
  const shown = useRevealed();
  const transition = useTransition();
  useLayoutEffect(() => {
    if (!active || shown || !screen) return;
    resolveHost(screen.key, open?.() ?? null);
    const frame = requestAnimationFrame(() => resolveHost(screen.key, null));
    return () => cancelAnimationFrame(frame);
  }, [active, shown, screen?.key, transition.seq]);
}

/** `/reels/` and `/reels/<code>/`: the Reels tab's pager. */
export function ReelsHost() {
  useHost(() => ({ screen: "reels", params: pagerParams({ source: "tab" }) }));
  return <div className="rl-host" aria-busy="true" />;
}

/** `/reel/<code>/` and `/<user>/reel/<code>/`: a pager starting at the reel. */
export function ReelHost() {
  const screen = useScreen();
  const code = screen?.params.code ?? null;
  const { known } = useData();
  const post = code ? known.post(code) : null;
  const poster = post?.poster ?? post?.media?.[0]?.src ?? (code ? known.tile(code)?.src : null);
  const context = screen?.context ?? "primary";
  useHost(code ? () => ({ screen: "reels", params: pagerParams({ source: "code", code, context }) }) : null);
  return <div className="rl-host" aria-busy="true">
    {poster && <img className="rl-poster" src={poster} alt="" referrerPolicy="no-referrer" />}
  </div>;
}

/** `/reels/audio/<id>/`: the audio page. */
export function AudioHost() {
  const screen = useScreen();
  const id = screen?.params.id ?? null;
  const context = screen?.context ?? "primary";
  useHost(id ? () => ({ screen: "audio", params: { id, ...(context !== "primary" ? { context } : {}) } }) : null);
  return <div className="rl-host" aria-busy="true" />;
}
