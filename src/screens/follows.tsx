import { LoadMore } from "../components/more";
import { ScreenState } from "../components/state";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCommand, useRouterActions, useScreenActive } from "hacklet/sdk/react";
import { profileUrl, type PersonRow } from "../model";
import { FEEDS, normQuery } from "../shared/feeds";
import { PeopleList } from "../components/people";
import { ModeTabs, Notice, PageScroller, Skeleton, TopBar } from "../components/ui";
import { metric } from "../data/metrics";
import { useFeed } from "../ui/data";
import { useRefresh, useScreenPage } from "../screen";

/** Followers and following of a profile. */
export function FollowsScreen() {
  const { navigate } = useRouterActions();
  const { page, context, here, key } = useScreenPage("follows");
  const scope = key(FEEDS.people);
  const searchable = useFeed<never, boolean>("people.search", scope, context).value;
  const search = useCommand<{ q: string; people: boolean }>("search", context);
  const [query, setQuery] = useState("");
  const q = searchable ? normQuery(query) : "";
  const people = useFeed<PersonRow>(q ? "people.results" : FEEDS.people, q && scope ? scope + ":" + q : scope, context);
  const active = useScreenActive();
  const typed = useRef("");
  useEffect(() => { typed.current = ""; setQuery(""); }, [scope]);
  useEffect(() => {
    if (!active || !here || !searchable || q === typed.current) return;
    const timer = setTimeout(() => {
      typed.current = q;
      void search({ q, people: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [active, scope, q, here, searchable, search]);
  const user = page.params.user ?? "";
  const which = page.routeId === "following" ? "following" : "followers";
  // The website takes a while to switch lists, so the tab moves at once and the other list's skeleton shows.
  const [asked, setAsked] = useState<string | null>(null);
  useEffect(() => setAsked(null), [which, user]);
  const rows = useMemo(() => {
    const names = new Set([user.toLowerCase()]);
    const ids = new Set<string>();
    const ambiguous = new Set<string>();
    const members = people.items.filter(row => {
      const name = row.user.toLowerCase();
      if (names.has(name)) return false;
      names.add(name);
      if (row.id && ids.has(row.id)) ambiguous.add(row.id);
      if (row.id) ids.add(row.id);
      return true;
    });
    // A shared id cannot confirm a follow action for either username.
    return ambiguous.size ? members.map(row => row.id && ambiguous.has(row.id)
      ? { ...row, id: null, button: null } : row) : members;
  }, [people.items, user]);
  useEffect(() => {
    if (active && here && !q && !asked && people.items.length) {
      metric("people.rows", { which, received: people.items.length, shown: rows.length, complete: people.complete });
    }
  }, [active, here, q, asked, which, people.items.length, rows.length, people.complete]);
  const refresh = useRefresh(page, context);
  return <PageScroller busy={refresh.busy} context={context}>
    <TopBar title={user} />
    <ModeTabs label="Connections" active={asked ?? which} options={["followers", "following"].map(id => ({
      id, label: id === "followers" ? "Followers" : "Following", go: () => {
        setAsked(id);
        navigate({ url: `${profileUrl(user)}${id}/`, context, mode: "replace" });
      },
    }))} />
    {searchable && <div className="search-field"><input type="search" placeholder="Search" aria-label={which === "followers" ? "Search followers" : "Search following"} maxLength={80} value={query} onChange={event => setQuery(event.target.value)} /></div>}
    <ScreenState name="people" feed={people} loading={<Skeleton label={`Loading ${asked ?? which}`} kind="people" />} empty={<Notice title={q ? "No results" : which === "followers" ? "No followers yet" : "Not following anyone yet"} />}>
      <PeopleList id={`people:${key(FEEDS.people) ?? ""}`} people={rows} context={context} virtual={!people.complete || rows.length > 32} />
      {!q && <LoadMore list="people" context={context} keys={people.keys} after={people.keys.at(-1) ?? null} complete={people.complete} />}
    </ScreenState>
  </PageScroller>;
}
