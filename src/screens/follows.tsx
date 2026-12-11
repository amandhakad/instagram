import { useEffect, useMemo, useState } from "react";
import { useRouterActions } from "hacklet/sdk/react";
import { profileUrl, type PersonRow } from "../model";
import { FEEDS } from "../shared/feeds";
import { PeopleList } from "../components/people";
import { LoadError, ModeTabs, Notice, PageScroller, Skeleton, TopBar } from "../components/ui";
import { useFeed } from "../ui/data";
import { dataOf, useRefresh, useScreenPage, viewOf } from "../screen";

/** Followers and following of a profile. */
export function FollowsScreen() {
  const { navigate } = useRouterActions();
  const { page, context, here, key } = useScreenPage("follows");
  const people = useFeed<PersonRow>(FEEDS.people, key(FEEDS.people), context);
  const user = page.params.user ?? "";
  const which = page.routeId === "following" ? "following" : "followers";
  // The website takes a while to switch lists, so the tab moves at once and the other list's skeleton shows.
  const [asked, setAsked] = useState<string | null>(null);
  useEffect(() => setAsked(null), [which, user]);
  const switching = asked !== null && asked !== which;
  const rows = useMemo(() => people.items.filter(row => row.user !== user), [people.items, user]);
  const view = switching ? "loading" : viewOf(page, [dataOf(here, people)]);
  const refresh = useRefresh(page, context);
  return <PageScroller busy={refresh.busy} context={context}>
    <TopBar title={user} />
    <ModeTabs label="Connections" active={asked ?? which} options={["followers", "following"].map(id => ({
      id, label: id === "followers" ? "Followers" : "Following", go: () => {
        setAsked(id);
        navigate({ url: `${profileUrl(user)}${id}/`, context, mode: "replace" });
      },
    }))} />
    {view === "content" ? <PeopleList id={`people:${key(FEEDS.people) ?? ""}`} people={rows} context={context} />
      : view === "empty" ? <Notice title={which === "followers" ? "No followers yet" : "Not following anyone yet"} />
      : view === "error" ? <LoadError error={page.error ?? people.error} /> : <Skeleton label={`Loading ${asked ?? which}`} kind="people" />}
  </PageScroller>;
}
