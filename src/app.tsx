import { WriteFeedback } from "./components/write-feedback";
import { tab as measureTab } from "./data/metrics.ts";
import { useEffect, useRef, type ComponentType } from "react";
import { ScreenStack, useHacklet, useHold, useRouter, useStore } from "hacklet/sdk/react";
import { ORIGIN } from "./model";
import { primaryTabOf, type TabId } from "./routes";
import { useForgetOnSignOut } from "./screen";
import { CONTEXTS } from "./data/index";
import { useData } from "./ui/data";
import { tap } from "./ui/press";
import { Avatar, Icon, type IconName } from "./components/ui";
import { HomeScreen } from "./screens/home";
import { guardMusic } from "./music/guard";
import { clearLeaving } from "./reels/session";
import { SkeletonView, type SkeletonKind } from "./motion/skeletons";
import { viewers, loadViewers } from "./startup";

// The SDK emits a single script. Initialize the other screens only on demand or after Home paints.
function deferred(name: keyof typeof import("./viewers"), kind: SkeletonKind = "rows"): ComponentType {
  return function Destination() {
    const modules = useStore(viewers);
    useEffect(loadViewers, []);
    if (!modules) return <SkeletonView label="Loading" kind={kind} />;
    const Screen = modules[name];
    return <Screen />;
  };
}

const SCREENS = guardMusic({
  home: HomeScreen, activity: deferred("ActivityScreen", "activity"), explore: deferred("ExploreScreen", "grid"),
  search: deferred("SearchScreen", "search"), keyword: deferred("KeywordScreen", "grid"),
  "feed-post": deferred("FeedPostScreen", "posts"), post: deferred("PostScreen", "posts"),
  comments: deferred("CommentsScreen"), profile: deferred("ProfileScreen", "profile"),
  follows: deferred("FollowsScreen", "people"), inbox: deferred("InboxScreen", "inbox"),
  thread: deferred("ThreadScreen", "thread"), media: deferred("MediaScreen", "viewer"),
  story: deferred("StoryScreen", "viewer"), settings: deferred("SettingsScreen"),
  reels: deferred("ReelsScreen", "viewer"), audio: deferred("AudioScreen"),
  "reels-host": deferred("ReelsHost", "viewer"), "reel-host": deferred("ReelHost", "viewer"),
  "audio-host": deferred("AudioHost", "viewer"),
});

function MusicSheet() {
  const modules = useStore(viewers);
  return modules ? <modules.AddToPlaylistSheet /> : null;
}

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
  const data = useData();
  const hacklet = useHacklet();
  useEffect(() => hacklet.onResume(() => { void data.refresh.run("primary", "resume"); }), [hacklet, data]);
  // A write runs on Instagram's page behind the applet: its context keeps running until it is done.
  const running = useStore(data.actions.running);
  useHold(running.has(CONTEXTS[0]), { context: CONTEXTS[0], level: "running" });
  useHold(running.has(CONTEXTS[1]), { context: CONTEXTS[1], level: "running" });
  useHold(running.has(CONTEXTS[2]), { context: CONTEXTS[2], level: "running" });

  // The stack keeps the screens under the front one mounted and asleep, so a tap draws its
  // destination at once and Back shows the screen as it was.
  return <div className="app">
    <main className="content"><ScreenStack screens={SCREENS} presentations={PRESENTATIONS} screenClassName="stage" /></main>

    <Tabs />
    <MusicSheet />
    <WriteFeedback />
  </div>;
}

/** Scrolls the front screen to its top, as a tab tapped again does. */
const scrollFrontToTop = () => {
  const list = document.querySelector(".nv-stack > .stage:not([inert]) .screen");
  if (!list || list.scrollTop <= 8) return false;
  list.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return true;
};

/** The tab bar. Tabs use the same cancellable activation as rows. */
function Tabs() {
  const { active, state, select, navigate, status } = useRouter();
  const data = useData();
  // A session belongs only to the live account shell.
  const session = useStore(data.session).value;
  const signedOut = status("primary").signedIn === false || session === false;
  const account = signedOut || !session ? null : session;
  useForgetOnSignOut(status("primary").signedIn);

  const path = state.contexts.primary?.url ? new URL(state.contexts.primary.url).pathname : "/";
  const hacklet = useHacklet();
  const saved = (hacklet.saved?.app as { primary?: string } | undefined)?.primary;
  const lastPrimary = useRef<TabId>(saved === "profile" || saved === "reels" ? saved : "home");
  const primary = primaryTabOf(path, account?.user ?? null);
  // Remember the highlight for details without a tab of their own.
  if (primary === "home" || primary === "profile") lastPrimary.current = primary;
  const top = state.overlay[state.overlay.length - 1];
  const reelsTab = top?.id === "reels" && (top.params.source ?? "tab") === "tab";
  const current: TabId = reelsTab ? "reels" : active === "explore" ? "search" : active === "direct" ? "messages" : primary ?? lastPrimary.current;

  useEffect(() => {
    if (signedOut) return;
    if (reelsTab) lastPrimary.current = "reels";
    hacklet.save({ app: { primary: lastPrimary.current } });
  }, [current, reelsTab, signedOut, hacklet]);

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
        if (!scrollFrontToTop()) void data.refresh.run("primary", "tab");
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
