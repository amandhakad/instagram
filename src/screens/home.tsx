import { useCallback, useEffect, useMemo, useRef } from "react";
import { useCommand, useRouterActions, VirtualList } from "hacklet/sdk/react";
import { ORIGIN, reelKey, type PostView, type StoryRing } from "../model";
import { FEEDS, POSTS_MAX } from "../shared/feeds";
import { PostCard } from "../components/post";
import { LoadMore } from "../components/more";
import { Avatar, Icon, InlineError, LoadError, ModeTabs, Notice, PageScroller, SignInPrompt, Skeleton } from "../components/ui";
import { useData, useFeed, useList } from "../ui/data";
import { tap } from "../ui/press";
import { useOpenStory } from "../stories/open.ts";
import { TraySkeleton } from "../motion/skeletons";
import { useStableKeys } from "../motion/stable";
import { useReveal } from "../motion/loader";
import { dataOf, signedIn, useRefresh, useScreenPage, viewOf } from "../screen";

/** A tray ring's picture: 85 dp with its ring, as on Instagram. */
const TRAY_AVATAR = 81;

const VARIANTS = [
  { id: "", label: "For you" },
  { id: "following", label: "Following" },
  { id: "favorites", label: "Favorites" },
];

/**
 * Set by "+" on Following or Favorites: open the create menu once Home has loaded. The screen
 * mounts again for the new page, so the request lives here, and only until Home is ready or for
 * `CREATE_WAIT_MS` after the tap, so a later visit to Home never opens the menu without a tap.
 */
let createAfterHome: { expires: number; epoch: number } | null = null;
const CREATE_WAIT_MS = 15_000;

