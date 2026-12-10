import { useCallback, useEffect, useMemo, useState } from "react";
import { useCommand, usePending, useRouterActions, VirtualList } from "@nirvanacp/sdk/react";
import { ORIGIN, type PostView, type StoryRing } from "../model";
import { FEEDS } from "../shared/feeds";
import { invoked, PostCard } from "../components/post";
import { LoadMore } from "../components/more";
import { Avatar, Icon, InlineError, LoadError, ModeTabs, Notice, PageScroller, SignInPrompt, Skeleton } from "../components/ui";
import { useFeed, useList } from "../ui/data";
import { tap } from "../ui/press";
import { openRing } from "../ui/stories.ts";
import { dataOf, signedIn, useRefresh, useScreenPage, viewOf } from "../screen";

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
let createAfterHome = 0;
const CREATE_WAIT_MS = 15_000;

/** Home: the stories tray and the feed, with Instagram's Following and Favorites feeds as modes. */
export function HomeScreen() {
  const { navigate, viewWebsite } = useRouterActions();
  const { page, context, here, key } = useScreenPage("home");
  // For you and the tray persist, so a start shows the last copy at once.
  const feed = useFeed<PostView>(FEEDS.home, key(FEEDS.home), context);
  const stories = useList<StoryRing>(FEEDS.stories, context, here);
  const variant = page.url ? new URL(page.url).searchParams.get("variant") ?? "" : "";
  const view = viewOf(page, [dataOf(here, feed)]);
  const refresh = useRefresh(page, context);
  const actionable = signedIn(page);

  const byKey = useMemo(() => new Map(feed.items.map((post, index) => [feed.keys[index]!, post])), [feed.items, feed.keys]);
  const render = useCallback((postKey: string) => {
    const post = byKey.get(postKey);
    return post ? <PostCard post={post} actionable={actionable} context={context} /> : null;
  }, [actionable, byKey, context]);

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
    <VirtualList id={`home:${variant || "foryou"}`} className="feed" keys={feed.keys} estimateHeight={640} renderItem={render} />
    <LoadMore context={context} after={feed.status === "ready" ? feed.keys.at(-1) ?? null : null} complete={feed.complete && feed.keys.length > 0} />
  </>;

  // instagram.com's mobile pages have no New post page; creating starts from the Post and Story
  // menu of the website's own Home, so "+" opens that menu and shows the page (decision-0010).
  const openCreate = useCommand("openCreate", "primary");
  const homeReady = here && page.status === "ready" && !page.stale && !variant;
  useEffect(() => {
    if (!createAfterHome || !homeReady) return;
    const fresh = Date.now() < createAfterHome;
    createAfterHome = 0;
    if (fresh) void openCreate();
  }, [homeReady, openCreate]);
  const create = () => {
    if (variant) {
      createAfterHome = Date.now() + CREATE_WAIT_MS;
      navigate({ url: `${ORIGIN}/`, context: "primary", mode: "replace" });
    } else void openCreate();
    viewWebsite("primary");
  };

  return <PageScroller busy={refresh.busy} context={context}>
    <header className="home-bar">
      <button type="button" className="icon-button" aria-label="Create on Instagram" onClick={create}>
        <Icon name="plus" />
      </button>
      <h1 className="wordmark">Instagram</h1>
      <button type="button" className="icon-button" aria-label="Notifications" {...tap(() => navigate({ url: `${ORIGIN}/notifications/`, context: "primary" }))}>
        <Icon name="heart" />
      </button>
    </header>
    {here && !signedOut && stories.items.length > 0 && <StoryTray stories={stories.items} context={context} />}
    {!signedOut && <ModeTabs label="Feed" active={variant} options={VARIANTS.map(option => ({
      ...option, go: () => navigate({ url: option.id ? `${ORIGIN}/?variant=${option.id}` : `${ORIGIN}/`, context: "primary", mode: "replace" }),
    }))} />}
    {body}
  </PageScroller>;
}

/**
 * The stories tray. A story plays in Instagram's own viewer (decision-0006): the ring on the page
 * is clicked when the page still shows it, and the story's own page opens when it does not (the
 * tray lists every ring, the page holds the first few).
 */
function StoryTray({ stories, context }: { stories: readonly StoryRing[]; context: string }) {
  const { navigate, viewWebsite } = useRouterActions();
  const openStory = useCommand<{ user: string }>("openStory", context);
  const pending = usePending(undefined, context).map(input => invoked<{ user: string }>(input, "openStory")?.user).find(Boolean);
  const [failed, setFailed] = useState(false);
  const open = async (user: string) => {
    setFailed(false);
    if (!await openRing({ openStory, navigate, viewWebsite }, user, context)) setFailed(true);
  };
  return <>
    <nav className="stories" aria-label="Stories">
      {stories.map(story => <button type="button" key={story.user} className="story" disabled={pending !== undefined} aria-label={story.label}
        onClick={() => void open(story.user)}>
        <Avatar src={story.avatar} size={62} ring seen={story.seen} name={story.user} />
        <span className="story-name">{story.own ? "Your story" : story.user}</span>
      </button>)}
    </nav>
    {failed && <InlineError>Couldn't open this story.</InlineError>}
  </>;
}
