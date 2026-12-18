import { metric } from "./data/metrics";
import { checkpoint } from "./data/checkpoint";
import { chooseTab, requestedTab, scrollFrontToTop } from "./tabs";
import { useEffect, useRef, type ComponentType } from "react";
import { ScreenStack, useLongPress, useHacklet, useHold, useRouter, useStore } from "hacklet/sdk/react";
import { ORIGIN } from "./model";
import { primaryTabOf, type TabId } from "./routes";
import { useForgetOnSignOut } from "./screen";
import { CONTEXTS } from "./data/index";
import { useData } from "./ui/data";
import { tap } from "./ui/press";
import { Avatar, Icon, Notice, type IconName } from "./components/ui";
import { watchInlinePlayback } from "./components/inline-video";
import { HomeScreen } from "./screens/home";
import { guardMusic } from "./music/guard";
import { clearLeaving } from "./reels/navigation";
import { SkeletonView, type SkeletonKind } from "./motion/skeletons";
import { viewers, extras, type chunk } from "./startup";

// Load the other screens only on demand or after Home paints.
function destinations<T>(source: ReturnType<typeof chunk<T>>) {
  type ScreenName = { [K in keyof T]: T[K] extends ComponentType ? K : never }[keyof T];
  return (name: ScreenName, kind: SkeletonKind = "rows"): ComponentType => function Destination() {
    const modules = useStore(source);
    useEffect(source.load, []);
    if (modules === false) return <div className="screen" role="alert">
      <p>Couldn't open this screen.</p>
      <button className="secondary" type="button" onClick={source.load}>Try again</button>
    </div>;
    if (!modules) return <SkeletonView label="Loading" kind={kind} />;
    const Screen = modules[name] as ComponentType;
    return <Screen />;
  };
}

const deferred = destinations(viewers);
const extra = destinations(extras);

const SCREENS = guardMusic({
  accounts: extra("AccountSwitcher"), create: extra("CreateScreen"), home: HomeScreen, activity: deferred("ActivityScreen", "activity"), explore: deferred("ExploreScreen", "grid"),
  search: deferred("SearchScreen", "search"), keyword: deferred("KeywordScreen", "grid"),
  "feed-post": deferred("FeedPostScreen", "posts"), post: deferred("PostScreen", "posts"),
  comments: deferred("CommentsScreen"), profile: deferred("ProfileScreen", "profile"),
  follows: deferred("FollowsScreen", "people"), inbox: deferred("InboxScreen", "inbox"),
  requests: deferred("RequestsScreen", "inbox"), thread: deferred("ThreadScreen", "thread"), media: deferred("MediaScreen", "viewer"),
  story: extra("StoryScreen", "viewer"), settings: deferred("SettingsScreen"),
  reels: deferred("ReelsScreen", "viewer"), audio: deferred("AudioScreen"),
  "reels-host": deferred("ReelsHost", "viewer"), "reel-host": deferred("ReelHost", "viewer"),
  "audio-host": deferred("AudioHost", "viewer"),
});

function MusicSheet() {
  const modules = useStore(viewers);
  return modules ? <><modules.AddToPlaylistSheet /><modules.WriteFeedback /><modules.PostMenus /></> : null;
}

/**
 * The media and story viewers grow from what the person tapped, over the screen it came from. A
 * post's comments are a sheet over the post (decision-0021).
 */
const PRESENTATIONS = { accounts: "sheet", create: "sheet", media: "viewer", story: "viewer", comments: "sheet" } as const;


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
  const blocked = useStore(checkpoint);
  return blocked ? <CheckAccount context={blocked} /> : <AccountShell key={epoch} />;
}

function CheckAccount({ context }: { context: string }) {
  const { viewWebsite } = useRouter();
  return <main className="screen"><Notice role="alert" title="Instagram needs to verify your account">
    <p>Activity is paused. Complete the check yourself on Instagram. You'll return here automatically when Instagram confirms you're signed in.</p>
    <button type="button" className="primary" onClick={() => viewWebsite(context)}>Open Instagram ↗</button>
  </Notice></main>;
}

function AccountShell() {
  useEffect(watchInlinePlayback, []);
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
    <main className="content"><ScreenStack motion={() => requestedTab.getSnapshot() ? "fade" : undefined} screens={SCREENS} presentations={PRESENTATIONS} screenClassName="stage" /></main>

    <Tabs />
    <MusicSheet />
  </div>;
}

