import { useCallback, useEffect, useRef, useState } from "react";
import { useHacklet, useRouter, useRouterActions, useScreen, useScreenActive, type DataStatus, type RouteStatus } from "@nirvanacp/sdk/react";
import type { FeedSnapshot } from "./data/index.ts";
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

/**
 * The data state of a feed, in the terms of `viewOf`: `loading` while the page belongs to another
 * screen or nothing came yet, `empty` once the page published nothing, `stale` for a kept copy.
 */
export function dataOf(here: boolean, feed: FeedSnapshot<unknown, unknown>): DataStatus {
  if (!here) return "loading";
  const has = feed.items.length > 0 || feed.value !== null;
  switch (feed.status) {
    case "ready": return has ? "fresh" : "empty";
    case "stale": return has ? "stale" : "loading";
    case "error": return has ? "stale" : "failed";
    default: return has ? "stale" : "loading";
  }
}

/** What a routed screen draws, in the native-feel order of precedence. */
export type View = "error" | "empty" | "loading" | "content";

/**
 * Picks the state to draw. Content, fresh or kept (`stale`), always wins, so a refresh or a cold
 * start with kept data never shows a skeleton. Empty only once every feed read this page and the
 * page is ready. Signed out, the router shows Instagram's sign-in page instead.
 */
export function viewOf(page: RouteStatus, data: readonly DataStatus[]): View {
  if (data.some(status => status === "fresh" || status === "stale")) return "content";
  if (page.status === "error" || data.includes("failed")) return "error";
  if (page.status === "ready" && !page.stale && data.every(status => status === "empty")) return "empty";
  return "loading";
}

/** How long a reload may turn before the screen calls it failed and offers Retry. */
export const REFRESH_LIMIT_MS = 10_000;

/**
 * The refresh state of a routed screen: `busy` while the page loads, at most `REFRESH_LIMIT_MS`
 * per reload; `failed` shows "Couldn't refresh" over the kept copy, and `retry` reloads.
 */
export function useRefresh(page: RouteStatus, context: string): { busy: boolean; failed: boolean; retry: () => void } {
  const { reload } = useRouterActions();
  const loading = page.status === "loading";
  const [late, setLate] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    setLate(false);
    if (!loading) return;
    const timer = window.setTimeout(() => setLate(true), REFRESH_LIMIT_MS);
    return () => window.clearTimeout(timer);
  }, [loading, round, page.url]);
  const retry = useCallback(() => { setRound(value => value + 1); reload(context); }, [reload, context]);
  return { busy: loading && !late, failed: page.status === "error" || (loading && late), retry };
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
    if (!signedIn) hacklet.forgetCached().catch(console.error);
  }, [hacklet, signedIn]);
}
