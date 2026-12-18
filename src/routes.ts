import type { RouterRoute } from "hacklet/sdk/react";
import { ORIGIN, RESERVED } from "./model.ts";

const ACCOUNT = { requiresAccount: true };
const POST = { screen: "post", ready: { reader: "ready.post" }, ...ACCOUNT };
/** A reel's link opens the native Reels at it (decision-0021); its page proves it for a write. */
const REEL = { screen: "reel-host", ready: { reader: "ready.post" }, ...ACCOUNT };
const PROFILE = { screen: "profile", ready: { reader: "ready.profile" }, ...ACCOUNT };
const FOLLOWS = { screen: "follows", ready: { reader: "ready.follows" }, ...ACCOUNT };
const KEYWORD = { screen: "keyword", context: "explore", ready: { reader: "ready.keyword" }, ...ACCOUNT };

/**
 * Pages that stay the website (decision-0006 for video): stories, settings, creating a post,
 * Instagram's checks and starting a new chat. Reels pages the native Reels does not know stay the
 * website too. Paths that `/:user` would match but that are Instagram pages also stay the website.
 */
const WEBSITE = ["/reels/*", "/stories/*", "/accounts/*", "/create/*", "/challenge/*", "/direct/new"];
const NOT_PROFILES = RESERVED.filter(path => !["explore", "p", "reel", "direct", "notifications"].includes(path) && !WEBSITE.includes("/" + path + "/*"));

/**
 * The router's route table, in match order: the first route whose pattern and query keys match a
 * URL renders its screen. `/:user` matches any one-segment path, so it stays last. A URL without a
 * route shows the website in the same session.
 */
export const ROUTES: RouterRoute[] = [
  // The native Reels (decision-0021): Reels' pages are hosts that open the pager (an overlay
  // screen, so Instagram's history entry per reel never remounts it) or the audio page.
  { id: "reels-audio", pattern: "/reels/audio/:id", screen: "audio-host", context: "primary", ...ACCOUNT },
  { id: "reels-tab", pattern: "/reels", screen: "reels-host", context: "primary", ...ACCOUNT },
  { id: "reels-code", pattern: "/reels/:code", screen: "reels-host", context: "primary", ...ACCOUNT },
  { id: "account-activity", pattern: "/accounts/activity", screen: "activity", context: "primary", ready: { reader: "ready.activity" }, ...ACCOUNT },
  ...WEBSITE.map((pattern, index) => ({ id: `website-${index}`, pattern, website: true })),
  // Home asks for no account: signed out, it shows its own Sign in prompt, so Done on the sign-in
  // page returns to it instead of leaving the applet (the router leaves an auth-pinned start page).
  { id: "home", pattern: "/", screen: "home", context: "primary", ready: { reader: "ready.feed" } },
  { id: "activity", pattern: "/notifications", screen: "activity", context: "primary", ready: { reader: "ready.activity" }, ...ACCOUNT },
  { id: "keyword", pattern: "/explore/search/keyword", query: ["q"], ...KEYWORD },
  { id: "search", pattern: "/explore/search", screen: "search", context: "explore", ready: { reader: "ready.search" }, ...ACCOUNT },
  { id: "tag", pattern: "/explore/tags/:tag", ...KEYWORD },
  { id: "explore", pattern: "/explore", screen: "explore", context: "explore", ready: { reader: "ready.explore" }, ...ACCOUNT },
  { id: "requests", pattern: "/direct/requests", screen: "requests", context: "direct", ready: { reader: "ready.requests" }, ...ACCOUNT },
  { id: "inbox", pattern: "/direct/inbox", screen: "inbox", context: "direct", ready: { reader: "ready.inbox" }, ...ACCOUNT },
  { id: "thread", pattern: "/direct/t/:thread", screen: "thread", ready: { reader: "ready.thread" }, ...ACCOUNT },
  { id: "comments", pattern: "/p/:code/comments", screen: "comments", ready: { reader: "ready.comments" }, ...ACCOUNT },
  { id: "post", pattern: "/p/:code", ...POST },
  { id: "reel", pattern: "/reel/:code", ...REEL },
  { id: "user-post", pattern: "/:user/p/:code", ...POST },
  { id: "user-reel", pattern: "/:user/reel/:code", ...REEL },
  { id: "followers", pattern: "/:user/followers", ...FOLLOWS },
  { id: "following", pattern: "/:user/following", ...FOLLOWS },
  { id: "profile-reels", pattern: "/:user/reels", ...PROFILE },
  { id: "profile-tagged", pattern: "/:user/tagged", ...PROFILE },
  { id: "profile-saved", pattern: "/:user/saved", ...PROFILE },
  ...NOT_PROFILES.map(path => ({ id: `website-${path}`, pattern: `/${path}/*`, website: true })),
  { id: "profile", pattern: "/:user", ...PROFILE },
];

/**
 * Instagram's sign-in page. Instagram returns to the page that asked for it afterwards. A music
 * service's page (decision-0017) is never sent there: its route matched by path only.
 */
export const signInUrl = (url: string) => (url.startsWith(`${ORIGIN}/`) ? "/accounts/login/" : null);

/**
 * Screens of the applet's own, opened over the context's page: the full-screen media viewer, which
 * grows from the tapped picture and plays a video from Instagram's answer, the story viewer
 * (decision-0020), which plays over Instagram's own while that one counts the view, the applet's
 * Settings, and the native Reels' pager and audio page (decision-0021), which the hidden page's
 * moves from reel to reel never remount.
 */
export const OVERLAY_SCREENS = ["accounts", "create", "feed-post", "media", "story", "settings", "reels", "audio"];

/** The tab bar's tabs. */
export type TabId = "home" | "reels" | "messages" | "search" | "profile";

/**
 * The tab a page of the primary context belongs to, or null for one of no tab (a post, another
 * account). The website view can take the primary context anywhere, such as the inbox from Reels'
 * own tab bar, and the tab bar then marks the screen it shows, not the last tab chosen.
 */
export function primaryTabOf(path: string, user: string | null): TabId | null {
  if (path === "/") return "home";
  if (user && path.toLowerCase().startsWith(`/${user.toLowerCase()}/`)) return "profile";
  if (path.startsWith("/direct/")) return "messages";
  if (path.startsWith("/explore/")) return "search";
  if (path.startsWith("/reels/")) return "reels";
  return null;
}
