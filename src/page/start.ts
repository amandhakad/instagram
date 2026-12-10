/**
 * The page module's `start`: one tap copies Instagram's API and GraphQL answers as its page
 * receives them and publishes them as feeds (`src/shared/feeds.ts`); the page's DOM fills a feed
 * only for a page whose answer was not tapped (a server-rendered first page, or a shape the
 * normalizers do not know), and is the only source of the session and of Direct.
 *
 * Lists accumulate per feed and key: an answer to a request with a cursor, or one that comes soon
 * after `more`, appends; any other goes on top, Instagram's newest first. Each is capped.
 */
import type { FeedHandle, NetResponse, PageRuntime } from "@nirvanacp/sdk/page";
import { postRef, type CommentView, type GridItem, type PersonRow, type PostView, type StoryRing } from "../model.ts";
import {
  accountOf, activityKey, AVATAR, commentKey, GRID, gridKey as gridItemKey, MESSAGE, messageKey, navOf, ownProfile, personKey, postKey,
  readActivity, readComment, readGridItem, readMessage, readPerson, readPost, readProfile, readStory, readTag, readThread, readThreadHeader,
  storyKey, THREAD, threadKey,
} from "../adapter/read.ts";
import {
  FEEDS, MUTATIONS_MAX, POSTS_MAX, ROWS_MAX, gridKey, homeKey, normQuery, pageKeys, peopleKey, profileKey,
  type GridSection, type Mutation, type SearchValue, type SessionValue,
} from "../shared/feeds.ts";
import {
  PATTERNS, activityOf, collectMedia, commentsOf, endpointOf, friendshipsOf, graphqlRoots, gridItemOf, hasMore, mediaOfNode, nodesOf,
  parseBody, peopleOf, postOf, profileIn, searchOf, storiesOf, writeOfGraphql, writeOfPath, writeOk, type Friendship,
} from "./normalize.ts";
import { answer } from "./mutations.ts";

/** An answer this soon after `more` is that list's next page. */
const MORE_MS = 12_000;
/** The DOM is read again this long after it last changed. */
const DOM_MS = 400;
const BYTES_MAX = 180_000;
const encoder = new TextEncoder();

type Row = { key: string; value: unknown };
interface ListState { rows: Row[]; complete: boolean | undefined }

/** The time `more` last ran, read by the tap to append. */
let moreAt = 0;
export const markMore = () => { moreAt = Date.now(); };

/** The applet's own account, as the page shows it, for "own" flags. */
let me: string | null = null;
/** The username of each user id seen, so a followers answer finds its profile. */
const users = new Map<string, string>();
/** The shortcode of each media id seen, so a comments answer finds its post. */
const codes = new Map<string, string>();
const remember = <K, V>(map: Map<K, V>, key: K, value: V) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > 2000) map.delete(map.keys().next().value!);
};

