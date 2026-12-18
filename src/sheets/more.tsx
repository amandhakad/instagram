import { useStore, useRouterActions } from "hacklet/sdk/react";
import { useWrite } from "../components/post";
import { useData } from "../ui/data";
import { BottomSheet } from "../music/bottom-sheet";
import { reviewWebsite } from "../navigation";
import { profileUrl, type PostView } from "../model";
import { LinkActions, WebAction } from "./share";

export function PostMenus() {
  const { actions } = useData();
  const menu = useStore(actions.menu);
  if (!menu) return null;
  const close = () => actions.menu.set(null);
  return <BottomSheet open label={menu.kind === "share" ? "Share" : "More options"} onClose={close}
    low={menu.kind === "share" ? 0.36 : 0.66} high={0.9} className="post-menu">
    {menu.kind === "more" && <PostActions {...menu} close={close} />}
    <LinkActions url={menu.post.url} context={menu.context} close={close} />
  </BottomSheet>;
}

function PostActions({ post, context, actionable, close }: { post: PostView; context: string; actionable: boolean; close(): void }) {
  const { navigate } = useRouterActions();

  const save = useWrite("save", post.code, post.id, post.saved, context);
  const follow = useWrite("follow", post.user.toLowerCase(), null,
    post.following === true, context);
  return <div className="rl-options">
    <button type="button" className="rl-option" disabled={!actionable || save.busy} onClick={() => { close(); save.toggle(); }}>{save.shown ? "Unsave" : "Save"}</button>
    <button type="button" className="rl-option" onClick={() => { close(); navigate({ url: post.url, context }); }}>Go to post</button>
    {follow.shown && <button type="button" className="rl-option danger" disabled={!actionable || follow.busy} onClick={() => { close(); follow.toggle(); }}>Unfollow</button>}
    <WebsiteOptions post={post} context={context} close={close} />
  </div>;
}

export function WebsiteOptions({ post, context, close }: { post: PostView; context: string; close(): void }) {
  const me = useStore(useData().session).value;
  const own = me && me.user.toLowerCase() === post.user.toLowerCase();
  return <>{(own ? ["Edit", "Archive", "Delete"] : ["About this account", "Report"]).map(label =>
    <WebAction key={label} label={label + " in website"} open={() => {
      close();
      reviewWebsite(label === "About this account" ? profileUrl(post.user) : post.url, context);
    }} />)}</>;
}
