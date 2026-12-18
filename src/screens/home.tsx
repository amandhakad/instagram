import { afterHome } from "../startup";
import { storyHome, watched } from "../data/watched.ts";
import { REPLACE_MS } from "../data/refresh.ts";
import { measuring, metric, visible } from "../data/metrics.ts";
import { ScreenState } from "../components/state";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouterActions, useScreenActive, useStore, VirtualList } from "hacklet/sdk/react";
import { ORIGIN, reelKey, type PostView, type StoryRing } from "../model";
import { FEEDS, POSTS_MAX } from "../shared/feeds";
import { POST_HEIGHT, usePostHeights, useRow, useRows, WindowStart, type Rows } from "../components/window";
import { PostCard } from "../components/post";
import { LoadMore } from "../components/more";
import { Avatar, Icon, ModeTabs, Notice, PageScroller, Skeleton } from "../components/ui";
import { useData, useFeed, useList } from "../ui/data";
import { tap } from "../ui/press";
import { useOpenStory } from "../stories/open.ts";
import { TraySkeleton } from "../motion/skeletons";
import { useStableKeys } from "../motion/stable";
import { useReveal } from "../motion/loader";
import { signedIn, useRefresh, useScreenPage } from "../screen";

/** A tray ring's picture: 85 dp with its ring, as on Instagram. */
const TRAY_AVATAR = 81;

const VARIANTS = [
  { id: "", label: "For you" },
  { id: "following", label: "Following" },
  { id: "favorites", label: "Favorites" },
];