/** The tab bar. Tabs use the same cancellable activation as rows. */
function Tabs() {
  const { active, state, select, navigate, status } = useRouter();
  const data = useData();
  // A session belongs only to the live account shell.
  const session = useStore(data.session).value;
  const signedOut = status("primary").signedIn === false || session === false;
  const account = signedOut || !session ? null : session;
  useForgetOnSignOut(status("primary").signedIn);

  const url = status("primary").url;
  const path = url ? new URL(url).pathname : "/";
  const hacklet = useHacklet();
  const loaded = useStore(viewers);
  const initial = hacklet.saved?.app as { primary?: string; top?: number; screen?: string } | undefined;
  const saved = initial?.primary;
  const position = useRef(data.epoch.getSnapshot() === 0 ? initial : undefined);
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
    const body = document.querySelector<HTMLElement>(".stage:not([inert]) .pull-body");
    const root = body?.parentElement;
    const screen = status(active).routeId;
    const restoring = position.current;
    if (!screen) return;
    if (!["home", "profile", "explore"].includes(screen) || reelsTab) {
      position.current = undefined;
      hacklet.save({ app: { primary: lastPrimary.current } });
      return;
    }
    if (!root || !body || top) return;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(pending);
      if (!root.isConnected || root.closest("[inert]") || position.current?.top) return;
      if (screen === "home" && !body.querySelector(".feed")) return;
      hacklet.save({ app: { primary: lastPrimary.current, screen, top: Math.round(root.scrollTop) } });
    };
    const background = () => { if (document.hidden) save(); };
    const schedule = () => {
      clearTimeout(pending);
      pending = setTimeout(save, 200);
    };
    const target = restoring?.screen === screen ? restoring.top ?? 0 : 0;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let settled: ReturnType<typeof setTimeout> | undefined;
    const disconnect = () => { clearTimeout(timeout); clearTimeout(settled); observer.disconnect(); };
    const stop = () => { position.current = undefined; disconnect(); };
    const restore = () => {
      if (!position.current || root.closest("[inert]") || !body.querySelector(".feed, .tiles")) return;
      if (root.scrollHeight <= root.clientHeight) return;
      if (settled !== undefined) return;
      root.scrollTop = target;
      if (Math.abs(root.scrollTop - target) < 2) {
        // Virtual rows start with estimates. Coalesce resizes into one correction.
        settled = setTimeout(() => {
          settled = undefined;
          if (root.closest("[inert]") || document.hidden) return;
          root.scrollTop = target;
          if (Math.abs(root.scrollTop - target) >= 2) return;
          stop();
          metric("scroll.restore", { screen, matched: true });
        }, 450);
      }
    };
    const observer = new ResizeObserver(restore);
    if (target > 0) {
      timeout = setTimeout(() => {
        stop();
        save();
        metric("scroll.restore", { screen, matched: false });
      }, screen === "home" ? 12000 : 3000);
      observer.observe(body);
      restore();
    } else { stop(); save(); }
    document.addEventListener("visibilitychange", background);
    window.addEventListener("pagehide", save);
    root.addEventListener("pointerdown", stop, { passive: true });
    if (!("onscrollend" in document)) root.addEventListener("scroll", schedule, { passive: true });
    root.addEventListener("scrollend", save);
    return () => {
      disconnect();
      document.removeEventListener("visibilitychange", background);
      window.removeEventListener("pagehide", save);
      root.removeEventListener("pointerdown", stop);
      clearTimeout(pending);
      root.removeEventListener("scroll", schedule);
      root.removeEventListener("scrollend", save);
    };
  }, [current, reelsTab, signedOut, hacklet, active, loaded, top, state.contexts[active].index,
    state.contexts[active].page.status, state.contexts[active].generation]);

  const choose = (tab: TabId) => {
    if (signedOut) {
      if (tab === "home") {
        if (active !== "primary") select("primary");
        else scrollFrontToTop();
      } else navigate({ url: `${ORIGIN}/accounts/login/`, context: "primary" });
      return;
    }
    if (tab === "reels") clearLeaving();
    chooseTab(tab);
  };
  const holdProfile = useLongPress(() => navigate({ screen: "accounts" }), !!account);
  const pending = useStore(requestedTab);
  const unread = useStore(data.feed<never, { dm: number | null }>("badges", undefined, "primary")).value?.dm;

  const viewer = top?.id === "story" || top?.id === "media";
  return <nav inert={viewer} aria-hidden={viewer || undefined} className={top?.id === "reels" ? "tabs dark" : "tabs"} aria-label="Sections">
      {TABS.map(tab => {
        const here = tab.id === (pending ?? current);
        return <button type="button" key={tab.id} className={tab.id === "messages" ? "tab center" : "tab"} aria-label={tab.id === "messages" && account && unread ? `Messages, ${unread} unread` : tab.label}
          aria-current={here ? "page" : undefined} {...(tab.id === "profile" ? { ...holdProfile, onClick: () => choose(tab.id) } : tap(() => choose(tab.id)))}>
          {tab.id === "profile" && account ? <span className={here ? "tab-avatar on" : "tab-avatar"}><Avatar src={account.avatar} size={24} name={account.user} /></span>
            : <Icon name={tab.icon} filled={here} />}
          {account && tab.id === "messages" && !!unread && <span className="dm-count" aria-label={unread + " unread"}>{unread > 99 ? "99+" : unread}</span>}
        </button>;
      })}
  </nav>;
}
