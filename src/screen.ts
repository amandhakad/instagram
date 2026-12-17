import { useEffect, useRef, useState } from "react";
import { useHacklet, useRouter, useScreen, useScreenActive, type RouteStatus } from "hacklet/sdk/react";
import { watchdog } from "./data/state.ts";
import { ROUTES } from "./routes";
import { pageKeys, type FeedName } from "./shared/feeds.ts";

const SCREEN_OF = new Map(ROUTES.map(route => [route.id, route.screen ?? route.id]));

/** True when the status's route renders `screen`, so the page's data belongs to that screen. */
export const onScreen = (status: RouteStatus, screen: string) =>
  status.routeId !== null && SCREEN_OF.get(status.routeId) === screen;

/** Instagram shows its controls only to an account. */
export const signedIn = (status: RouteStatus) => status.signedIn === true;

/** The context of the screen calling it: the one its page loads in. */
export function useScreenContext(): string {
  const own = useScreen();
  const router = useRouter();
  return own?.context ?? router.active;
}

/**
 * The route status of the screen's context, as the screen calling it sees it. The `ScreenStack`
 * keeps covered screens mounted, and the router's status follows the page in front: a screen
 * follows it only while it is in front and the page is one of its routes. Otherwise it keeps the
 * status it saw last, so a feed under a post keeps its rows instead of turning into a skeleton as
 * it is covered, and shows them at once on Back.
 */
export function usePageStatus(): RouteStatus {
  const router = useRouter();
  const own = useScreen();
  const live = router.status(own?.context);
  const kept = useRef<RouteStatus | null>(null);
  const front = !own || router.screen?.key === own.key;
  const mine = !own || own.overlay || onScreen(live, own.id);
  if (kept.current === null || (front && mine)) kept.current = live;
  return kept.current;
}

/**
 * The page a routed screen shows: its status, whether its data belongs to the screen, and the key
 * of each keyed feed it fills (null while the page is another screen's).
 */
export function useScreenPage(screen: string) {
  const page = usePageStatus();
  const context = useScreenContext();
  const here = onScreen(page, screen);
  const keys = here ? pageKeys(page.url) : [];
  const key = (feed: FeedName) => keys.find(entry => entry.feed === feed)?.key ?? null;
  return { page, context, here, key };
}

/** Keep the pull indicator bounded even if the website stops answering. */
export function useRefresh(page: RouteStatus, context: string) {
  const [late, setLate] = useState(false);
  const active = useScreenActive();
  const loading = page.status === "loading";
  useEffect(() => {
    setLate(false);
    if (active && loading) return watchdog(context, () => setLate(true));
  }, [active, loading, page.url, context]);
  return { busy: loading && !late };
}

/** True while the screen is the one in front: a covered or hidden screen pauses its videos. */
export const useInFront = () => useScreenActive();

const SIGNED_OUT_KEY = "instagram.signedOut";

/**
 * Forgets the pages Hacklet keeps for this applet when Instagram shows no account, so the next
 * start never shows an earlier account's feed. Only "signed out" or "signed in" is remembered, so
 * a start that is already signed out does not forget again.
 */
export function useForgetOnSignOut(signedIn: boolean | undefined) {
  const hacklet = useHacklet();
  useEffect(() => {
    if (signedIn === undefined) return;
    let last: string | null = null;
    try { last = localStorage.getItem(SIGNED_OUT_KEY); } catch { /* storage unavailable */ }
    const now = signedIn ? "no" : "yes";
    if (last === now) return;
    try { localStorage.setItem(SIGNED_OUT_KEY, now); } catch { /* storage unavailable */ }
    if (!signedIn) for (const id of ["primary", "explore", "direct"]) void hacklet.forgetCached(id).catch(() => {});
  }, [hacklet, signedIn]);
}
