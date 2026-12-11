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
import { useEffect } from "react";
import { useRouter, useRouterActions, useScreen, useScreenActive } from "hacklet/sdk/react";
import { pagerParams, stepsBack, takeResume } from "./session.ts";

function useHost(open: (() => { screen: string; params: Record<string, string> }) | null) {
  const active = useScreenActive();
  const screen = useScreen();
  const router = useRouter();
  const { navigate, back } = useRouterActions();
  const overlays = router.state.overlay.length;
  useEffect(() => {
    if (!active || overlays > 0 || !open) return;
    const timer = setTimeout(() => {
      if (router.state.overlay.length > 0) return;
      const resume = takeResume();
      if (resume) navigate({ screen: resume.id, params: resume.params });
      else if (stepsBack(screen?.context ?? "primary")) back();
      else {
        const target = open();
        navigate({ screen: target.screen, params: target.params });
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [active, overlays]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const context = screen?.context ?? "primary";
  useHost(code ? () => ({ screen: "reels", params: pagerParams({ source: "code", code, context }) }) : null);
  return <div className="rl-host" aria-busy="true" />;
}

/** `/reels/audio/<id>/`: the audio page. */
export function AudioHost() {
  const screen = useScreen();
  const id = screen?.params.id ?? null;
  const context = screen?.context ?? "primary";
  useHost(id ? () => ({ screen: "audio", params: { id, ...(context !== "primary" ? { context } : {}) } }) : null);
  return <div className="rl-host" aria-busy="true" />;
}
