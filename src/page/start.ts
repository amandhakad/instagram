/**
 * The page module's `start`: one tap copies Instagram's API and GraphQL answers as its page
 * receives them and publishes them as feeds (`src/shared/feeds.ts`); the page's DOM fills a feed
 * only for a page whose answer was not tapped (a server-rendered first page, or a shape the
 * normalizers do not know), and is the only source of the session and of Direct.
 *
 * Lists accumulate per feed and key, the DOM's first page and the tapped pages in one state: where
 * a page goes is decided by its content (`./lists.ts`), never by the clock. Each is capped.
 *
 * The DOM proves the account. A matching profile or story answer can add the numeric id.
 */
import { challenged, CHECK_DIALOGS } from "../shared/checkpoint.ts";
import { readBatch } from "hacklet/sdk/page";
import type { FeedHandle, NetResponse, PageRuntime } from "hacklet/sdk/page";
import { facebookImage, imageUrl, ORIGIN, type CommentView, type GridItem, type MessageView, type PersonRow, type StoryRing } from "../model.ts";
import {
  connections, connectionsRoot, directList, inboxScroller, accountOf, AVATAR, commentKey, GRID, listIndex, MESSAGE, navOf, ownProfile, postKey,
  readComment, readGridItem, readPerson, readPost, readProfile, readStory, readTag, readThread, readThreadHeader,
  storyKey, THREAD, threadKeys,
} from "../adapter/read.ts";
import {
  FEEDS, MESSAGES_MAX, MUTATIONS_MAX, POSTS_MAX, STORY_MEDIA_MAX, ROWS_MAX, gridKey, homeKey, normQuery, pageKeys, peopleKey, profileKey, previewSlot,
  type Badges, type CountSource, type GridSection, type Mutation, type SearchValue, type SessionValue,
} from "../shared/feeds.ts";
import {
  PATTERNS, activityOf, collectMedia, commentsOf, embeddedAnswer, endpointOf, friendshipsOf, graphqlRoots, gridItemOf, hasMore, isCommentsRoot, mediaOfNode,
  nodesOf, parseBody, peopleOf, postOf, profileIn, profileMedia, publicPreview, reelsOf, searchOf, storiesOf, commentLikeRoot, commentLikeOfPath, isSendPath, isSendRoot, writeOfGraphql, writeOfPath, writeOk, type Friendship,
} from "./normalize.ts";
import { answer, resetExpected, noteCommentLike, noteRoots, noteSend } from "./mutations.ts";
import { countsOfAnswer, joinBadges, navBadges, NO_BADGES } from "./badges.ts";
import { joined, setCommentRows, setFeedOrder, settle, wayOf, type ListState, type Row, type Way } from "./lists.ts";
import { quietMotion, quietVideos } from "./quiet.ts";
import { emptyVariant, exploreReady, EXPLORE_TILES, pastHomeStep } from "../adapter/pages.ts";

/** The DOM is read again this long after it last changed. */
const DOM_MS = 400;
/** ... this soon while the page's list has nothing yet, so the first rows show at once. */
const DOM_FIRST_MS = 50;
/** ... and only this often once Instagram's answers fill every list the page shows. */
const DOM_SLOW_MS = 2000;
/** The fast pace lasts at most this long after a page (or a same-document navigation) started. */
const FIRST_WINDOW_MS = 10_000;
/** Value records the DOM set, as JSON, so an unchanged one is not set again. */
const DOM_VALUES_MAX = 100;
const BYTES_MAX = 180_000;
/** The lists the page module keeps, by feed and key; the oldest go first. */
const LISTS_MAX = 48;
/** Query parameters that mark a request for a list's next page. */
const CURSORS = ["max_id", "after", "next_max_id", "page", "min_id"];

let me: string | null = null;
let meId: string | null = null;
/** The username of each user id seen, so a followers answer finds its profile. */
const users = new Map<string, string>();
/** The shortcode of each media id seen, so a comments answer finds its post. */
const codes = new Map<string, string>();
const remember = <K, V>(map: Map<K, V>, key: K, value: V) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > 2000) map.delete(map.keys().next().value!);
};

