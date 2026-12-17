import { refresh, tab as measureTab } from "./data/metrics.ts";
import { useEffect, useRef, type ComponentType } from "react";
import { ScreenStack, useHacklet, useHold, useRouter, useRouterActions, useStore } from "hacklet/sdk/react";
import { ORIGIN } from "./model";
import { primaryTabOf, type TabId } from "./routes";
import { useForgetOnSignOut } from "./screen";
import { CONTEXTS } from "./data/index";
import { useData } from "./ui/data";
import { tap } from "./ui/press";
import { Avatar, Icon, type IconName } from "./components/ui";
import { ActivityScreen } from "./screens/activity";
import { CommentsScreen } from "./screens/comments";
import { ExploreScreen, KeywordScreen, SearchScreen } from "./screens/explore";
import { FollowsScreen } from "./screens/follows";
import { HomeScreen } from "./screens/home";
import { MediaScreen } from "./screens/media";
import { InboxScreen, ThreadScreen } from "./screens/messages";
import { FeedPostScreen, PostScreen } from "./screens/post";
import { ProfileScreen } from "./screens/profile";
import { SettingsScreen } from "./screens/settings";
import { StoryScreen } from "./stories/viewer";
import { AddToPlaylistSheet, guardMusic } from "./music/index";
import { AudioHost, AudioScreen, clearLeaving, ReelHost, ReelsHost, ReelsScreen } from "./reels/index";

// Music contexts show only as websites (sign-in), never as screens.
const SCREENS: Record<string, ComponentType> = guardMusic({
  home: HomeScreen, activity: ActivityScreen, explore: ExploreScreen, search: SearchScreen, keyword: KeywordScreen,
  "feed-post": FeedPostScreen, post: PostScreen, comments: CommentsScreen, profile: ProfileScreen, follows: FollowsScreen, inbox: InboxScreen, thread: ThreadScreen, media: MediaScreen,
  story: StoryScreen, settings: SettingsScreen,
  reels: ReelsScreen, audio: AudioScreen, "reels-host": ReelsHost, "reel-host": ReelHost, "audio-host": AudioHost,
});

/**
 * The media and story viewers grow from what the person tapped, over the screen it came from. A
 * post's comments are a sheet over the post (decision-0021).
 */
const PRESENTATIONS = { media: "viewer", story: "viewer", comments: "sheet" } as const;


/**
 * The tabs, as in the wireframes: Home, Reels, Messages in the middle, Search and Profile. Search
 * and Messages are contexts of their own. Home, Reels and Profile share the primary context; Reels
 * is the applet's own pager over Instagram's hidden reels page (decision-0021).
 */
const TABS: { id: TabId; label: string; icon: IconName }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "reels", label: "Reels", icon: "reels" },
  { id: "messages", label: "Messages", icon: "messages" },
  { id: "search", label: "Search", icon: "search" },
  { id: "profile", label: "Profile", icon: "person" },
];


/**
 * The shell. It reads no router state: the screens follow the router on their own, and only the
 * tab bar re-renders as the router changes.
 */
export function App() {
  const epoch = useStore(useData().epoch);
  return <AccountShell key={epoch} />;
}

function AccountShell() {
  const { reload } = useRouterActions();
  const data = useData();
  // Back from the background, the feed may be old. `useAppResume` would also reload on Done, which
  // cancels Done's own step back, so only the app's resume reloads.
  const hacklet = useHacklet();
  useEffect(() => hacklet.onResume(() => { refresh("primary", "resume"); reload("primary"); }), [hacklet, reload]);
  // A write runs on Instagram's page behind the applet: its context keeps running until it is done.
  const running = useStore(data.actions.running);
  const review = useStore(data.actions.review);
  useHold(running === CONTEXTS[0], { context: CONTEXTS[0], level: "running" });
  useHold(running === CONTEXTS[1], { context: CONTEXTS[1], level: "running" });
  useHold(running === CONTEXTS[2], { context: CONTEXTS[2], level: "running" });

  // The stack keeps the screens under the front one mounted and asleep, so a tap draws its
  // destination at once and Back shows the screen as it was.
  return <div className="app">
    <main className="content"><ScreenStack screens={SCREENS} presentations={PRESENTATIONS} screenClassName="stage" /></main>
    {review && <aside role="status" className="action-review">Check the {review.label} on Instagram.
      <button type="button" className="link" onClick={() => void review.checked()}>I checked</button>
    </aside>}
    <Tabs />
    <AddToPlaylistSheet />
  </div>;
}