export function startPage(page: PageRuntime) {
  page.net.block({ types: ["image", "media", "font"] });
  const handles = new Map<string, FeedHandle>();
  const handle = (name: string, key?: string) => {
    const id = key === undefined ? name : `${name}\u0000${key}`;
    let found = handles.get(id);
    if (!found) {
      found = key === undefined ? page.feed(name) : page.feed(name, key);
      handles.set(id, found);
      if (handles.size > 300) handles.delete(handles.keys().next().value!);
    }
    return found;
  };
  const lists = new Map<string, ListState>();
  /** Feeds and keys an answer filled: the DOM leaves them alone. */
  const tapped = new Set<string>();
  const idOf = (name: string, key?: string) => (key === undefined ? name : `${name}\u0000${key}`);

  /** Merges rows into a list and publishes it, trimmed to `max` rows and the byte cap. */
  const merge = (name: string, key: string | undefined, rows: Row[], options: { way: "top" | "append" | "replace"; complete?: boolean; max: number }) => {
    const id = idOf(name, key);
    tapped.add(id);
    const state = lists.get(id) ?? { rows: [], complete: undefined };
    lists.delete(id);
    lists.set(id, state);
    if (lists.size > 120) lists.delete(lists.keys().next().value!);
    const fresh = new Map(rows.map(row => [row.key, row]));
    if (options.way === "replace") state.rows = [...fresh.values()];
    else if (options.way === "append") {
      state.rows = state.rows.map(row => fresh.get(row.key) ?? row);
      const have = new Set(state.rows.map(row => row.key));
      state.rows = state.rows.concat([...fresh.values()].filter(row => !have.has(row.key)));
    } else {
      state.rows = [...fresh.values(), ...state.rows.filter(row => !fresh.has(row.key))];
    }
    if (options.complete !== undefined) state.complete = options.complete;
    let bytes = 2;
    const kept: Row[] = [];
    for (const row of state.rows) {
      bytes += encoder.encode(JSON.stringify({ key: row.key, data: row.value })).length + 1;
      if (kept.length >= options.max || bytes > BYTES_MAX) break;
      kept.push(row);
    }
    if (kept.length < state.rows.length) { state.rows = kept; state.complete = false; }
    handle(name, key).publish(state.rows, state.complete === undefined ? {} : { complete: state.complete });
  };
  const wayOf = (params?: URLSearchParams): "top" | "append" => {
    const cursor = params && ["max_id", "after", "next_max_id", "page", "min_id"].some(name => params.get(name));
    return cursor || Date.now() - moreAt < MORE_MS ? "append" : "top";
  };
  const set = (name: string, key: string | undefined, value: unknown) => {
    tapped.add(idOf(name, key));
    handle(name, key).set(value);
  };

  // ---- What each answer fills -----------------------------------------------------------------

  const keysHere = () => pageKeys(page.location.href);
  const keyHere = (feed: string) => keysHere().find(entry => entry.feed === feed)?.key;

  const posts = (items: unknown[], name: string, key: string, way: "top" | "append" | "replace", complete?: boolean) => {
    const rows: Row[] = [];
    for (const item of items) {
      const post = postOf(item);
      if (!post) continue;
      if (post.id) remember(codes, post.id, post.code);
      rows.push({ key: post.code, value: post });
    }
    if (rows.length || way === "replace") merge(name, key, rows, { way, complete, max: POSTS_MAX });
    return rows.length;
  };
  const grid = (items: unknown[], key: string, way: "top" | "append" | "replace", complete?: boolean) => {
    const rows = items.map(gridItemOf).filter((item): item is GridItem => item !== null).map(item => ({ key: item.code, value: item }));
    if (rows.length) merge(FEEDS.grid, key, rows, { way, complete, max: ROWS_MAX });
    return rows.length;
  };
  /** A single post's answer: its `post` record, keyed by its code. */
  const single = (items: unknown[]) => {
    for (const item of items) {
      const post = postOf(item);
      if (!post) continue;
      if (post.id) remember(codes, post.id, post.code);
      set(FEEDS.post, post.code, post);
    }
  };
  /** The grid section of the profile page shown, when the answer is that profile's. */
  const sectionHere = (section: GridSection, owner?: string | null): string | null => {
    const key = keyHere(FEEDS.grid);
    if (!key || !key.startsWith(`${section}:`)) return owner && section === "posts" ? gridKey({ user: owner, section }) : null;
    return owner && key !== gridKey({ user: owner, section }) ? null : key;
  };
  const people = (json: unknown, userId: string | null, which: "followers" | "following" | null, params?: URLSearchParams) => {
    const found = peopleOf(json, me);
    if (!found.people.length) return;
    for (const person of found.people) if (person.id) remember(users, person.id, person.user);
    const here = keyHere(FEEDS.people);
    const owner = userId ? users.get(userId) : null;
    const key = which && owner ? peopleKey(which, owner) : here;
    if (!key) return;
    merge(FEEDS.people, key, found.people.map(person => ({ key: person.user, value: person })), { way: wayOf(params), complete: found.more === null ? undefined : !found.more, max: ROWS_MAX });
  };
  /** `show_many`: the button of each person row of the people list shown. */
  const statuses = (map: Map<string, Friendship>) => {
    const key = keyHere(FEEDS.people);
    const state = key ? lists.get(idOf(FEEDS.people, key)) : undefined;
    if (!key || !state) return;
    const rows = state.rows.map(row => {
      const person = row.value as PersonRow;
      const status = person.id ? map.get(person.id) : undefined;
      if (!status || (me && person.user.toLowerCase() === me.toLowerCase())) return row;
      const button = status.following ? "Following" : status.requested ? "Requested" : status.followsMe ? "Follow Back" : "Follow";
      return { key: row.key, value: { ...person, button } };
    });
    merge(FEEDS.people, key, rows, { way: "replace", complete: state.complete, max: ROWS_MAX });
  };
  const profile = (json: unknown) => {
    const header = profileIn(json, me);
    if (!header) return false;
    if (header.id) remember(users, header.id, header.user);
    set(FEEDS.profile, profileKey(header.user), header);
    return true;
  };
  const write = (found: { action: Mutation["action"]; on: boolean; id: string | null }, response: NetResponse, json: unknown) => {
    const record: Mutation = { ...found, ok: writeOk(response.status, json), status: response.status, at: Date.now() };
    answer(record);
    handle(FEEDS.mutations).publish([{ key: `${record.at}-${Math.random().toString(36).slice(2, 7)}`, value: record }], { replace: false });
  };

  function v1(path: string, params: URLSearchParams, response: NetResponse, json: unknown) {
    const writeFound = writeOfPath(path);
    if (writeFound && response.method !== "GET") return write(writeFound, response, json);
    if (response.status !== 200 || json === null) return;
    let match: RegExpExecArray | null;
    if (path === "/feed/timeline/") {
      const items = (Array.isArray((json as { feed_items?: unknown[] }).feed_items) ? (json as { feed_items: unknown[] }).feed_items : nodesOf(json));
      return void posts(items, FEEDS.home, homeKey(new URL(page.location.href).searchParams.get("variant")), wayOf(params), hasMore(json) === false ? true : undefined);
    }
    if (path === "/feed/reels_tray/") return void stories(json);
    if ((match = /^\/media\/(\d+)\/info\/$/.exec(path))) return single(nodesOf(json));
    if ((match = /^\/media\/(\d+)\/comments\/$/.exec(path))) return comments(json, match[1], params);
    if (path === "/users/web_profile_info/") return void profile(json);
    if ((match = /^\/feed\/user\/([^/]+)\/$/.exec(path))) {
      const owner = users.get(match[1]) ?? (/^\d+$/.test(match[1]) ? null : match[1]);
      const key = sectionHere("posts", owner ?? undefined);
      return void (key && grid(nodesOf(json), key, wayOf(params), hasMore(json) === false ? true : undefined));
    }
    if (path === "/feed/saved/posts/" || path.startsWith("/feed/collection/")) {
      const key = sectionHere("saved") ?? (me ? gridKey({ user: me, section: "saved" }) : null);
      return void (key && grid(nodesOf(json).map(item => mediaOfNode(item) ?? item), key, wayOf(params), hasMore(json) === false ? true : undefined));
    }
    if ((match = /^\/usertags\/(\d+)\/feed\/$/.exec(path))) {
      const key = sectionHere("tagged");
      return void (key && grid(nodesOf(json), key, wayOf(params), hasMore(json) === false ? true : undefined));
    }
    if (path.startsWith("/clips/user/")) {
      const key = sectionHere("reels");
      return void (key && grid(nodesOf(json).map(item => mediaOfNode(item) ?? item), key, wayOf(params)));
    }
    if (path.startsWith("/discover/web/explore_grid/") || path.startsWith("/discover/topical_explore/")) {
      return void grid(collectMedia(json), gridKey({ explore: true }), wayOf(params));
    }
    if (path.startsWith("/fbsearch/web/top_serp/") || path.startsWith("/fbsearch/serp/")) {
      const query = params.get("query") ?? params.get("q");
      if (query) grid(collectMedia(json), query.startsWith("#") ? gridKey({ tag: query }) : gridKey({ query }), wayOf(params));
      return;
    }
    if (path.startsWith("/tags/")) {
      const tag = params.get("tag_name") ?? /^\/tags\/([^/]+)\//.exec(path)?.[1];
      if (tag && tag !== "web_info") grid(collectMedia(json), gridKey({ tag: decodeURIComponent(tag) }), wayOf(params));
      return;
    }
    if (path === "/web/search/topsearch/" || path.startsWith("/fbsearch/web/")) {
      const query = params.get("query") ?? "";
      const found = searchOf(json, me);
      if (query) set(FEEDS.search, normQuery(query), { query, ...found } satisfies SearchValue);
      return;
    }
    if ((match = /^\/friendships\/(\d+)\/(followers|following)\/$/.exec(path))) return people(json, match[1], match[2] as "followers" | "following", params);
    if (path === "/friendships/show_many/") return statuses(friendshipsOf(json));
    if (path === "/news/inbox/") return void activity(json);
  }

  function graphql(response: NetResponse, json: unknown) {
    const roots = graphqlRoots(json);
    const names = Object.keys(roots);
    const writeFound = writeOfGraphql(roots);
    if (writeFound) return write(writeFound, response, json);
    if (response.status !== 200 || !names.length) return;
    let used = false;
    for (const name of names) {
      const root = roots[name];
      if (name === "xdt_api__v1__feed__timeline__connection") {
        used = true;
        posts(nodesOf(root), FEEDS.home, homeKey(new URL(page.location.href).searchParams.get("variant")), wayOf(), hasMore(root) === false ? true : undefined);
      } else if (name === "xdt_api__v1__feed__reels_tray") {
        used = true;
        stories(root);
      } else if (/^xdt_api__v1__media__shortcode__web_info$|^xdt_api__v1__media__.*__info$/.test(name)) {
        used = true;
        single(nodesOf(root));
      } else if (/comments/.test(name)) {
        used = true;
        comments(json, null);
      } else if (name === "xdt_api__v1__feed__user_timeline_graphql_connection") {
        used = true;
        const nodes = nodesOf(root);
        const owner = postOf(nodes[0])?.user ?? null;
        const key = sectionHere("posts", owner);
        if (key) grid(nodes, key, wayOf(), hasMore(root) === false ? true : undefined);
      } else if (/clips__user/.test(name)) {
        used = true;
        const key = sectionHere("reels");
        if (key) grid(nodesOf(root).map(node => mediaOfNode(node) ?? node), key, wayOf(), hasMore(root) === false ? true : undefined);
      } else if (/usertags/.test(name)) {
        used = true;
        const key = sectionHere("tagged");
        if (key) grid(nodesOf(root), key, wayOf(), hasMore(root) === false ? true : undefined);
      } else if (/saved/.test(name)) {
        used = true;
        const key = sectionHere("saved") ?? (me ? gridKey({ user: me, section: "saved" }) : null);
        if (key) grid(nodesOf(root).map(node => mediaOfNode(node) ?? node), key, wayOf(), hasMore(root) === false ? true : undefined);
      } else if (/topsearch/.test(name)) {
        used = true;
        const query = (page.document.querySelector<HTMLInputElement>('input[placeholder="Search"]')?.value ?? "").trim();
        if (query) set(FEEDS.search, normQuery(query), { query, ...searchOf(json, me) } satisfies SearchValue);
      } else if (/friendships.*(followers|following)/.test(name)) {
        used = true;
        people(json, null, null);
      } else if (/news__inbox|activity_feed|notifications/.test(name)) {
        used = true;
        activity(json);
      } else if (name === "user") {
        used = profile(json) || used;
      }
    }
    if (used) return;
    // Explore and keyword pages read answers whose names vary: their media, wherever they are.
    const here = keysHere().find(entry => entry.feed === FEEDS.grid && (entry.key === "explore" || entry.key?.startsWith("q:") || entry.key?.startsWith("tag:")));
    if (here?.key) grid(collectMedia(json), here.key, wayOf());
  }

  function stories(json: unknown) {
    const rings = storiesOf(json, me);
    if (rings.length) merge(FEEDS.stories, undefined, rings.map(ring => ({ key: ring.user, value: ring })), { way: "replace", max: ROWS_MAX });
  }
  function comments(json: unknown, mediaId: string | null, params?: URLSearchParams) {
    const found = commentsOf(json);
    const code = (mediaId ?? found.mediaId) ? codes.get((mediaId ?? found.mediaId)!) : undefined;
    const key = code ?? keyHere(FEEDS.comments);
    if (!key || (!found.comments.length && found.more !== false)) return;
    merge(FEEDS.comments, key, found.comments.map(row => ({ key: row.id, value: row })), {
      way: wayOf(params), complete: found.more === null ? undefined : !found.more, max: ROWS_MAX,
    });
  }
  function activity(json: unknown) {
    const rows = activityOf(json);
    if (rows.length) merge(FEEDS.activity, undefined, rows.map(row => ({ key: row.id, value: row })), { way: "replace", max: ROWS_MAX });
  }

  page.net.tap(PATTERNS, response => {
    const endpoint = endpointOf(response.url);
    if (!endpoint) return;
    const json = response.body ? parseBody(response.body) : null;
    try {
      if (endpoint.api === "v1") v1(endpoint.path, endpoint.params, response, json);
      else graphql(response, json);
    } catch (error) {
      console.warn("Instagram applet: could not read an answer", error);
    }
  });

  // ---- The page's DOM -------------------------------------------------------------------------

  let session: string | null = null;
  const fromDom = (doc: Document) => {
    const account = accountOf(doc);
    if (account !== null) {
      const value: SessionValue = account === false ? false : { user: account.user, avatar: account.avatar };
      const text = JSON.stringify(value);
      if (text !== session) {
        session = text;
        me = account === false ? null : account.user;
        handle(FEEDS.session).set(value);
      }
    }
    const href = doc.location.href;
    const path = doc.location.pathname;
    const main = doc.querySelector("main");
    const domList = <T>(name: string, key: string | undefined, elements: Element[], read: (element: Element) => T | null, keyOf: (element: Element) => string, merging = true) => {
      if (tapped.has(idOf(name, key))) return;
      const rows: Row[] = [];
      const seen = new Set<string>();
      for (const element of elements) {
        const value = read(element);
        const rowKey = keyOf(element);
        if (value === null || seen.has(rowKey)) continue;
        seen.add(rowKey);
        rows.push({ key: rowKey, value });
      }
      if (!rows.length) return;
      // The DOM keeps what Instagram took off its page: a merge, like the virtualized list reader.
      handle(name, key).publish(rows.slice(0, ROWS_MAX), merging ? { replace: false } : {});
    };
    for (const { feed: name, key } of pageKeys(href)) {
      if (!main) break;
      if (name === FEEDS.home) {
        domList(name, key, [...main.querySelectorAll("article")], article => readPost(article) as PostView | null, postKey);
        if (!tapped.has(FEEDS.stories)) {
          domList<StoryRing>(FEEDS.stories, undefined, [...main.querySelectorAll('div[role="button"][aria-label^="Story by "]')], readStory, storyKey, false);
        }
      } else if (name === FEEDS.post && key && !tapped.has(idOf(name, key))) {
        const article = [...main.querySelectorAll("article")].find(element => postRef(path)?.code === readPost(element)?.code) ?? (main.querySelectorAll("article").length === 1 ? main.querySelector("article") : null);
        const post = article ? readPost(article) : null;
        if (post && post.code === key) handle(name, key).set(post);
      } else if (name === FEEDS.comments) {
        domList<CommentView>(name, key, [...main.querySelectorAll("time")], readComment, commentKey);
      } else if (name === FEEDS.profile && key && !tapped.has(idOf(name, key))) {
        const header = main.querySelector("header");
        const value = header ? readProfile(header) : ownProfile(main, path.split("/")[1] ?? "");
        if (value && value.user.toLowerCase() === key) handle(name, key).set(value);
      } else if (name === FEEDS.grid) {
        domList<GridItem>(name, key, [...main.querySelectorAll(GRID)], readGridItem, gridItemKey);
      } else if (name === FEEDS.people) {
        domList<PersonRow>(name, key, [...main.querySelectorAll(AVATAR)], readPerson, personKey, false);
      } else if (name === FEEDS.messages) {
        domList(name, key, [...doc.querySelectorAll(MESSAGE)], readMessage, messageKey, false);
      } else if (name === FEEDS.thread && key) {
        const header = readThreadHeader(doc);
        if (header) handle(name, key).set(header);
      }
    }
    if (/^\/notifications\/?$/.test(path)) {
      domList(FEEDS.activity, undefined, [...doc.querySelectorAll("abbr[aria-label]")], readActivity, activityKey, false);
    }
    if (/^\/direct\/inbox\/?$/.test(path)) {
      domList(FEEDS.threads, undefined, [...doc.querySelectorAll(THREAD)], readThread, threadKey, false);
    }
    if (/^\/explore\/search\/?$/.test(path)) {
      const query = (doc.querySelector<HTMLInputElement>('input[placeholder="Search"]')?.value ?? "").trim();
      const key = normQuery(query);
      if (query && !tapped.has(idOf(FEEDS.search, key))) {
        const nav = navOf(doc);
        const people = [...doc.querySelectorAll(`a[href] ${AVATAR}`)].filter(avatar => !nav?.contains(avatar)).map(readPerson).filter((row): row is PersonRow => row !== null);
        const tags = [...doc.querySelectorAll('a[href^="/explore/tags/"]')].map(readTag).filter(row => row !== null);
        if (people.length || tags.length) handle(FEEDS.search, key).set({ query, people: people.slice(0, 50), tags: tags.slice(0, 30) } satisfies SearchValue);
      }
    }
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  let observer: MutationObserver | null = null;
  let lastHref = "";
  page.onDocument(doc => {
    // A new page: what an answer filled before stays its own; a page the DOM fills reads again.
    if (doc.location.href !== lastHref) lastHref = doc.location.href;
    const run = () => {
      timer = null;
      try { fromDom(doc); } catch (error) { console.warn("Instagram applet: could not read the page", error); }
    };
    run();
    observer?.disconnect();
    if (typeof MutationObserver === "function" && doc.body) {
      observer = new MutationObserver(() => {
        if (!timer) timer = setTimeout(run, DOM_MS);
      });
      observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-label", "src", "href"] });
    }
  });
}

/** The number of records a list feed keeps, by feed, for its declaration. */
export const MAX = { home: POSTS_MAX, rows: ROWS_MAX, mutations: MUTATIONS_MAX };