export function startPage(page: PageRuntime, readReels: ReturnType<typeof import("./reels.ts").startReels>) {
  // Not `media`: Instagram's player fetches a cancelled video segment again at once, without end,
  // which kept a core busy in the app and one in the page while the applet sat idle.
  page.net.block({ types: ["image", "font"] });
  // Nor do its videos play for nobody: they stop unless the person started them on the website.
  quietVideos(page.document);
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

  /** The list state of a feed and key, newest used last; `tapped` follows its trim. */
  const stateOf = (id: string): ListState => {
    const state = lists.get(id) ?? { rows: [], complete: undefined };
    lists.delete(id);
    lists.set(id, state);
    while (lists.size > LISTS_MAX) {
      const oldest = lists.keys().next().value!;
      lists.delete(oldest);
      tapped.delete(oldest);
    }
    return state;
  };
  /**
   * Joins a page of rows into a list and publishes it, trimmed to `max` rows and the byte cap. The
   * way is the page's content's (`wayOf`) unless given; `cursor` says the request asked for a next
   * page. The DOM's rows (`fromDom`) join the same state without marking the list tapped.
   */
  const merge = (name: string, key: string | undefined, rows: Row[], options: { way?: Way; cursor?: boolean; complete?: boolean; max: number; dom?: boolean }) => {
    const id = idOf(name, key);
    if (!options.dom) tapped.add(id);
    const state = stateOf(id);
    const way = options.way ?? wayOf(state.rows, rows, options.cursor);
    const sliding = name === FEEDS.home || name === FEEDS.grid;
    if (sliding && way !== "append") state.retired = undefined;
    if (sliding && state.retired) rows = rows.filter(row => !state.retired!.has(row.key));
    const previous = state.rows.at(-1)?.key;
    state.rows = joined(state.rows, rows, way);
    if (sliding && way === "append" && rows.length && state.rows.at(-1)?.key !== previous) state.complete = false;
    if (options.complete !== undefined) state.complete = options.complete;
    // Published only when a row, the order or `complete` changed: each publish wakes the app.
    const tail = way === "append" && (name === FEEDS.home || name === FEEDS.grid || name === FEEDS.comments || name === FEEDS.people || name === FEEDS.threads);
    // Retain compact targeting keys even when carousel URLs fill the wire budget.
    const order = name === FEEDS.home ? state.rows.slice(-POSTS_MAX).map(row => row.key) : [];
    const beforeTrim = state.rows;
    const count = beforeTrim.length;
    if (!settle(state, options.max, BYTES_MAX, tail)) return;
    // Drop whole grid rows to keep the columns of the remaining tiles stable.
    const partial = (count - state.rows.length) % 3;
    if (tail && name === FEEDS.grid && partial && state.rows.length > 3) {
      state.rows.splice(0, 3 - partial);
      settle(state, options.max, BYTES_MAX, true);
    }
    if (sliding && tail && count > state.rows.length) {
      const retired = state.retired ??= new Set();
      for (const row of beforeTrim.slice(0, count - state.rows.length)) retired.add(row.key);
      while (retired.size > 450) retired.delete(retired.values().next().value!);
    }
    if (name === FEEDS.home) {
      const first = state.rows[0];
      // A large carousel batch can consume the entire byte window. Identify the preceding row.
      if (tail && previous && first && !state.rows.some(row => row.key === previous)) {
        state.rows[0] = { ...first, value: { ...first.value as object, continues: previous } };
        settle(state, options.max, BYTES_MAX + 256, true);
      }
      setFeedOrder(order);
    }
    // Hold one or two unfinished cells in the page window. Publish the
    // complete last row as soon as it fills or Instagram reports the end.
    const spare = name === FEEDS.grid && tail && state.retired && !state.complete ? state.rows.length % 3 : 0;
    if (name === FEEDS.comments && key) setCommentRows(page.document, key, state.rows);
    handle(name, key).publish(spare ? state.rows.slice(0, -spare) : state.rows,
      state.complete === undefined ? {} : { complete: state.complete });
  };
  const cursorIn = (params?: URLSearchParams) => Boolean(params && CURSORS.some(name => params.get(name)));
  const set = (name: string, key: string | undefined, value: unknown) => {
    tapped.add(idOf(name, key));
    handle(name, key).set(value);
  };

  // ---- What each answer fills -----------------------------------------------------------------

  const keysHere = () => pageKeys(page.location.href);
  const keyHere = (feed: string) => keysHere().find(entry => entry.feed === feed)?.key;

  const posts = (items: unknown[], name: string, key: string, cursor: boolean, complete?: boolean, embedded = false) => {
    const rows: Row[] = [];
    for (const item of items) {
      const post = postOf(item);
      if (!post) continue;
      if (post.id) remember(codes, post.id, post.code);
      // The carousel reads media first. Do not send its image URLs twice.
      if (post.media?.length) {
        post.images = [];
        if (post.poster === post.media[0].src) post.poster = null;
      }
      rows.push({ key: post.code, value: embedded && !rows.length ? { ...post, embedded: true } : post });
    }
    if (rows.length) {
      const kept = lists.get(idOf(name, key))?.rows;
      // A cached answer may repeat the entire first page before its new
      // rows. Treat growth after a known tail as an append even at the cap.
      const tail = kept?.at(-1)?.key;
      const at = tail ? rows.findIndex(row => row.key === tail) : -1;
      const extendsTail = at >= 0 && rows.slice(at + 1).some(row => !kept?.some(old => old.key === row.key));
      merge(name, key, rows, { cursor: cursor || extendsTail, complete, max: POSTS_MAX });
    } else if (complete && cursor && !items.length && lists.get(idOf(name, key))?.rows.length) {
      merge(name, key, [], { way: "append", complete, max: POSTS_MAX });
    }
    return rows.length;
  };
  const grid = (items: unknown[], key: string, cursor: boolean, complete?: boolean) => {
    if (key === "explore" && keyHere(FEEDS.grid) !== key) return 0;
    const rows = items.map(gridItemOf).filter((item): item is GridItem => item !== null).map(item => ({ key: item.code, value: item }));
    if (rows.length) merge(FEEDS.grid, key, rows, { cursor, complete, max: ROWS_MAX });
    // An empty final continuation releases any partial row held by the previous window.
    else if (cursor && complete && !items.length && lists.get(idOf(FEEDS.grid, key))?.rows.length) {
      merge(FEEDS.grid, key, [], { way: "append", complete, max: ROWS_MAX });
    }
    // A first page that says there is nothing clears what an earlier answer left.
    else if (!cursor && complete === true) merge(FEEDS.grid, key, [], { way: "replace", complete, max: ROWS_MAX });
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
  const people = (json: unknown, userId: string | null, which: "followers" | "following", params?: URLSearchParams) => {
    const found = peopleOf(json, me);
    if (params?.get("query") || params?.get("search_surface") || !found.people.length && found.more !== false) return;
    for (const person of found.people) if (person.id) remember(users, person.id, person.user);
    const here = keyHere(FEEDS.people);
    const owner = userId ? users.get(userId) : null;
    const key = owner ? peopleKey(which, owner) : here;
    if (!key?.startsWith(which + ":")) return;
    const subject = key.split(":")[1];
    const members = found.people.filter(person => person.user.toLowerCase() !== subject);
    if (!members.length && found.people.length) return;
    // During a tab switch the DOM can still contain the other tab's rows.
    const first = !tapped.has(idOf(FEEDS.people, key)) || (params && !cursorIn(params));
    merge(FEEDS.people, key, members.map(person => ({ key: person.user.toLowerCase(), value: person })), {
      way: first ? "replace" : undefined, cursor: cursorIn(params), complete: found.more === null ? undefined : !found.more, max: ROWS_MAX,
    });
  };
  /** `show_many`: the button of each person row of the people list shown. */
  const statuses = (map: Map<string, Friendship>) => {
    const key = keyHere(FEEDS.people);
    const state = key ? lists.get(idOf(FEEDS.people, key)) : undefined;
    if (!key || !state) return;
    const rows = state.rows.map(row => {
      const person = row.value as PersonRow;
      const status = person.id ? map.get(person.id) : undefined;
      if (!status || isMe(person)) return row;
      const button = status.following ? "Following" : status.requested ? "Requested" : status.followsMe ? "Follow Back" : "Follow";
      return { key: row.key, value: { ...person, button } };
    });
    merge(FEEDS.people, key, rows, { way: "replace", complete: state.complete, max: ROWS_MAX });
  };
  /** The profile answers kept, so a later known `me` can mark the applet's own again. */
  const profileAnswers = new Map<string, unknown>();
  const profile = (json: unknown) => {
    const header = profileIn(json, me, meId);
    if (!header) return false;
    if (header.id) remember(users, header.id, header.user);
    remember(profileAnswers, header.user.toLowerCase(), json);
    if (profileAnswers.size > 20) profileAnswers.delete(profileAnswers.keys().next().value!);
    set(FEEDS.profile, profileKey(header.user), header);
    if (header.id && header.user.toLowerCase() === me) noteId(header.id);
    // `web_profile_info` carries the first page of the profile's posts.
    const media = profileMedia(json);
    if (keyHere(FEEDS.profile) === profileKey(header.user)) {
      const preview = publicPreview(json, header, media.items);
      // UTF-8 fits in three bytes per UTF-16 code unit, including surrogate pairs.
      set(FEEDS.preview, previewSlot(header.user), preview && JSON.stringify(preview).length <= 55_000 ? preview : { cleared: true });
    }
    if (media.items.length) grid(media.items, gridKey({ user: header.user, section: "posts" }), false, media.more === false ? true : undefined);
    return true;
  };
  const write = (found: { action: Mutation["action"]; on: boolean; id: string | null }, response: NetResponse, json: unknown) => {
    const record: Mutation = { ...found, ok: writeOk(response.status, json), status: response.status, at: Date.now() };
    if (found.action === "follow" && found.on) {
      const requested = (value: unknown) => (value as { friendship_status?: { outgoing_request?: boolean } } | null)?.friendship_status?.outgoing_request === true;
      if (requested(json) || Object.values(graphqlRoots(json)).some(requested)) record.requested = true;
    }
    answer(record);
    handle(FEEDS.mutations).publish([{ key: `${record.at}-${Math.random().toString(36).slice(2, 7)}`, value: record }], { replace: false });
  };

  /** The unread counts (decision-0015): published only when they change. */
  let badges: Badges = NO_BADGES;
  const counts = (next: Partial<Badges>, from: CountSource) => {
    const joined = joinBadges(badges, next, from);
    if (joined === badges) return;
    badges = joined;
    handle(FEEDS.badges).set(badges);
  };

  function v1(path: string, params: URLSearchParams, response: NetResponse, json: unknown) {
    const writeFound = writeOfPath(path);
    if (writeFound && response.method !== "GET") return write(writeFound, response, json);
    const liked = response.method !== "GET" ? commentLikeOfPath(path) : null;
    if (liked) return noteCommentLike({ ...liked, ok: writeOk(response.status, json), at: Date.now() });
    if (response.method !== "GET" && isSendPath(path)) return noteSend(writeOk(response.status, json));
    if (response.status !== 200 || json === null) return;
    const counted = countsOfAnswer(path, json, meId);
    if (counted) counts(counted, "api");
    let match: RegExpExecArray | null;
    if (path === "/feed/timeline/") {
      const items = (Array.isArray((json as { feed_items?: unknown[] }).feed_items) ? (json as { feed_items: unknown[] }).feed_items : nodesOf(json));
      return void posts(items, FEEDS.home, homeKey(new URL(page.location.href).searchParams.get("variant")), cursorIn(params), hasMore(json) === false ? true : undefined);
    }
    if (path === "/feed/reels_tray/") return void (stories(json), reels(json));
    if (path.startsWith("/feed/reels_media") || /^\/highlights\/[^/]+\/highlights_tray\/$/.test(path) || path.startsWith("/feed/user/") && path.endsWith("/story/")) return void reels(json);
    if ((match = /^\/media\/(\d+)\/info\/$/.exec(path))) return single(nodesOf(json));
    if ((match = /^\/media\/(\d+)\/comments\/$/.exec(path))) return comments(json, match[1], params);
    if (path === "/users/web_profile_info/") return void profile(json);
    if ((match = /^\/feed\/user\/([^/]+)\/(?:username\/)?$/.exec(path))) {
      const owner = users.get(match[1]) ?? (/^\d+$/.test(match[1]) ? null : match[1]);
      const key = sectionHere("posts", owner ?? undefined);
      return void (key && grid(nodesOf(json), key, cursorIn(params), hasMore(json) === false ? true : undefined));
    }
    if (path === "/feed/saved/posts/" || path.startsWith("/feed/collection/")) {
      const key = sectionHere("saved") ?? (me ? gridKey({ user: me, section: "saved" }) : null);
      return void (key && grid(nodesOf(json).map(item => mediaOfNode(item) ?? item), key, cursorIn(params), hasMore(json) === false ? true : undefined));
    }
    if ((match = /^\/usertags\/(\d+)\/feed\/$/.exec(path))) {
      const key = sectionHere("tagged");
      return void (key && grid(nodesOf(json), key, cursorIn(params), hasMore(json) === false ? true : undefined));
    }
    if (path.startsWith("/clips/user/")) {
      const key = sectionHere("reels");
      return void (key && grid(nodesOf(json).map(item => mediaOfNode(item) ?? item), key, cursorIn(params)));
    }
    if (path.startsWith("/discover/web/explore_grid/") || path.startsWith("/discover/topical_explore/")) {
      return void grid(collectMedia(json), gridKey({ explore: true }), cursorIn(params));
    }
    if (path.startsWith("/fbsearch/web/top_serp/") || path.startsWith("/fbsearch/serp/")) {
      const query = params.get("query") ?? params.get("q");
      if (query) grid(collectMedia(json), query.startsWith("#") ? gridKey({ tag: query }) : gridKey({ query }), cursorIn(params));
      return;
    }
    if (path.startsWith("/tags/")) {
      const tag = params.get("tag_name") ?? /^\/tags\/([^/]+)\//.exec(path)?.[1];
      if (tag && tag !== "web_info") grid(collectMedia(json), gridKey({ tag: decodeURIComponent(tag) }), cursorIn(params));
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

  function graphql(response: NetResponse, json: unknown, embedded = false) {
    const roots = graphqlRoots(json);
    const names = Object.keys(roots);
    const heart = response.method !== "GET" && commentLikeRoot(roots);
    if (heart) return noteCommentLike({ ...heart, ok: !heart.refused && writeOk(response.status, json), at: Date.now() });
    const writeFound = writeOfGraphql(roots);
    if (writeFound) return write(writeFound, response, json);
    if (response.method !== "GET" && names.some(isSendRoot)) return noteSend(writeOk(response.status, json));
    if (response.status !== 200 || !names.length) {
      if (response.method !== "GET") noteRoots(names);
      return;
    }
    let used = false;
    for (const name of names) {
      const root = roots[name];
      if (name === "xdt_api__v1__feed__timeline__connection") {
        used = true;
        posts(nodesOf(root), FEEDS.home, homeKey(new URL(page.location.href).searchParams.get("variant")), false, hasMore(root) === false ? true : undefined, embedded);
      } else if (name === "xdt_api__v1__feed__reels_tray") {
        used = true;
        stories(root);
        reels(root);
      } else if (/reels_media|highlight|__story/.test(name)) {
        used = true;
        reels(root);
      } else if (/^xdt_api__v1__media__shortcode__web_info$|^xdt_api__v1__media__.*__info$/.test(name)) {
        used = true;
        single(nodesOf(root));
      } else if (isCommentsRoot(name)) {
        used = true;
        comments(json, null);
      } else if (name === "xdt_api__v1__feed__user_timeline_graphql_connection") {
        used = true;
        // Keyed by the profile shown only: the first post's author may be a collaborator.
        const key = sectionHere("posts");
        if (key) grid(nodesOf(root), key, false, hasMore(root) === false ? true : undefined);
      } else if (/clips__user/.test(name)) {
        used = true;
        const key = sectionHere("reels");
        if (key) grid(nodesOf(root).map(node => mediaOfNode(node) ?? node), key, false, hasMore(root) === false ? true : undefined);
      } else if (/usertags/.test(name)) {
        used = true;
        const key = sectionHere("tagged");
        if (key) grid(nodesOf(root), key, false, hasMore(root) === false ? true : undefined);
      } else if (/saved/.test(name)) {
        used = true;
        const key = sectionHere("saved") ?? (me ? gridKey({ user: me, section: "saved" }) : null);
        if (key) grid(nodesOf(root).map(node => mediaOfNode(node) ?? node), key, false, hasMore(root) === false ? true : undefined);
      } else if (/topsearch/.test(name)) {
        used = true;
        const query = (page.document.querySelector<HTMLInputElement>('input[placeholder="Search"]')?.value ?? "").trim();
        if (query) set(FEEDS.search, normQuery(query), { query, ...searchOf(json, me) } satisfies SearchValue);
      } else if (/friendships.*(followers|following)/.test(name)) {
        used = true;
        if (!/suggest|recommend/.test(name)) people(root, null, name.includes("followers") ? "followers" : "following");
      } else if (/news__inbox|activity_feed|notifications/.test(name)) {
        used = true;
        activity(json);
      } else if (name === "user") {
        used = profile(json) || used;
      }
    }
    if (used) return;
    if (response.method !== "GET") noteRoots(names);
    // Explore and keyword pages read answers whose names vary: their media, wherever they are.
    const here = keysHere().find(entry => entry.feed === FEEDS.grid && (entry.key === "explore" || entry.key?.startsWith("q:") || entry.key?.startsWith("tag:")));
    if (here?.key === "explore") {
      // A late profile answer can arrive after the URL has switched back.
      for (const name of names) if (/explore|discover/i.test(name)) grid(collectMedia(roots[name]), here.key, false);
    } else if (here?.key) grid(collectMedia(json), here.key, false);
  }

  let storiesAnswer: unknown = null;
  function stories(json: unknown) {
    const rings = storiesOf(json, me, meId, noteId);
    if (!rings.length) return;
    storiesAnswer = json;
    merge(FEEDS.stories, undefined, rings.map(ring => ({ key: ring.user, value: ring })), { way: "replace", max: ROWS_MAX });
  }
  /** Stories with their items, for the native viewer (decision-0020). */
  function reels(json: unknown) {
    const found = reelsOf(json);
    if (found.length) merge(FEEDS.storyMedia, undefined, found.map(reel => ({ key: reel.key, value: reel })), { way: "top", max: STORY_MEDIA_MAX });
  }
  function comments(json: unknown, mediaId: string | null, params?: URLSearchParams) {
    const found = commentsOf(json);
    const code = (mediaId ?? found.mediaId) ? codes.get((mediaId ?? found.mediaId)!) : undefined;
    const key = code ?? keyHere(FEEDS.comments);
    if (key && found.count !== null && found.count >= 0) set(FEEDS.commentCount, key, found.count);
    if (!key || (!found.comments.length && found.more !== false)) return;
    merge(FEEDS.comments, key, found.comments.map(row => ({ key: row.id, value: row })), {
      cursor: cursorIn(params), complete: found.more === null ? undefined : !found.more, max: ROWS_MAX,
    });
  }
  function activity(json: unknown) {
    const rows = activityOf(json);
    if (rows.length) merge(FEEDS.activity, undefined, rows.map(row => ({ key: row.id, value: row })), { way: "replace", max: ROWS_MAX });
  }

  // ---- The applet's own account --------------------------------------------------------------

  const isMe = (person: { id?: string | null; user: string }) =>
    (meId !== null && person.id === meId) || (me !== null && person.user.toLowerCase() === me.toLowerCase());
  /**
   * Sets the applet's own username and marks it again wherever it was published before it was
   * known: the profiles and the stories tray from their answers, and the people rows' buttons.
   */
  function identify(user: string | null) {
    if (user === me) return;
    if (me !== null) switchAccount();
    me = user;
    for (const json of [...profileAnswers.values()]) profile(json);
    if (storiesAnswer !== null) stories(storiesAnswer);
    for (const [id, state] of lists) {
      if (!id.startsWith(`${FEEDS.people}\u0000`)) continue;
      const key = id.slice(FEEDS.people.length + 1);
      const rows = state.rows.map(row => (isMe(row.value as PersonRow) ? { key: row.key, value: { ...(row.value as PersonRow), button: null } } : row));
      merge(FEEDS.people, key, rows, { way: "replace", complete: state.complete, max: ROWS_MAX, dom: !tapped.has(id) });
    }
  }
  /** Another account (or none): nothing kept for the one before is shown as this one's. */
  function switchAccount() {
    meId = null;
    resetExpected();
    setFeedOrder([]);
    setCommentRows(page.document, "", []);
    users.clear();
    codes.clear();
    lists.clear();
    tapped.clear();
    profileAnswers.clear();
    domValues.clear();
    storiesAnswer = null;
    badges = NO_BADGES;
    handle(FEEDS.badges).set(badges);
  }

  function noteId(id: string) {
    if (meId !== null) return;
    meId = id;
    wakeDom();
  }

  page.net.tap(PATTERNS, response => {
    const endpoint = endpointOf(response.url);
    if (!endpoint) return;
    const json = response.body ? parseBody(response.body) : null;
    try { readReels(response, endpoint, json); }
    catch { console.warn("Instagram applet: could not read a reels answer"); }
    try {
      if (endpoint.api === "v1") v1(endpoint.path, endpoint.params, response, json);
      else graphql(response, json);
    } catch {
      console.warn("ANSWER_READ_FAILED");
    }
  });

  // ---- The page's DOM -------------------------------------------------------------------------

  let session: string | null = null;
  /** The JSON of each value the DOM set last, by feed and key. */
  const domValues = new Map<string, string>();
  const setFromDom = (name: string, key: string | undefined, value: unknown) => {
    const id = idOf(name, key);
    const text = JSON.stringify(value);
    if (domValues.get(id) === text) return;
    domValues.delete(id);
    domValues.set(id, text);
    if (domValues.size > DOM_VALUES_MAX) domValues.delete(domValues.keys().next().value!);
    handle(name, key).set(value);
  };
  /** Feeds and keys the DOM or an answer gave rows or a value. */
  const filled = (name: string, key?: string) => {
    const id = idOf(name, key);
    return tapped.has(id) || domValues.has(id) || (lists.get(id)?.rows.length ?? 0) > 0;
  };
  /**
   * How soon the DOM is read after it changed: at once while a list the page shows has nothing yet,
   * slowly once Instagram's answers fill all of them (the DOM then gives only the session and the
   * badges), and every `DOM_MS` otherwise. Direct, Notifications and Search are read from the DOM.
   */
  let pageAt = 0;
  const paceOf = (doc: Document) => {
    const early = Date.now() - pageAt < FIRST_WINDOW_MS;
    if (session === null) return early ? DOM_FIRST_MS : DOM_MS;
    const path = doc.location.pathname;
    if (!early && (path === "/direct/inbox/" && filled(FEEDS.threads) ||
        path === "/" && filled(FEEDS.home, keyHere(FEEDS.home)) ||
        path === "/explore/" && filled(FEEDS.grid, "explore"))) return DOM_SLOW_MS;
    if (/^\/(direct|notifications|explore\/search\/?$)/.test(path)) return DOM_MS;
    const keys: { feed: string; key?: string }[] = pageKeys(doc.location.href).filter(entry => entry.feed !== FEEDS.thread);
    if (path === "/") keys.push({ feed: FEEDS.stories });
    if (keys.some(entry => !filled(entry.feed, entry.key))) return early ? DOM_FIRST_MS : DOM_MS;
    return keys.every(entry => tapped.has(idOf(entry.feed, entry.key))) ? DOM_SLOW_MS : DOM_MS;
  };
  /** The page's navigation bar, watched on its own for its badges: they change rarely, in text. */
  let navNode: Element | null = null;
  let navObserver: MutationObserver | null = null;
  let navDirty = true;
  let wakeDom: () => void = () => {};
  const watchNav = (doc: Document) => {
    if (navNode?.isConnected) return;
    const nav = navOf(doc);
    if (nav === navNode) return;
    navObserver?.disconnect();
    navObserver = null;
    navNode = nav;
    navDirty = true;
    if (!nav || nav === doc.body || nav === doc.documentElement || typeof MutationObserver !== "function") return;
    navObserver = new MutationObserver(changes => {
      if (!nav.isConnected || changes.some(change => nav.contains(change.target))) {
        navDirty = true;
        wakeDom();
      }
    });
    navObserver.observe(nav, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-label"] });
    for (let parent = nav.parentElement; parent; parent = parent.parentElement) {
      navObserver.observe(parent, { childList: true });
    }
  };
  let blocked: boolean | undefined;
  const fromDom = (doc: Document) => {
    if (challenged(doc)) {
      if (!blocked) handle("checkpoint").set(true);
      blocked = true;
      return;
    }
    const account = accountOf(doc);
    if (account !== null) {
      identify(account === false ? null : account.user.toLowerCase());
      const value: SessionValue = account === false ? false : { ...account, id: meId ?? undefined };
      const text = JSON.stringify(value);
      if (text !== session) {
        session = text;
        handle(FEEDS.session).set(value);
      }
    }
    // The numbers on the page's own Direct and Notifications badges, signed in only, read again
    // only when the navigation bar changed (or could not be found to watch).
    if (account) {
      if (blocked !== false) handle("checkpoint").set(false);
      blocked = false;
      watchNav(doc);
      if (navDirty || !navNode) {
        navDirty = false;
        counts(navBadges(doc), "dom");
      }
    }
    const href = doc.location.href;
    const path = doc.location.pathname;
    const follows = /\/(followers|following)\/?$/.test(path);
    const main = follows ? connectionsRoot(doc) : doc.querySelector("main");
    const index = listIndex(doc, main);
    /**
     * A list the page shows and no answer filled: its rows join the list's state, merged in place
     * (the DOM keeps what Instagram took off its page) or as the whole list, so a tapped page that
     * comes later joins them rather than replacing them. `"span"` joins a read of a chat beside the
     * messages it knows.
     */
    const domList = <T>(name: string, key: string | undefined, elements: () => Iterable<Element>, read: (element: Element) => T | null, keyOf: (element: Element) => string, merging: boolean | "span" = true, complete?: boolean) => {
      // Before any query: a list an answer filled is the answer's.
      if (tapped.has(idOf(name, key))) return;
      const rows: Row[] = [];
      const seen = new Set<string>();
      for (const element of elements()) {
        const value = read(element);
        const rowKey = keyOf(element);
        if (value === null || seen.has(rowKey)) continue;
        seen.add(rowKey);
        rows.push({ key: rowKey, value });
      }
      if (!rows.length) return;
      const kept = lists.get(idOf(name, key))?.rows;
      if (kept?.length && (name === FEEDS.grid || name === FEEDS.home)) {
        // Ignore DOM rows above the kept window. They must not cycle back to its tail.
        const head = rows.findIndex(row => row.key === kept[0].key);
        if (head > 0) rows.splice(0, head);
      }
      const way: Way = !kept?.length ? "replace" : merging === "span" ? "span" : merging ? "append" : "replace";
      const max = name === FEEDS.home ? POSTS_MAX : name === FEEDS.messages ? MESSAGES_MAX : ROWS_MAX;
      merge(name, key, rows, { way, max, dom: true, complete });
    };
    for (const { feed: name, key } of pageKeys(href)) {
      // A chat's page draws no `main`: its messages and header are read from the whole document.
      // Instagram mounts only the messages near its view, so each read joins the rows it shows
      // beside the messages already known, and the messages it took off its page stay. The cap keeps the oldest rows: past it, a read of
      // the newest messages no longer overlaps and replaces the list. A message read without layout
      // keeps the side an earlier read found.
      if (name === FEEDS.messages) {
        const messages = index.messages();
        const sides = new Map((lists.get(idOf(name, key))?.rows ?? []).map(row => [row.key, (row.value as MessageView).mine]));
        const read = (row: Element) => {
          const message = messages.read(row);
          return message?.mine === null ? { ...message, mine: sides.get(message.id) ?? null } : message;
        };
        domList(name, key, () => messages.rows, read, messages.key, "span");
        continue;
      }
      if (name === FEEDS.thread) {
        const header = key ? readThreadHeader(doc) : null;
        if (key && header) setFromDom(name, key, header);
        continue;
      }
      if (!main) break;
      if (name === FEEDS.home) {
        // An embedded first page does not guarantee a tap for every later page.
        // Admit only new articles following the last mounted overlap. Never replace a richer answer.
        const existing = lists.get(idOf(name, key));
        if (existing?.rows.length && tapped.has(idOf(name, key)) && !existing.complete) {
          const articles = [...main.querySelectorAll("article")];
          // Feed answers and mounted profile images may carry different signed variants.
          const byCode = new Map(existing.rows.map(row => [row.key, row.value as import("../model.ts").PostView]));
          const variants: Row[] = [];
          for (const article of articles) {
            const post = byCode.get(postKey(article));
            if (!post || (post.alternateAvatar && !facebookImage(post.alternateAvatar))) continue;
            const image = article.querySelector<HTMLImageElement>(AVATAR);
            if (image?.alt.toLowerCase() !== post.user.toLowerCase() + "'s profile picture") continue;
            const src = imageUrl(image.currentSrc || image.src);
            if (src && src !== post.avatar && (!post.alternateAvatar || !facebookImage(src))) {
              variants.push({ key: post.code, value: { ...post, alternateAvatar: src } });
            }
          }
          if (variants.length) merge(name, key, variants, { way: "append", max: POSTS_MAX, dom: true });
          const kept = new Set(byCode.keys());
          let at = articles.length - 1;
          while (at >= 0 && !kept.has(postKey(articles[at]))) at--;
          if (at + 1 < articles.length && (at >= 0 || pastHomeStep(doc))) {
            const extra = articles.slice(at + 1).flatMap(article => {
              if (article.querySelector('[aria-label="Sponsored"]') || /\bSponsored\b/.test(article.textContent ?? "")) return [];
              const post = readPost(article);
              if (!post || kept.has(post.code) || existing.retired?.has(post.code)) return [];
              return [{ key: post.code, value: post }];
            });
            if (extra.length) merge(name, key, extra, { way: "append", max: POSTS_MAX, dom: true });
          }
        } else domList(name, key, () => main.querySelectorAll("article"), readPost, postKey);
        // Following or Favorites with nothing in it: Instagram draws its empty-state heading and no
        // post (as `feedReady` reads it). The empty list is published, once, so the screen says so
        // instead of loading for good.
        if (key && !tapped.has(idOf(name, key)) && !lists.get(idOf(name, key))?.rows.length && emptyVariant(doc, main)) {
          merge(name, key, [], { way: "replace", max: POSTS_MAX, dom: true, complete: true });
        }
        if (!tapped.has(FEEDS.stories)) {
          domList<StoryRing>(FEEDS.stories, undefined, () => main.querySelectorAll('div[role="button"][aria-label^="Story by "]'), readStory, storyKey, false);
        }
      } else if (name === FEEDS.post && key && !tapped.has(idOf(name, key))) {
        const post = [...main.querySelectorAll("article")].map(readPost).find(item => item?.code === key);
        if (post && post.code === key) setFromDom(name, key, post);
      } else if (name === FEEDS.comments) {
        if (key && /\/comments\/?$/.test(path)) {
          const first = main.querySelector("time");
          const caption = first && readComment(first);
          if (caption?.readOnly && caption.parts.length) setFromDom("caption", key, caption);
        }
        domList<CommentView>(name, key, () => main.querySelectorAll("time"), readComment, commentKey);
      } else if (name === FEEDS.profile && key) {
        const highlights = [...main.querySelectorAll('a[href^="/stories/highlights/"]')].slice(0, 40).flatMap(link => {
          const id = /^\/stories\/highlights\/(\d{1,30})\/?$/.exec(link.getAttribute("href") ?? "")?.[1];
          return id ? [{ id, label: link.textContent?.trim().slice(0, 60) || "Highlight", image: imageUrl(link.querySelector("img")?.getAttribute("src")) }] : [];
        });
        const href = [...main.querySelectorAll("a[href]")].find(link => link.textContent?.trim() === "View archive")?.getAttribute("href");
        const archive = href && /^\/[a-z0-9_/]+$/i.test(href) && href.includes("archive") ? ORIGIN + href : undefined;
        setFromDom("profile.links", key, { highlights, archive });
        if (tapped.has(idOf(name, key))) continue;
        const header = main.querySelector("header");
        const value = header ? readProfile(header) : ownProfile(main, path.split("/")[1] ?? "");
        if (value && value.user.toLowerCase() === key) setFromDom(name, key, value);
      } else if (name === FEEDS.grid) {
        if (tapped.has(idOf(name, key))) continue;
        if (key === "explore" && !exploreReady(doc)) continue;
        const keys = index.grid();
        domList<GridItem>(name, key, () => main.querySelectorAll(key === "explore" ? EXPLORE_TILES : GRID), readGridItem, link => keys.get(link)!);
      } else if (name === FEEDS.people) {
        const input = main.querySelector<HTMLInputElement>('input[aria-label="Search input"]');
        if (key) setFromDom("people.search", key, !!input);
        const id = idOf(name, key);
        if (!input?.value.trim() && tapped.has(id) && lists.get(id)?.rows.length) continue;
        const { rows: results, suggested } = connections(main);
        if (input?.value.trim() && key) {
          const query = normQuery(input.value);
          if (results.length || suggested || /No results|No users/i.test(main.textContent ?? "")) {
            merge("people.results", key + ":" + query, results.map(value => ({ key: value.user, value })), { way: "replace", max: ROWS_MAX, dom: true, complete: true });
          }
          continue;
        }
        const owner = path.split("/")[1]?.toLowerCase();
        const rows = results.filter(row => row.user.toLowerCase() !== owner);
        if (rows.length) {
          merge(name, key, rows.map(value => ({ key: value.user.toLowerCase(), value })), { way: "replace", max: ROWS_MAX, dom: true, complete: suggested });
        } else if (/No (followers|users)|isn't following anyone/i.test(main.textContent ?? "")) {
          merge(name, key, [], { way: "replace", max: ROWS_MAX, dom: true, complete: true });
        }
      }
    }
    if (/^\/(notifications|accounts\/activity)\/?$/.test(path)) {
      if (main || !tapped.has(FEEDS.activity)) {
        const activity = index.activity();
        const rows = activity.rows.flatMap(anchor => {
          const value = activity.read(anchor);
          return value?.parts.length ? [{ key: value.id, value }] : [];
        });
        if (rows.length) merge(FEEDS.activity, undefined, rows, { way: "replace", dom: true, max: ROWS_MAX });
      }
    }
    if (/^\/direct\/(inbox|requests)\/?$/.test(path)) {
      const requests = path.includes("/requests");
      const name = requests ? "requests" : FEEDS.threads;
      const { rows, empty } = directList(doc, requests);
      const last = rows.at(-1);
      if (empty) {
        merge(name, undefined, [], { way: "replace", max: ROWS_MAX, complete: true, dom: true });
      } else if (last) {
        const keys = threadKeys(rows);
        const box = inboxScroller(doc, last);
        const fits = !!box && box.clientHeight > 0 && box.scrollHeight <= box.clientHeight + 1 &&
          last.getBoundingClientRect().height > 0 && !box.querySelector('[role="progressbar"], [aria-busy="true"], [aria-label="Loading"]');
        domList(name, undefined, () => rows, readThread, row => keys.get(row)!, !requests, fits);
      }
    }
    if (/^\/explore\/search\/?$/.test(path)) {
      const query = (doc.querySelector<HTMLInputElement>('input[placeholder="Search"]')?.value ?? "").trim();
      const key = normQuery(query);
      // Only Instagram's labelled list can supply history. Never record what the person types.
      if (!query && account) {
        const region = doc.querySelector('input[placeholder="Search"]')?.closest('main, [role="dialog"]');
        const heading = [...region?.querySelectorAll("h2,h3,h4,[role=heading]") ?? []]
          .find(element => /^Recent( searches)?$/i.test(element.textContent?.trim() ?? ""));
        const list = heading?.closest("section") ?? heading?.parentElement?.nextElementSibling;
        const people = new Map<string, PersonRow>();
        const tags = new Map<string, SearchValue["tags"][number]>();
        if (list && region?.contains(list)) {
          for (const link of list.querySelectorAll("a[href]")) {
            if (people.size + tags.size >= 20) break;
            const avatar = link.querySelector(AVATAR);
            const person = avatar && readPerson(avatar);
            if (person) people.set(person.user, { ...person, button: null });
            const tag = readTag(link);
            if (tag) tags.set(tag.tag, tag);
          }
        }
        setFromDom("search.recent", account.user.toLowerCase(), { query: "", people: [...people.values()], tags: [...tags.values()] } satisfies SearchValue);
      }
      if (query && !tapped.has(idOf(FEEDS.search, key))) {
        const nav = navOf(doc);
        const people = [...doc.querySelectorAll(`a[href] ${AVATAR}`)].filter(avatar => !nav?.contains(avatar)).map(readPerson).filter((row): row is PersonRow => row !== null);
        const tags = [...doc.querySelectorAll('a[href^="/explore/tags/"]')].map(readTag).filter(row => row !== null);
        if (people.length || tags.length) setFromDom(FEEDS.search, key, { query, people: people.slice(0, 50), tags: tags.slice(0, 30) } satisfies SearchValue);
      }
    }
  };

  /**
   * Home's first posts and stories as Instagram rendered them into the document, read once per
   * document before any request of the page's: the rows show without waiting for an answer.
   */
  let seeded: Document | null = null;
  function* scripts(doc: Document) {
    for (const script of doc.querySelectorAll('script[type="application/json"]')) yield script.textContent ?? "";
  }
  const seed = (doc: Document) => {
    if (seeded === doc) return;
    seeded = doc;
    if (doc.location.pathname.startsWith("/stories/")) {
      // A story's own page carries its reel in the document (decision-0020).
      const texts = scripts(doc);
      const json = embeddedAnswer(texts, ["xdt_api__v1__feed__reels_media", "xdt_api__v1__feed__reels_media__connection"]);
      if (json) reels(json);
      return;
    }
    if (doc.location.pathname !== "/") return;
    const names = [];
    if (!tapped.has(idOf(FEEDS.home, keyHere(FEEDS.home)))) names.push("xdt_api__v1__feed__timeline__connection");
    if (!tapped.has(FEEDS.stories)) names.push("xdt_api__v1__feed__reels_tray");
    if (!names.length) return;
    const json = embeddedAnswer(scripts(doc), names);
    if (json) graphql({ url: doc.location.href, method: "GET", status: 200, body: "" }, json, true);
  };

  // At interactive the parser has finished, but deferred scripts can still
  // delay DOMContentLoaded. Leave onDocument available if this pass misses.
  const initial = page.document;
  const initialUrl = page.location.href;
  if (initial.location.pathname === "/" && initial.readyState === "loading") {
    // Only during parsing. Inspect new JSON scripts once instead of repeatedly
    // scanning the whole document while waiting for the first timeline.
    const name = "xdt_api__v1__feed__timeline__connection";
    const home = idOf(FEEDS.home, keyHere(FEEDS.home));
    // A streamed script can be inserted empty and receive its text later.
    const readTimeline = (node: Node) => {
      if (node.nodeName !== "SCRIPT" || (node as Element).getAttribute("type") !== "application/json") return;
      const text = node.textContent;
      if (!text?.includes(name)) return;
      const json = embeddedAnswer([text], [name]);
      if (!json) return;
      posts(nodesOf(json.data[name]), FEEDS.home, homeKey(new URL(initialUrl).searchParams.get("variant")),
        false, hasMore(json.data[name]) === false ? true : undefined, true);
    };
    const parser = typeof MutationObserver !== "function" ? null : new MutationObserver(records => {
      if (page.location.href !== initialUrl || tapped.has(home)) return parser?.disconnect();
      for (const record of records) {
        if (record.target.nodeName === "SCRIPT") readTimeline(record.target);
        else for (const node of record.addedNodes) {
          if (node.nodeName !== "SCRIPT") continue;
          readTimeline(node);
          if (tapped.has(home)) break;
        }
        if (tapped.has(home)) return parser?.disconnect();
      }
    });
    parser?.observe(initial, { childList: true, subtree: true });
    initial.addEventListener("readystatechange", () => {
      parser?.disconnect();
      if (initial.readyState !== "interactive" || page.location.href !== initialUrl) return;
      try { seed(initial); } catch { /* The document handler below can still recover. */ }
      if (!tapped.has(idOf(FEEDS.home, keyHere(FEEDS.home)))) seeded = null;
    }, { once: true });
  }

  let teardown: (() => void) | undefined;
  page.onDocument(doc => {
    teardown?.();
    quietMotion(doc);
    try { seed(doc); } catch { console.warn("Instagram applet: could not read the first posts"); }
    const path = doc.location.pathname;
    const direct = path.startsWith("/direct/");
    const viewer = /^\/(?:reels|stories)\//.test(path);
    const roots = () => {
      const nodes = new Set<Element>();
      const add = (node?: Element | null) => {
        if (node && node !== doc.body && node !== doc.documentElement) nodes.add(node);
      };
      for (const dialog of doc.querySelectorAll(CHECK_DIALOGS)) add(dialog);
      if (direct) {
        add(doc.querySelector('[role="navigation"]'));
        add(doc.querySelector("h1")?.parentElement?.parentElement);
        const rows = doc.querySelectorAll(path.startsWith("/direct/t/") ? MESSAGE : THREAD);
        let list = rows[0]?.parentElement;
        while (list && !list.contains(rows[rows.length - 1])) list = list.parentElement;
        add(list);
        if (rows.length === 1) add(list?.parentElement);
        add(doc.querySelector('[role="textbox"]')?.parentElement?.parentElement);
      } else if (!viewer) {
        add(doc.querySelector("main, [role=main]"));
        if (/\/(followers|following)\/?$/.test(path)) add(connectionsRoot(doc));
        if (path.startsWith("/explore/search/")) add(doc.querySelector('input[placeholder="Search"]')?.parentElement);
      }
      return [...nodes];
    };
    let portalsChanged = false;
    let observed: Element[] = [];
    let observer: MutationObserver | undefined;
    const attach = () => {
      portalsChanged = false;
      const next = roots();
      if (next.length === observed.length && next.every((node, i) => node === observed[i])) return false;
      observed = next;
      // Keep the old attachment points while the replacement is absent.
      if (!next.length) return true;
      observer?.disconnect();
      for (const node of next) {
        observer?.observe(node, { childList: true, subtree: true, characterData: true, attributes: true,
          attributeFilter: ["aria-label", "href", "src", "title"] });
        // Watch each attachment point, never the whole document subtree.
        for (let parent = node.parentElement; parent && !next.includes(parent); parent = parent.parentElement) {
          observer?.observe(parent, { childList: true });
        }
      }
      return true;
    };
    const run = () => {
      if (doc !== page.document || doc.location.pathname !== path) return;
      try {
        if (portalsChanged || blocked || !observed.length || observed.some(root => !root.isConnected)) attach();
        fromDom(doc);
      } catch { console.warn("Instagram applet: could not read the page"); }
    };
    const batch = readBatch(run, () => paceOf(doc), DOM_SLOW_MS);
    wakeDom = batch.schedule;
    pageAt = Date.now();
    if (typeof MutationObserver === "function") {
      observer = new MutationObserver(changes => {
        if (changes.some(change => change.target === doc.body || direct && change.type === "childList" &&
            !observed.some(root => root.contains(change.target)))) portalsChanged = true;
        batch.schedule();
      });
      // Viewers can have no attachment point until a portal opens. Once roots
      // exist the ancestor loop in attach() keeps this shallow watch in place.
      if (doc.body) observer.observe(doc.body, { childList: true });
    }
    run();
    // Give late roots a bounded startup window. After that, respond to
    // mutations and network answers instead of scanning healthy roots.
    const awaitingList = () => /^\/direct\/(inbox|requests)\/?$/.test(path) &&
      !lists.get(idOf(path.includes("/requests") ? "requests" : FEEDS.threads, undefined))?.shape;
    const missing = () => !blocked && (session === null || awaitingList() || (!viewer && !observed.length));
    const check = () => {
      if (doc !== page.document || doc.location.pathname !== path) return;
      if (blocked) return;
      if (attach() || missing() || (navNode && !navNode.isConnected)) batch.schedule();
      const age = Date.now() - pageAt;
      if (missing() && age < 45_000) fallback = setTimeout(check, age < 3000 ? 500 : 2000);
    };
    let fallback = missing() ? setTimeout(check, 100) : undefined;
    teardown = () => {
      clearTimeout(fallback);
      observer?.disconnect();
      navObserver?.disconnect();
      navNode = null;
      batch.cancel();
    };
  });
}

/** The number of records a list feed keeps, by feed, for its declaration. */
export const MAX = { home: POSTS_MAX, rows: ROWS_MAX, mutations: MUTATIONS_MAX };