/** Scrolls the front screen to its top, as a tab tapped again does. */
const scrollFrontToTop = () => document.querySelector(".nv-stack > .stage:not([inert]) .screen")?.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

/** The tab bar. Tabs use the same cancellable activation as rows. */
function Tabs() {
  const { active, state, select, navigate, status, reload } = useRouter();
  const data = useData();
  // A session belongs only to the live account shell.
  const session = useStore(data.session).value;
  const signedOut = status("primary").signedIn === false || session === false;
  const account = signedOut || !session ? null : session;
  useForgetOnSignOut(status("primary").signedIn);

  const path = state.contexts.primary?.url ? new URL(state.contexts.primary.url).pathname : "/";
  const lastPrimary = useRef<TabId>("home");
  const primary = primaryTabOf(path, account?.user ?? null);
  // Remember the highlight for details without a tab of their own.
  if (primary === "home" || primary === "profile") lastPrimary.current = primary;
  const top = state.overlay[state.overlay.length - 1];
  const reelsTab = top?.id === "reels" && (top.params.source ?? "tab") === "tab";
  const current: TabId = reelsTab ? "reels" : active === "explore" ? "search" : active === "direct" ? "messages" : primary ?? lastPrimary.current;

  // Search and Messages are contexts: selecting one returns to it, and reselecting it returns it to
  // its start page. Home and Profile load their page in the primary context unless it shows it.
  const choose = (tab: TabId) => {
    if (signedOut) {
      if (tab === "home") {
        if (active !== "primary") select("primary");
        else scrollFrontToTop();
      } else navigate({ url: `${ORIGIN}/accounts/login/`, context: "primary" });
      return;
    }
    const own = account ? `/${account.user}/` : null;
    const selectHome = status("primary").routeId === "home";
    const selects = tab === "search" || tab === "messages" || (tab === "home" && selectHome) || (tab === "profile" && !own);
    measureTab(tab, tab === "home" && !selectHome ? "replace" : selects || tab === current ? "select" : "push");
    if (tab === "search") select("explore");
    else if (tab === "messages") select("direct");
    else if (tab === "reels") {
      // The Reels page's host opens the pager; the tab's pager in front stays as it is.
      clearLeaving();
      if (!reelsTab) navigate({ url: `${ORIGIN}/reels/`, context: "primary" });
    } else if (tab === "home") {
      // Home again on Home: back to the top and a fresh feed, merged in place (decision-0018).
      if (active === "primary" && selectHome && !top) {
        scrollFrontToTop();
        refresh("primary", "tab");
        reload("primary");
      } else if (selectHome) select("primary");
      else navigate({ url: `${ORIGIN}/`, context: "primary", mode: "replace" });
    } else if (!own) select("primary");
    else if (active === "primary" && path === own) scrollFrontToTop();
    else navigate({ url: `${ORIGIN}${own}`, context: "primary" });
  };

  return <nav className={top?.id === "reels" ? "tabs dark" : "tabs"} aria-label="Sections">
      {TABS.map(tab => {
        const here = tab.id === current;
        return <button type="button" key={tab.id} className={tab.id === "messages" ? "tab center" : "tab"} aria-label={tab.label}
          aria-current={here ? "page" : undefined} {...tap(() => choose(tab.id))}>
          {tab.id === "profile" && account ? <span className={here ? "tab-avatar on" : "tab-avatar"}><Avatar src={account.avatar} size={26} name={account.user} /></span>
            : <Icon name={tab.icon} filled={here} />}
        </button>;
      })}
  </nav>;
}
