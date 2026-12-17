import { ScreenState } from "../components/state";
import { useCallback } from "react";
import { useStore, useCommand, usePending, useRouterActions } from "hacklet/sdk/react";
import { ORIGIN, postsShowNone, profileUrl, type GridItem, type ProfileHeader } from "../model";
import { FEEDS, profileKey, previewSlot } from "../shared/feeds";
import { Grid } from "../components/grid";
import { LoadMore } from "../components/more";
import { invoking, useWrite } from "../components/post";
import { Avatar, Icon, ModeTabs, Notice, OpenOnWebsite, PageScroller, RichText, Skeleton, TopBar, useOpenUrl, Verified } from "../components/ui";
import { useData, useFeed } from "../ui/data";
import { tap } from "../ui/press";
import { signedIn, useRefresh, useScreenPage } from "../screen";
import { pagerParams } from "../reels/session";

const SECTIONS = [
  { id: "", label: "Posts", icon: "grid" as const },
  { id: "reels/", label: "Reels", icon: "reels" as const },
  { id: "tagged/", label: "Tagged", icon: "tag" as const },
  { id: "saved/", label: "Saved", icon: "save" as const },
];

/**
 * A profile: header, follow and message actions, and the posts, reels, tagged and (own) saved
 * grids. Until the page answers, the name and picture seen with a post or in a list draw at once.
 */
export function ProfileScreen() {
  const { navigate } = useRouterActions();
  const { page, context, here, key } = useScreenPage("profile");
  const { known, session } = useData();
  const account = useStore(session).value;
  const header = useFeed<never, ProfileHeader>(FEEDS.profile, key(FEEDS.profile), context);
  const grid = useFeed<GridItem>(FEEDS.grid, key(FEEDS.grid), context);
  const user = here ? page.params.user ?? "" : "";
  const preview = useFeed<never, { profile?: ProfileHeader; tiles: GridItem[] }>(FEEDS.preview,
    user && context === "primary" ? previewSlot(user) : null, context);
  const copy = !header.value && preview.value?.profile?.user.toLowerCase() === user.toLowerCase() ? preview.value : null;
  const profile = here ? header.value ?? copy?.profile : null;
  const self = account && account.user.toLowerCase() === user.toLowerCase() ? account : null;
  const seed = !profile && user ? known.profile(user) ?? (self && { ...self, name: null, verified: false }) : null;
  const path = page.url ? new URL(page.url).pathname : "";
  const section = SECTIONS.find(option => option.id && path.endsWith(`/${option.id}`))?.id ?? "";
  const sections = SECTIONS.filter(option => option.id !== "saved/" || profile?.own);
  const refresh = useRefresh(page, context);
  // A profile's reels open the Reels pager at the reel, paging through the profile's reels (decision-0021).
  const reelsUser = section === "reels/" ? profile?.user ?? user : "";
  const openReel = useCallback((item: GridItem) => {
    navigate({ screen: "reels", params: pagerParams({ source: "grid", key: reelsUser, code: item.code, context }) });
  }, [navigate, reelsUser, context]);

  let content;
  if (profile?.private && grid.items.length === 0 && grid.status !== "error") content = <Notice title="This account is private"><p>Follow this account to see their photos and videos.</p></Notice>;
  else if (grid.status !== "error" && postsShowNone(profile?.posts, section)) content = <Notice title="No posts yet" />;
  else content = <ScreenState name="grid" feed={grid} loading={<Skeleton label="Loading posts" kind="grid" />}
    empty={<Notice title={section === "saved/" ? "Nothing saved yet" : "No posts yet"} />}>
    <Grid id={`grid:${key(FEEDS.grid) ?? ""}`} keys={grid.keys} window={grid.window} items={grid.items} onOpen={reelsUser ? openReel : undefined} />
    <LoadMore key={key(FEEDS.grid)} context={context} keys={grid.window?.keys ?? grid.keys} grid after={here && page.status === "ready" && !page.stale && grid.status === "ready" ? (grid.window?.keys ?? grid.keys).at(-1) ?? null : null} complete={grid.complete && grid.keys.length > 0} />
  </ScreenState>;

  return <PageScroller busy={refresh.busy} context={context}>
    <TopBar title={<>{profile?.user ?? seed?.user ?? user}{(profile ?? seed)?.verified && <Verified />}</>}>
      {profile?.own && <button type="button" className="icon-button" aria-label="Settings" onClick={() => navigate({ screen: "settings" })}><Icon name="menu" /></button>}
    </TopBar>
    <ScreenState name="profile" feed={header} replay={!!copy} seeded={!!seed || !!copy} empty={<Notice title="Profile unavailable" />}
      loading={<><Skeleton label="Loading profile" kind="profile" /><Skeleton label="Loading posts" kind="grid" /></>}>
      {profile ? <>
        {copy && <p className="muted" role="status">Saved preview · Updating profile</p>}
        <Header profile={profile} context={context} actionable={signedIn(page)} />
        <ModeTabs label="Profile sections" icons active={section} options={sections.map(option => ({
          ...option, go: () => navigate({ url: `${profileUrl(profile.user)}${option.id}`, context, mode: "replace" }),
        }))} />
        {copy?.tiles.length && !section && !grid.keys.length && grid.status === "loading"
          ? <Grid id={"preview:" + user} keys={copy.tiles.map(tile => tile.code)} items={copy.tiles} />
          : content}
      </> : seed && <header className="profile">
        <div className="profile-top"><Avatar src={seed.avatar} size={86} name={seed.user} /></div>
        {seed.name && <p className="profile-name">{seed.name}</p>}
      </header>}
    </ScreenState>
  </PageScroller>;
}

