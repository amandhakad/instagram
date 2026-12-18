import { ScreenState } from "../components/state";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCommand, useRouterActions, useScreenActive, useStore } from "hacklet/sdk/react";
import { ORIGIN, tagUrl, type GridItem } from "../model";
import { exploreReturn } from "../data/watched";
import { FEEDS, POSTS_MAX, normQuery, type SearchValue } from "../shared/feeds";
import { Grid } from "../components/grid";
import { LoadMore } from "../components/more";
import { PeopleList } from "../components/people";
import { Icon, Notice, PageScroller, Skeleton, TopBar } from "../components/ui";
import { useData, useFeed } from "../ui/data";
import { tap } from "../ui/press";
import { useRefresh, useScreenPage } from "../screen";

/** A grid screen's body: the grid and its next pages, or its skeleton, empty or error state. */
function GridBody({ screen, empty }: { screen: string; empty: string }) {
  const { page, context, here, key } = useScreenPage(screen);
  const { navigate } = useRouterActions();
  const active = useScreenActive();
  const marker = useRef<HTMLSpanElement>(null);
  const feed = useFeed<GridItem>(FEEDS.grid, key(FEEDS.grid), context);
  const kept = screen === "explore" ? exploreReturn.grid : null;
  const grid = useMemo(() => {
    if (!kept || feed.complete && feed.status === "ready" && !feed.items.length) return feed;
    const rows = new Map(kept.keys.map((id, index) => [id, kept.items[index]!]));
    // A new first page must not displace the tapped tile. Once paging
    // continues, drop only whole rows, as WindowStart compensates for them.
    if (kept.paging) feed.keys.forEach((id, index) => rows.set(id, feed.items[index]!));
    const start = kept.pending ? 0 : Math.max(0, Math.ceil((rows.size - POSTS_MAX) / 3) * 3);
    const keys = [...rows.keys()].slice(start, start + POSTS_MAX);
    return { ...feed, keys, items: keys.map(id => rows.get(id)!) };
  }, [feed, kept]);
  useLayoutEffect(() => {
    if (!active || !here || !kept) return;
    if (feed.status === "ready" && feed.complete && !feed.items.length) return exploreReturn.clear();
    const list = marker.current?.closest(".screen");
    if (list && kept.pending && list.scrollHeight - list.clientHeight >= kept.top - 1) {
      list.scrollTop = kept.top;
      kept.pending = false;
    }
  }, [active, here, kept, feed]);
  const openTile = useCallback((item: GridItem) => {
    const top = marker.current?.closest(".screen")?.scrollTop ?? 0;
    exploreReturn.grid = { keys: grid.keys, items: grid.items, top, pending: true, paging: false };
    navigate({ context, mode: "push", url: item.video && !item.carousel ? `${ORIGIN}/reel/${item.code}/` : item.url });
  }, [navigate, context, grid]);
  return <ScreenState name="grid" feed={grid} seeded={!!kept} loading={<Skeleton label="Loading posts" kind="grid" />}
    empty={<Notice title={empty}><p>{screen === "explore" ? "Pull down to refresh." : "Try another word or hashtag."}</p></Notice>}>
    <span ref={marker} hidden />
    <Grid onOpen={screen === "explore" ? openTile : undefined}
      id={`grid:${key(FEEDS.grid) ?? ""}`} keys={grid.keys} window={grid.window} items={grid.items} />
    <LoadMore onRequest={kept ? () => { kept.paging = true; } : undefined} key={key(FEEDS.grid)} context={context} keys={grid.window?.keys ?? grid.keys} grid after={here && page.status === "ready" && !page.stale && grid.status === "ready" ? (grid.window?.keys ?? grid.keys).at(-1) ?? null : null} complete={grid.complete && grid.keys.length > 0} />
  </ScreenState>;
}

/** Explore: a search field that opens Search, and Instagram's Explore grid. */
export function ExploreScreen() {
  const { navigate } = useRouterActions();
  const { page, context } = useScreenPage("explore");
  const refresh = useRefresh(page, context);
  return <PageScroller busy={refresh.busy} context={context}>
    <div className="search-bar">
      <button type="button" className="search-field" {...tap(() => navigate({ url: `${ORIGIN}/explore/search/`, context: "explore" }))}>
        <Icon name="search" /><span>Search</span>
      </button>
    </div>
    <GridBody screen="explore" empty="Nothing to explore yet" />
  </PageScroller>;
}