/** Home: the stories tray and the feed, with Instagram's Following and Favorites feeds as modes. */
export function HomeScreen() {
  const { navigate, viewWebsite } = useRouterActions();
  const { page, context, here, key } = useScreenPage("home");
  const epoch = useData().epoch.getSnapshot();
  const feed = useFeed<PostView>(FEEDS.home, key(FEEDS.home), context);
  const stories = useList<StoryRing>(FEEDS.stories, context, here);
  const variant = page.url ? new URL(page.url).searchParams.get("variant") ?? "" : "";
  const view = viewOf(page, [dataOf(here, feed)]);
  const refresh = useRefresh(page, context);
  const actionable = signedIn(page);

  // A reload merges in place (decision-0019): the shown order holds while the person reads, and a
  // post Instagram dropped keeps drawing from the copy shown, so nothing jumps or blinks.
  const bar = useRef<HTMLElement>(null);
  const scroller = useCallback(() => bar.current?.closest<HTMLElement>(".screen") ?? null, []);
  const scope = variant || "foryou";
  const stable = useStableKeys(feed.keys, scope, scroller, POSTS_MAX * 2, feed.complete && !feed.truncated && feed.status === "ready");
  const memory = useRef<{ scope: string; posts: Map<string, PostView> }>({ scope, posts: new Map() });
  if (memory.current.scope !== scope) memory.current = { scope, posts: new Map() };
  const slides = useMemo(() => new Map<string, number>(), [scope, epoch]);
  const byKey = useMemo(() => {
    const posts = memory.current.posts;
    feed.items.forEach((post, index) => posts.set(feed.keys[index]!, post));
    const visible = new Set(stable.keys);
    for (const key of posts.keys()) if (!visible.has(key)) posts.delete(key);
    const retained = new Set([...posts.values()].map(post => post.code));
    for (const code of slides.keys()) if (!retained.has(code)) slides.delete(code);
    return new Map(posts);
  }, [feed.items, feed.keys, scope, stable.keys, slides]);
  const reveal = useReveal(feed.keys.length > 0);
  const render = useCallback((postKey: string) => {
    const post = byKey.get(postKey);
    return post ? <PostCard positions={slides} post={post} actionable={actionable} context={context} /> : null;
  }, [actionable, byKey, context, slides]);

  let body;
  const signedOut = page.status === "auth" || page.signedIn === false;
  if (signedOut) body = <SignInPrompt reason="Sign in to see your feed." />;
  else if (view === "error") body = <LoadError error={page.error ?? feed.error} />;
  else if (view === "loading") body = <Skeleton label="Loading feed" kind="posts" />;
  else if (view === "empty") body = variant === "favorites"
    ? <Notice title="No favorites yet"><p>Add accounts to your favorites on Instagram to see their posts here.</p></Notice>
    : <Notice title="No posts yet"><p>Posts from accounts you follow show up here.</p></Notice>;
  else body = <>
    {refresh.failed && <InlineError>Couldn't refresh. Showing the last copy. <button type="button" className="link" onClick={refresh.retry}>Retry</button></InlineError>}
    {stable.fresh > 0 && <div className="new-posts"><button type="button" onClick={stable.show}>New posts</button></div>}
    <div className={reveal}>
      <VirtualList id={`home:${scope}`} className="feed" keys={stable.keys} estimateHeight={640} renderItem={render} />
    </div>
    <LoadMore context={context} after={feed.status === "ready" ? feed.keys.at(-1) ?? null : null} complete={feed.complete && feed.keys.length > 0} />
  </>;

  // instagram.com's mobile pages have no New post page; creating starts from the Post and Story
  // menu of the website's own Home, so "+" opens that menu and shows the page (decision-0010).
  const openCreate = useCommand("openCreate", "primary");
  const homeReady = here && page.status === "ready" && !page.stale && !variant;
  useEffect(() => {
    if (!createAfterHome || !homeReady) return;
    const fresh = createAfterHome.epoch === epoch && Date.now() < createAfterHome.expires && actionable;
    createAfterHome = null;
    if (fresh) void openCreate();
  }, [homeReady, openCreate, epoch, actionable]);
  const create = () => {
    if (signedOut) return navigate({ url: `${ORIGIN}/accounts/login/`, context: "primary" });
    if (variant) {
      createAfterHome = { expires: Date.now() + CREATE_WAIT_MS, epoch };
      navigate({ url: `${ORIGIN}/`, context: "primary", mode: "replace" });
    } else void openCreate();
    viewWebsite("primary");
  };

  return <PageScroller busy={refresh.busy} context={context} pull={!signedOut}>
    <header className="home-bar" ref={bar}>
      <button type="button" className="icon-button" aria-label="Create on Instagram" onClick={create}>
        <Icon name="plus" />
      </button>
      <h1 className="wordmark">Instagram</h1>
      <button type="button" className="icon-button" aria-label="Notifications" {...tap(() => navigate({ url: `${ORIGIN}/notifications/`, context: "primary" }))}>
        <Icon name="heart" />
      </button>
    </header>
    {here && !signedOut && (stories.items.length > 0 ? <StoryTray stories={stories.items} /> : stories.status === "loading" && view === "loading" ? <TraySkeleton /> : null)}
    {!signedOut && <ModeTabs label="Feed" active={variant} options={VARIANTS.map(option => ({
      ...option, go: () => navigate({ url: option.id ? `${ORIGIN}/?variant=${option.id}` : `${ORIGIN}/`, context: "primary", mode: "replace" }),
    }))} />}
    {body}
  </PageScroller>;
}

/**
 * The stories tray. A story plays in the native viewer (decision-0020), grown from its ring; the
 * page behind shows the same story in Instagram's own viewer, which counts the view.
 */
function StoryTray({ stories }: { stories: readonly StoryRing[] }) {
  const openStory = useOpenStory();
  const order = useMemo(() => stories.map(story => reelKey(story.user)), [stories]);
  return <nav className="stories" aria-label="Stories">
    {stories.map(story => <button type="button" key={story.user} className="story" aria-label={story.label}
      data-viewer-source={`story:${reelKey(story.user)}`} {...tap(() => openStory({ user: story.user }, order))}>
      <Avatar src={story.avatar} size={TRAY_AVATAR} ring seen={story.seen} name={story.user} />
      <span className="story-name">{story.own ? "Your story" : story.user}</span>
    </button>)}
  </nav>;
}