function Stat({ value, label, url }: { value: string | null; label: string; url?: string }) {
  const open = useOpenUrl();
  const inner = <><strong>{value ?? "–"}</strong><span>{label}</span></>;
  return url ? <button type="button" className="stat" {...tap(() => open(url))}>{inner}</button> : <div className="stat">{inner}</div>;
}

function Header({ profile, context, actionable }: { profile: ProfileHeader; context: string; actionable: boolean }) {
  const open = useOpenUrl();
  const base = profileUrl(profile.user);
  return <header className="profile">
    <div className="profile-top">
      <Avatar src={profile.avatar} size={86} name={profile.user} />
      {(profile.posts ?? profile.followers ?? profile.following) !== null && <div className="stats">
        <Stat value={profile.posts} label="posts" />
        <Stat value={profile.followers} label="followers" url={`${base}followers/`} />
        <Stat value={profile.following} label="following" url={`${base}following/`} />
      </div>}
    </div>
    {profile.name && <p className="profile-name">{profile.name}</p>}
    {profile.bio.length > 0 && <RichText parts={profile.bio} className="rich bio" />}
    {profile.links.map(link => <a key={link.url} className="profile-link" href={link.url}
      onClick={event => { event.preventDefault(); open(link.url); }}>{link.text}</a>)}
    {profile.followedBy && <button type="button" className="link muted followed-by" onClick={() => open(`${base}followers/mutualOnly`)}>{profile.followedBy}</button>}
    <div className="profile-actions">
      {profile.own ? <>
        <OpenOnWebsite url={`${ORIGIN}/accounts/edit/`} label="Edit profile" />
        <OpenOnWebsite label="Share profile" />
      </> : <>
        {profile.follow && <Follow profile={profile} label={profile.follow} context={context} actionable={actionable} />}
        {profile.canMessage && <MessageButton context={context} actionable={actionable} />}
      </>}
    </div>
  </header>;
}

const FOLLOWING = /^(Following|Requested)$/;

function Follow({ profile, label, context, actionable }: { profile: ProfileHeader; label: string; context: string; actionable: boolean }) {
  const follow = useWrite("follow", profileKey(profile.user), profile.id, FOLLOWING.test(label), context);
  const changed = follow.shown !== FOLLOWING.test(label);
  return <>
    <button type="button" className={follow.shown ? "secondary" : "primary"} data-unconfirmed={follow.uncertain || undefined} aria-pressed={follow.shown} disabled={!actionable} onClick={follow.toggle}>
      {changed ? (follow.shown ? follow.requested ? "Requested" : "Following" : "Follow") : label}
    </button>
  </>;
}

function MessageButton({ context, actionable }: { context: string; actionable: boolean }) {
  const message = useCommand("message", context);
  const busy = usePending(undefined, context).some(input => invoking(input, "message"));
  return <button type="button" className="secondary" disabled={!actionable || busy} onClick={() => void message(undefined)}>Message</button>;
}
