import { useEffect, useRef, useState } from "react";
import { useCommand, useRouterActions } from "hacklet/sdk/react";
import { ORIGIN, tagUrl, type GridItem } from "../model";
import { FEEDS, normQuery, type SearchValue } from "../shared/feeds";
import { Grid } from "../components/grid";
import { LoadMore } from "../components/more";
import { PeopleList } from "../components/people";
import { Icon, InlineError, LoadError, Notice, PageScroller, Skeleton, TopBar } from "../components/ui";
import { useFeed } from "../ui/data";
import { tap } from "../ui/press";
import { dataOf, useRefresh, useScreenPage, viewOf } from "../screen";

/** A grid screen's body: the grid and its next pages, or its skeleton, empty or error state. */
function GridBody({ screen, empty }: { screen: string; empty: string }) {
  const { page, context, here, key } = useScreenPage(screen);
  const grid = useFeed<GridItem>(FEEDS.grid, key(FEEDS.grid), context);
  const view = viewOf(page, [dataOf(here, grid)]);
  if (view === "error") return <LoadError error={page.error ?? grid.error} />;
  if (view === "loading") return <Skeleton label="Loading posts" kind="grid" />;
  if (view === "empty") return <Notice title={empty}><p>Try another word or hashtag.</p></Notice>;
  return <>
    <Grid id={`grid:${key(FEEDS.grid) ?? ""}`} keys={grid.keys} window={grid.window} items={grid.items} />
    <LoadMore context={context} grid after={grid.status === "ready" ? (grid.window?.keys ?? grid.keys).at(-1) ?? null : null} complete={grid.complete && grid.keys.length > 0} />
  </>;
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
    {refresh.failed && page.status === "error" && <InlineError>Couldn't refresh. Showing the last copy.</InlineError>}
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
  const found = useFeed<never, SearchValue>(FEEDS.search, here && query ? query : null, context);
  const input = useRef<HTMLInputElement>(null);
  const ready = here && page.status === "ready";

  useEffect(() => { input.current?.focus(); }, []);
  // Instagram suggests accounts as the box changes; the applet types into it after a short pause.
  // An empty box or the query typed last wakes the hidden page for nothing.
  const typed = useRef("");
  useEffect(() => {
    const text = q.trim();
    if (!ready || !text || text === typed.current) return;
    const timer = setTimeout(() => {
      typed.current = text;
      void search({ q: text });
    }, 350);
    return () => clearTimeout(timer);
  }, [q, ready, search]);

  const value = query ? found.value : null;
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
    {page.status === "error" && <LoadError error={page.error} />}
    {query && !value && found.status === "loading" && page.status !== "error" && <Skeleton label="Searching" kind="search" rows={6} />}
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
