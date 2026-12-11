import type { PostView } from "../model";
import { FEEDS } from "../shared/feeds";
import { postFromTile } from "../data/known";
import { PostCard } from "../components/post";
import { SongRow } from "../music/index";
import { InlineError, LoadError, PageScroller, Skeleton, TopBar } from "../components/ui";
import { useData, useFeed } from "../ui/data";
import { dataOf, signedIn, useRefresh, useScreenPage, viewOf } from "../screen";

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
  const view = viewOf(page, [dataOf(here, post)]);
  const refresh = useRefresh(page, context);
  return <PageScroller busy={refresh.busy} context={context}>
    <TopBar title={shown?.kind === "reel" ? "Reel" : "Post"} />
    {live && refresh.failed && <InlineError>Couldn't refresh. Showing the last copy.</InlineError>}
    {shown ? <PostCard post={shown} actionable={!!live && signedIn(page)} context={context} focus seed={!live} />
      : view === "error" ? <LoadError error={page.error ?? post.error} /> : <Skeleton label="Loading post" kind="posts" rows={1} />}
    {shown?.audio && <SongRow audio={shown.audio} />}
  </PageScroller>;
}
