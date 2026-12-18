import { useScreen } from "hacklet/sdk/react";
import { ScreenState } from "../components/state";
import type { PostView } from "../model";
import { FEEDS } from "../shared/feeds";
import { postFromTile } from "../data/known";
import { PostCard } from "../components/post";
import { SongRow } from "../music/index";
import { PageScroller, Skeleton, TopBar } from "../components/ui";
import { useData, useFeed } from "../ui/data";
import { signedIn, useRefresh, useScreenPage } from "../screen";

/**
 * One post or reel on its own page. Until the page answers, the card seen in a feed, or the tile's
 * picture from a grid, draws at once as a seed without live controls.
 */
export function PostScreen() {
  const { page, context, here, key } = useScreenPage("post");
  const { known } = useData();
  const post = useFeed<never, PostView>(FEEDS.post, key(FEEDS.post), context);
  const code = here ? page.params.code ?? null : null;
  const live = here ? post.value : null;
  const tile = code ? known.tile(code) : null;
  const seed = live ? null : code ? known.post(code) ?? (tile ? postFromTile(tile, page.params.user ?? null) : null) : null;
  const shown = live ?? seed;
  const refresh = useRefresh(page, context);
  return <PageScroller busy={refresh.busy} context={context}>
    <TopBar title={shown?.kind === "reel" ? "Reel" : "Post"} />
    <ScreenState name="post" feed={post} seeded={!!seed} loading={<Skeleton label="Loading post" kind="posts" rows={1} />}
      empty={<p className="muted padded">This post is unavailable.</p>}>
      {shown && <PostCard post={shown} actionable={!!live && signedIn(page)} context={context} focus seed={!live} />}
      {shown?.audio && <SongRow audio={shown.audio} />}
    </ScreenState>
  </PageScroller>;
}

/** A caption already has a post in the active account. Leave the feed page in place. */
export function FeedPostScreen() {
  const code = useScreen()?.params.code;
  const { page, context } = useScreenPage("home");
  const { known } = useData();
  const post = code ? known.post(code) : null;
  return <PageScroller busy={false} context={context} pull={false}>
    <TopBar title="Post" />
    {post && signedIn(page) ? <>
      <PostCard post={post} actionable context={context} focus fromFeed />
      {post.audio && <SongRow audio={post.audio} />}
    </> : <p className="muted padded">Return to the feed to reopen this post.</p>}
  </PageScroller>;
}