/** Home: the stories tray and the feed, with Instagram's Following and Favorites feeds as modes. */
export function HomeScreen() {
  const { navigate } = useRouterActions();
  const { page, context, here, key } = useScreenPage("home");
  const epoch = useData().epoch.getSnapshot();
  const feed = useFeed<PostView>(FEEDS.home, key(FEEDS.home), context);
  const active = useScreenActive();
  useEffect(() => {
    if (active && (feed.items.length || feed.status === "error" || feed.complete || page.status === "error")) afterHome();
  }, [active, feed.items.length, feed.status, feed.complete, page.status]);
  const [, redraw] = useState(0);
  const grace = active && watched.remaining() > 0;
  useEffect(() => {
    if (!grace) return;
    const timer = setTimeout(() => redraw(n => n + 1), watched.remaining() + 1);
    return () => clearTimeout(timer);
  }, [grace]);
  const stories = useList<StoryRing>(FEEDS.stories, context, here);
  useEffect(() => {
    if (measuring() && here && stories.items.length) visible("stories", stories, false, true);
  }, [here, stories]);
  const variant = page.url ? new URL(page.url).searchParams.get("variant") ?? "" : "";
  const refresh = useRefresh(page, context);
  const actionable = signedIn(page);

  // A reload merges in place (decision-0019): the shown order holds while the person reads, and a
  // post Instagram dropped keeps drawing from the copy shown, so nothing jumps or blinks.
  const bar = useRef<HTMLElement>(null);
  const scroller = useCallback(() => bar.current?.closest<HTMLElement>(".screen") ?? null, []);
  const modes = useRef<HTMLDivElement>(null);
  const place = useRef({ variant, top: 0, covered: false });
  useLayoutEffect(() => {
    if (place.current.variant !== variant) place.current = { variant, top: 0, covered: false };
    const saved = place.current;
    if (!active) { saved.covered = true; return; }
    const screen = scroller();
    const row = modes.current;
    if (!screen || !row) return;
    // The stack can skip layout while covered. Ignore those scroll events.
    // A tab return does not run ScrollMemory's mount callback again.
    if (saved.covered) {
      saved.covered = false;
      const before = screen.scrollTop;
      if (saved.top && before !== saved.top) screen.scrollTop = saved.top;
      metric("home.return", { before, target: saved.top, top: screen.scrollTop });
      row.classList.remove("away");
    }
    let last = screen.scrollTop;
    if (last <= 120) row.classList.remove("away");
    const scroll = () => {
      if (document.hidden || screen.closest("[inert]")) return;
      const top = screen.scrollTop;
      saved.top = top;
      if (top > 0 && Math.abs(top - last) < 8) return;
      row.classList.toggle("away", top > 120 && top > last);
      last = top;
    };
    saved.top = last;
    screen.addEventListener("scroll", scroll, { passive: true });
    return () => screen.removeEventListener("scroll", scroll);
  }, [active, scroller, page.signedIn, page.status, variant]);
  const scope = variant || "foryou";
  const previous = useRef({ scope, at: feed.updatedAt, covered: false });
  if (!active) previous.current.covered = true;
  const returning = previous.current.covered && active && previous.current.scope === scope;
  const expired = returning && previous.current.at !== null && Date.now() - previous.current.at > REPLACE_MS;
  const fresh = feed.status === "ready" && !page.stale && page.status === "ready";
  if (active && fresh) previous.current = { scope, at: feed.updatedAt, covered: false };
  const retained = storyHome.window?.scope === scope ? storyHome.window : null;
  const stable = useStableKeys(feed.keys, scope, scroller, POSTS_MAX,
    fresh && ((!retained && expired) || (feed.complete && !feed.truncated && !feed.keys.length)),
    (feed.items[0] as { continues?: string } | undefined)?.continues, retained?.keys);
  const memory = useRef<{ scope: string; posts: Map<string, PostView> }>({ scope, posts: new Map() });
  if (memory.current.scope !== scope) memory.current = { scope, posts: new Map() };
  const slides = useMemo(() => new Map<string, number>(), [scope, epoch]);
  const byKey = useMemo(() => {
    const posts = memory.current.posts;
    if (retained && !posts.size) for (const [key, post] of retained.posts) posts.set(key, post);
    feed.items.forEach((post, index) => {
      const key = feed.keys[index]!;
      const prior = retained?.posts.get(key);
      // A transient DOM card can lack the counts and media of the response.
      posts.set(key, prior?.id && !post.id ? prior : post);
    });
    const visible = new Set(stable.keys);
    for (const key of posts.keys()) if (!visible.has(key)) posts.delete(key);
    const retainedCodes = new Set([...posts.values()].map(post => post.code));
    for (const code of slides.keys()) if (!retainedCodes.has(code)) slides.delete(code);
    return new Map(posts);
  }, [feed.items, feed.keys, scope, stable.keys, slides, retained]);
  const reveal = useReveal(feed.keys.length > 0);
  const rows = useRows(byKey);
  const { sizes, measure } = usePostHeights();
  const first = stable.keys[0];
  const render = useCallback((postKey: string) =>
    <FeedRow id={postKey} rows={rows} slides={slides} actionable={actionable} context={context}
      eager={first === postKey} measure={measure} />, [rows, slides, actionable, context, first, measure]);

  const signedOut = page.status === "auth" || page.signedIn === false;
  const empty = variant === "favorites"
    ? <Notice title="No favorites yet"><p>Add accounts to your favorites on Instagram to see their posts here.</p></Notice>
    : <Notice title="No posts yet"><p>Posts from accounts you follow show up here.</p></Notice>;
  // A full display window can include the final post, or still be holding an older tail.
  const atEnd = feed.complete && !feed.truncated && feed.keys.length > 0 &&
    (stable.keys.length < POSTS_MAX || stable.keys.at(-1) === feed.keys.at(-1));
  const body = <ScreenState name="home" seeded={!!retained?.keys.length} returning={grace} feed={feed} loading={<Skeleton label="Loading feed" kind="posts" />} empty={empty}>
    <div className={reveal}>
      <WindowStart key={scope} keys={stable.keys} sizes={sizes} context={context} />
      <VirtualList id={`home:${scope}`} className="feed" keys={stable.keys} estimateHeight={POST_HEIGHT} renderItem={render} />
    </div>
    <LoadMore key={scope} context={context} keys={stable.keys} after={here && fresh ? stable.keys.at(-1) ?? null : null} complete={atEnd} />
  </ScreenState>;

  const create = () => {
    if (signedOut) return navigate({ url: ORIGIN + "/accounts/login/", context: "primary" });
    navigate({ screen: "create" });
  };

  return <PageScroller busy={refresh.busy} context={context} pull={!signedOut}>
    <header className="home-bar" ref={bar}>
      <button type="button" className="icon-button" aria-label="Create" onClick={create}>
        <Icon name="plus" />
      </button>
      <h1 className="wordmark">Instagram</h1>
      <button type="button" className="icon-button" aria-label="Notifications" {...tap(() => navigate({ url: `${ORIGIN}/notifications/`, context: "primary" }))}>
        <Icon name="heart" />
      </button>
      {!signedOut && stable.fresh > 0 && <div className="new-posts"><button type="button" onClick={() => { storyHome.clear(); stable.show(); }}>New posts</button></div>}
    </header>
    {here && !signedOut && (stories.items.length > 0 ? <StoryTray stories={stories.items} beforeOpen={() => { storyHome.window = { scope, keys: stable.keys, posts: byKey }; }} /> : !variant && stories.status === "loading" && feed.status === "loading" ? <TraySkeleton /> : null)}
    {!signedOut && <div ref={modes} className="feed-modes"><ModeTabs label="Feed" active={variant} options={VARIANTS.map(option => ({
      ...option, go: () => { storyHome.clear(); navigate({ url: option.id ? `${ORIGIN}/?variant=${option.id}` : `${ORIGIN}/`, context: "primary", mode: "replace" }); },
    }))} /></div>}
    {body}
  </PageScroller>;
}