/**
 * Search: the query goes into Instagram's own search box, and the accounts and hashtags its
 * answer suggests show below, keyed by the query. Enter searches posts by keyword or hashtag.
 */
export function SearchScreen() {
  const { navigate, back } = useRouterActions();
  const { page, context, here } = useScreenPage("search");
  const search = useCommand<{ q: string }>("search", context);
  const [q, setQ] = useState("");
  const query = normQuery(q);
  const account = useStore(useData().session).value;
  const recent = useFeed<never, SearchValue>("search.recent", here && account && !query ? account.user.toLowerCase() : null, context);
  const found = useFeed<never, SearchValue>(FEEDS.search, here && query ? query : null, context);
  const input = useRef<HTMLInputElement>(null);
  const ready = here && page.status === "ready";

  useEffect(() => { input.current?.focus(); }, []);
  // Instagram suggests accounts as the box changes; the applet types into it after a short pause.
  // An empty box or the query typed last wakes the hidden page for nothing.
  const typed = useRef("");
  useEffect(() => {
    const text = q.trim();
    if (!ready || text === typed.current) return;
    const timer = setTimeout(() => {
      typed.current = text;
      void search({ q: text });
    }, 350);
    return () => clearTimeout(timer);
  }, [q, ready, search]);

  const value = query ? found.value : recent.value;
  const submit = () => {
    const text = q.trim();
    if (!text) return;
    navigate({ url: text.startsWith("#") ? tagUrl(text.slice(1)) : `${ORIGIN}/explore/search/keyword/?q=${encodeURIComponent(text)}`, context: "explore" });
  };
  return <PageScroller busy={false} context={context} pull={false}>
    <form className="search-bar" onSubmit={event => { event.preventDefault(); submit(); }}>
      <button type="button" className="icon-button" aria-label="Back" onClick={back}><Icon name="left" /></button>
      <label className="search-field">
        <Icon name="search" />
        <input ref={input} type="search" enterKeyHint="search" placeholder="Search" aria-label="Search" value={q} maxLength={100} onChange={event => setQ(event.target.value)} />
      </label>
    </form>
    {query && <button type="button" className="row search-keyword" {...tap(submit)}>
      <span className="round-icon"><Icon name="search" /></span><span>Search posts for “{q.trim()}”</span>
    </button>}
    {!query && ready && <p className="muted padded">{value && (value.people.length || value.tags.length) ? "Recent searches" : "Search for accounts, hashtags or posts."}</p>}
    {(query || !ready || value) && <ScreenState name="search" key={query} feed={query ? found : recent}
      onRetry={() => { typed.current = ""; }} loading={<Skeleton label="Searching" kind="search" rows={6} />} empty={null}>
      {value && value.tags.length > 0 && <div className="rows">
        {value.tags.map(row => <div key={row.tag} className="row" role="link" tabIndex={0} {...tap(() => navigate({ url: tagUrl(row.tag), context: "explore" }))}>
          <span className="round-icon" aria-hidden="true">#</span>
          <div className="row-text">
            <p className="username">#{row.tag}</p>
            {row.posts && <p className="muted">{row.posts}</p>}
          </div>
        </div>)}
      </div>}
      {value && value.people.length > 0 && <PeopleList id={`search:${query}`} people={value.people} context={context} virtual={false} />}
      {query && ready && found.status === "ready" && value && value.people.length === 0 && value.tags.length === 0 && <p className="muted padded">No results.</p>}
    </ScreenState>}
  </PageScroller>;
}

/** Posts for a keyword or hashtag. */
export function KeywordScreen() {
  const { page, context } = useScreenPage("keyword");
  const refresh = useRefresh(page, context);
  const title = page.params.q ?? (page.params.tag ? `#${page.params.tag}` : "Search");
  return <PageScroller busy={refresh.busy} context={context}>
    <TopBar title={title} />
    <GridBody screen="keyword" empty="No results" />
  </PageScroller>;
}