const FeedRow = memo(function FeedRow({ id, rows, slides, actionable, context, eager, measure }: {
  id: string; rows: Rows<PostView>; slides: Map<string, number>; actionable: boolean;
  context: string; eager: boolean; measure: ReturnType<typeof usePostHeights>["measure"];
}) {
  const post = useRow(rows, id);
  return <div data-post={id} ref={measure}>
    {post && <PostCard positions={slides} post={post} actionable={actionable} context={context} eager={eager} />}
  </div>;
});

/**
 * The stories tray. A story plays in the native viewer (decision-0020), grown from its ring; the
 * page behind shows the same story in Instagram's own viewer, which counts the view.
 */
function StoryTray({ stories, beforeOpen }: { stories: readonly StoryRing[]; beforeOpen(): void }) {
  const openStory = useOpenStory();
  useStore(watched);
  const { known, session } = useData();
  const me = useStore(session).value;
  const { navigate } = useRouterActions();
  const arranged = useMemo(() => {
    const own = stories.find(story => story.own || me && reelKey(story.user) === reelKey(me.user));
    return own ? [{ ...own, own: true }, ...stories.filter(story => story !== own)] : stories;
  }, [stories, me]);
  const order = useMemo(() => arranged.map(story => reelKey(story.user)), [arranged]);
  return <nav className="stories" aria-label="Stories">
    {me && !arranged[0]?.own && <button type="button" className="story your-story" aria-label="Create your story" onClick={() => navigate({ screen: "create" })}>
      <Avatar src={me.avatar} name={me.user} size={TRAY_AVATAR} />
      <span className="story-name">Your story</span><span aria-hidden="true" className="story-add">+</span>
    </button>}
    {arranged.map(story => <button type="button" key={story.user} className="story" aria-label={story.label}
      data-viewer-source={`story:${reelKey(story.user)}`} {...tap(() => { beforeOpen(); openStory({ user: story.user }, order); })}>
      <Avatar src={story.avatar ?? known.profile(story.user)?.avatar ?? null} size={TRAY_AVATAR} ring seen={story.seen || watched.has(reelKey(story.user))} name={story.user} />
      <span className="story-name">{story.own ? "Your story" : story.user}</span>
    </button>)}
  </nav>;
}
