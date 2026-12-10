// The normalizers, on responses constructed for the tests in the shapes Instagram's web client
// receives. No response here was copied from an account: names and ids are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activityOf, collectMedia, commentsOf, compact, embeddedAnswer, endpointOf, friendshipsOf, gridItemOf, idAt, isCommentsRoot, mediaOfNode, parseBody, partsOf,
  peopleOf, postOf, profileIn, profileMedia, searchOf, storiesOf, timeOf, writeOfGraphql, writeOfPath, writeOk,
} from "../src/page/normalize.ts";
import { gridKey, homeKey, normQuery, pageKeys, peopleKey, watchId } from "../src/shared/feeds.ts";

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const CDN = "https://scontent.cdninstagram.com";

const owner = (username, extra = {}) => ({ pk: "1001", username, full_name: "Test Person", is_verified: false, profile_pic_url: `${CDN}/a.jpg`, ...extra });
const image = (name, width = 1080, height = 1350) => ({ image_versions2: { candidates: [
  { url: `${CDN}/${name}-320.jpg`, width: 320, height: 400 },
  { url: `${CDN}/${name}-1080.jpg`, width, height },
] }, original_width: width, original_height: height });
const photo = (code, extra = {}) => ({
  pk: "3100000000000000001", id: "3100000000000000001_1001", code, media_type: 1, product_type: "feed", user: owner("test.author"),
  ...image(code), like_count: 1234, comment_count: 5, has_liked: false, has_viewer_saved: false,
  caption: { text: "Morning walk with @test.friend #sunrise https://example.com/x" }, taken_at: NOW / 1000 - 3 * 3600,
  accessibility_caption: "A path in a park", ...extra,
});
const reel = (code, extra = {}) => ({
  ...photo(code), media_type: 2, product_type: "clips",
  video_versions: [{ url: `${CDN}/${code}.mp4`, width: 720, height: 1280, type: 101 }], play_count: 25_400, ...extra,
});

test("endpointOf tells v1 and GraphQL apart and ignores other hosts", () => {
  assert.deepEqual(endpointOf("https://www.instagram.com/graphql/query"), { api: "graphql" });
  assert.deepEqual(endpointOf("https://www.instagram.com/api/graphql"), { api: "graphql" });
  const v1 = endpointOf("https://www.instagram.com/api/v1/feed/timeline/?max_id=abc");
  assert.equal(v1.api, "v1");
  assert.equal(v1.path, "/feed/timeline/");
  assert.equal(v1.params.get("max_id"), "abc");
  assert.equal(endpointOf("https://example.com/api/v1/feed/timeline/"), null);
});

test("parseBody strips the guard and merges streamed documents", () => {
  assert.deepEqual(parseBody('for (;;);{"a":1}'), { a: 1 });
  const merged = parseBody('{"data":{"one":1}}\n{"data":{"two":2}}');
  assert.deepEqual(merged.data, { one: 1, two: 2 });
  assert.equal(parseBody(""), null);
});

test("postOf reads a photo", () => {
  const post = postOf(photo("ABCDE12345"), NOW);
  assert.equal(post.code, "ABCDE12345");
  assert.equal(post.id, "3100000000000000001");
  assert.equal(post.kind, "post");
  assert.equal(post.url, "https://www.instagram.com/p/ABCDE12345/");
  assert.equal(post.user, "test.author");
  assert.equal(post.likes, "1,234");
  assert.equal(post.comments, "5");
  assert.equal(post.time, "3h");
  assert.equal(post.video, false);
  assert.equal(post.media.length, 1);
  assert.equal(post.media[0].src, `${CDN}/ABCDE12345-1080.jpg`);
  assert.equal(post.media[0].alt, "A path in a park");
  assert.deepEqual(post.caption.map(part => part.href ?? null), [
    null, "https://www.instagram.com/test.friend/", null, "https://www.instagram.com/explore/search/keyword/?q=%23sunrise", null, "https://example.com/x",
  ]);
  assert.deepEqual(post.allComments, { text: "View all 5 comments", url: "https://www.instagram.com/p/ABCDE12345/comments/" });
});

test("postOf reads a reel's video, a carousel and a timeline node", () => {
  const video = postOf({ media: reel("REEL123456") }, NOW);
  assert.equal(video.kind, "reel");
  assert.equal(video.video, true);
  assert.equal(video.media[0].video, `${CDN}/REEL123456.mp4`);
  assert.equal(video.poster, `${CDN}/REEL123456-1080.jpg`);
  const carousel = postOf(photo("CAROU12345", { media_type: 8, carousel_media: [image("one"), { ...image("two"), media_type: 2, video_versions: [{ url: `${CDN}/two.mp4` }] }] }), NOW);
  assert.equal(carousel.slides, 2);
  assert.deepEqual(carousel.media.map(slide => slide.kind), ["image", "video"]);
});

test("postOf leaves out ads, foreign media and hidden counts", () => {
  assert.equal(postOf({ ad_id: "1", ...photo("ADADADADAD") }), null);
  assert.equal(postOf({ code: "x" }), null);
  const evil = postOf(photo("EVIL123456", { image_versions2: { candidates: [{ url: "http://evil.example/x.jpg" }] } }));
  assert.equal(evil.media.length, 0);
  assert.equal(postOf(photo("HIDE123456", { like_and_view_counts_disabled: true })).likes, null);
});

test("gridItemOf reads a reel tile with its views", () => {
  const tile = gridItemOf(reel("REEL123456"));
  assert.equal(tile.kind, "reel");
  assert.equal(tile.views, "25.4K");
  assert.equal(tile.video, true);
  assert.equal(tile.src, `${CDN}/REEL123456-1080.jpg`);
});

test("collectMedia walks Explore's sections once per post", () => {
  const explore = { sectional_items: [
    { layout_content: { medias: [{ media: photo("AAAAA11111") }, { media: photo("BBBBB22222") }] } },
    { layout_content: { one_by_two_item: { clips: { items: [{ media: reel("CCCCC33333") }] } }, fill_items: [{ media: photo("AAAAA11111") }] } },
  ] };
  assert.deepEqual(collectMedia(explore).map(media => media.code), ["AAAAA11111", "BBBBB22222", "CCCCC33333"]);
});

test("storiesOf reads the tray, seen and own", () => {
  const tray = { tray: [
    { user: owner("me.myself"), latest_reel_media: 100, seen: 100 },
    { user: owner("test.friend"), latest_reel_media: 200, seen: 100 },
  ] };
  const rings = storiesOf(tray, "me.myself");
  assert.deepEqual(rings.map(ring => [ring.user, ring.seen, ring.own]), [["me.myself", true, true], ["test.friend", false, false]]);
  assert.equal(rings[1].label, "Story by test.friend, not seen");
  const graph = { data: { xdt_api__v1__feed__reels_tray: tray } };
  assert.equal(storiesOf(graph, null).length, 2);
});

test("commentsOf reads v1 and GraphQL comments", () => {
  const v1 = commentsOf({ comments: [{ pk: "17900000000000001", text: "Nice @test.author", user: owner("test.friend"), created_at: NOW / 1000 - 120, comment_like_count: 3, child_comment_count: 2 }], has_more_comments: true }, NOW);
  assert.equal(v1.comments[0].time, "2m");
  assert.equal(v1.comments[0].likes, "3 likes");
  assert.equal(v1.comments[0].replies, "View replies (2)");
  assert.equal(v1.more, true);
  const graph = commentsOf({ data: { xdt_api__v1__media__media_id__comments__connection: { edges: [{ node: { pk: "17900000000000002", text: "Hi", user: owner("test.friend") } }], page_info: { has_next_page: false } } } }, NOW);
  assert.equal(graph.comments.length, 1);
  assert.equal(graph.more, false);
});

test("profileIn reads both profile shapes and the follow state", () => {
  const old = profileIn({ data: { user: { id: "1001", username: "test.author", full_name: "Test Author", biography: "Hello #world",
    edge_followed_by: { count: 12_345 }, edge_follow: { count: 321 }, edge_owner_to_timeline_media: { count: 42 },
    followed_by_viewer: true, is_private: false, external_url: "https://example.com/", profile_pic_url_hd: `${CDN}/hd.jpg` } } }, "me.myself");
  assert.equal(old.followers, "12.3K");
  assert.equal(old.following, "321");
  assert.equal(old.posts, "42");
  assert.equal(old.follow, "Following");
  assert.equal(old.avatar, `${CDN}/hd.jpg`);
  assert.deepEqual(old.links, [{ text: "example.com", url: "https://example.com/" }]);
  const newer = profileIn({ data: { user: { pk: "1002", username: "me.myself", follower_count: 5, following_count: 6, media_count: 7, friendship_status: { following: false } } } }, "me.myself");
  assert.equal(newer.own, true);
  assert.equal(newer.follow, null);
  assert.equal(profileIn({ data: { user: { username: "test.author" } } }, null), null);
});

test("peopleOf and friendshipsOf read follow lists and their buttons", () => {
  const page = peopleOf({ users: [owner("test.friend", { pk: "2001" }), owner("me.myself", { pk: "2002", friendship_status: { following: true } })], next_max_id: "12" }, "me.myself");
  assert.deepEqual(page.people.map(person => person.user), ["test.friend", "me.myself"]);
  assert.equal(page.people[0].button, null);
  assert.equal(page.people[1].button, null);
  assert.equal(page.more, true);
  const statuses = friendshipsOf({ friendship_statuses: { 2001: { following: false, followed_by: true } } });
  assert.deepEqual(statuses.get("2001"), { following: false, requested: false, followsMe: true });
});

test("searchOf reads accounts and hashtags", () => {
  const found = searchOf({ users: [{ user: owner("test.author") }], hashtags: [{ hashtag: { name: "sunrise", media_count: 46_100_000 } }, { hashtag: { name: "bad tag" } }] }, null);
  assert.equal(found.people[0].user, "test.author");
  assert.deepEqual(found.tags, [{ tag: "sunrise", posts: "46.1M posts" }]);
});

test("activityOf reads the news inbox under its periods", () => {
  const rows = activityOf({
    new_stories: [{ pk: "n1", story_type: 101, args: { text: "test.friend started following you.", profile_name: "test.friend", profile_image: `${CDN}/f.jpg`, timestamp: NOW / 1000 - 7200, inline_follow: { following: false } } }],
    old_stories: [{ pk: "o1", args: { text: "test.friend liked your photo.", profile_name: "test.friend", timestamp: NOW / 1000 - 9 * 86_400, media: [{ image: `${CDN}/t.jpg`, shortcode: "ABCDE12345" }] } }],
  }, NOW);
  assert.deepEqual(rows.map(row => [row.id, row.period, row.time, row.button]), [["n1", "New", "2h", "Follow"], ["o1", "Earlier", "1w", null]]);
  assert.equal(rows[0].parts[0].href, "https://www.instagram.com/test.friend/");
  assert.equal(rows[1].url, "https://www.instagram.com/p/ABCDE12345/");
});

test("writes are told from their URLs and GraphQL names", () => {
  assert.deepEqual(writeOfPath("/web/likes/310/like/"), { action: "like", on: true, id: "310" });
  assert.deepEqual(writeOfPath("/web/likes/310/unlike/"), { action: "like", on: false, id: "310" });
  assert.deepEqual(writeOfPath("/web/save/310/unsave/"), { action: "save", on: false, id: "310" });
  assert.deepEqual(writeOfPath("/web/friendships/1001/unfollow/"), { action: "follow", on: false, id: "1001" });
  assert.deepEqual(writeOfPath("/friendships/create/1001/"), { action: "follow", on: true, id: "1001" });
  assert.deepEqual(writeOfPath("/web/comments/310/add/"), { action: "comment", on: true, id: "310" });
  assert.equal(writeOfPath("/feed/timeline/"), null);
  assert.deepEqual(writeOfGraphql({ xdt_mark_media_like: {} }), { action: "like", on: true, id: null });
  assert.deepEqual(writeOfGraphql({ xdt_mark_media_like: { media_id: "3100000000000000001" } }), { action: "like", on: true, id: "3100000000000000001" });
  // Reads that share a write's words are no writes.
  for (const read of ["xdt_api__v1__media__media_id__likers", "xdt_api__v1__friendships__show_many", "xdt_api__v1__feed__saved__posts", "xdt_create_friendship_suggestions"]) {
    assert.equal(writeOfGraphql({ [read]: {} }), null, read);
  }
  assert.deepEqual(writeOfGraphql({ xdt_unmark_media_like: {} }), { action: "like", on: false, id: null });
  assert.equal(writeOfGraphql({ xdt_api__v1__feed__timeline__connection: {} }), null);
  assert.equal(writeOk(200, { status: "ok" }), true);
  assert.equal(writeOk(200, { status: "fail" }), false);
  assert.equal(writeOk(429, null), false);
});

test("ids past 2^53 keep every digit", () => {
  const parsed = parseBody('{"items":[{"pk":3100000000000000123,"user":{"pk":17841400000000001}},{"n":12}],"s":"x 1234567890123456789]"}');
  assert.equal(parsed.items[0].pk, "3100000000000000123");
  assert.equal(parsed.items[0].user.pk, "17841400000000001");
  assert.equal(parsed.items[1].n, 12);
  assert.equal(parsed.s, "x 1234567890123456789]");
  // Streamed documents too.
  assert.equal(parseBody('{"a":{"pk":3100000000000000123}}\n{"b":1}').a.pk, "3100000000000000123");
  assert.equal(idAt({ pk: 3100000000000000000 }, "pk"), null);
  assert.equal(idAt({ pk: 42 }, "pk"), "42");
  assert.equal(idAt({ id: "3100000000000000123_1001" }, "id"), "3100000000000000123");
  const post = postOf(parseBody(JSON.stringify(photo("ABCDE12345")).replace('"pk":"3100000000000000001","id":"3100000000000000001_1001"', '"pk":3100000000000000123')));
  assert.equal(post.id, "3100000000000000123");
});

test("legacy profile media nodes read as posts and fill the profile grid", () => {
  const node = {
    shortcode: "LEGAC12345", owner: { id: "1001", username: "test.author" }, display_url: `${CDN}/l.jpg`, is_video: false,
    dimensions: { width: 1080, height: 1080 }, edge_liked_by: { count: 7 }, edge_media_to_comment: { count: 2 },
    edge_media_to_caption: { edges: [{ node: { text: "Hello" } }] }, taken_at_timestamp: NOW / 1000 - 60,
  };
  const media = mediaOfNode(node);
  assert.equal(media.code, "LEGAC12345");
  assert.equal(media.like_count, 7);
  const answer = { data: { user: { id: "1001", username: "test.author", edge_owner_to_timeline_media: { edges: [{ node }], page_info: { has_next_page: false } } } } };
  const found = profileMedia(answer);
  assert.equal(found.items.length, 1);
  assert.equal(found.more, false);
  assert.equal(gridItemOf(found.items[0])?.code, "LEGAC12345");
});

test("own is known by the user id, and replies are no comments page", () => {
  const answer = { data: { user: { id: "1001", username: "test.author", edge_followed_by: { count: 1 }, edge_follow: { count: 1 } } } };
  assert.equal(profileIn(answer, null, "1001")?.follow, null);
  const rings = storiesOf({ tray: [{ user: owner("test.author"), latest_reel_media: 2, seen: 1 }] }, null, "1001");
  assert.equal(rings[0].own, true);
  assert.equal(isCommentsRoot("xdt_api__v1__media__media_id__comments__connection"), true);
  assert.equal(isCommentsRoot("xdt_api__v1__media__media_id__comments__parent_comment_id__child_comments__connection"), false);
  assert.equal(isCommentsRoot("xdt_api__v1__web__comments__media_id__add"), false);
});

test("an activity row without a pk keeps its id between answers", () => {
  const story = (extra = {}) => ({ story_type: 101, args: { text: "test.friend liked your photo.", profile_name: "test.friend", profile_id: "1002", timestamp: NOW / 1000 - 60 }, ...extra });
  const first = activityOf({ new_stories: [story()] }, NOW);
  const second = activityOf({ new_stories: [story(), story({ args: { text: "test.other liked your photo.", profile_name: "test.other", profile_id: "1003", timestamp: NOW / 1000 - 30 } })] }, NOW);
  assert.equal(first[0].id, second.find(row => row.parts.some(part => part.text?.includes("test.friend")))?.id ?? second[0].id);
  assert.notEqual(second[0].id, second[1].id);
  assert.equal(first[0].userId, "1002");
});

test("counts, times and text parts", () => {
  assert.equal(compact(999), "999");
  assert.equal(compact(12_345), "12.3K");
  assert.equal(compact(1_250_000), "1.2M");
  assert.equal(compact(null), null);
  assert.equal(timeOf(NOW / 1000 - 30, NOW).time, "now");
  assert.equal(timeOf(NOW * 1000 - 3 * 86_400e6, NOW).time, "3d");
  assert.deepEqual(partsOf("plain"), [{ text: "plain" }]);
  assert.equal(partsOf("see http://insecure.example").length, 2);
  assert.equal(partsOf("see http://insecure.example")[1].href, undefined);
});

test("feed keys follow the page's URL", () => {
  assert.equal(homeKey(null), "foryou");
  assert.equal(homeKey("following"), "following");
  assert.equal(normQuery("  Sun  Rise "), "sun rise");
  assert.equal(gridKey({ user: "Test.Author", section: "reels" }), "reels:test.author");
  assert.equal(gridKey({ tag: "#Sunrise" }), "tag:sunrise");
  assert.equal(peopleKey("followers", "Test.Author"), "followers:test.author");
  const keys = href => pageKeys(href).map(entry => `${entry.feed}:${entry.key}`);
  assert.deepEqual(keys("https://www.instagram.com/?variant=favorites"), ["home:favorites"]);
  assert.deepEqual(keys("https://www.instagram.com/p/ABCDE12345/"), ["post:ABCDE12345", "comments:ABCDE12345"]);
  assert.deepEqual(keys("https://www.instagram.com/test.author/reel/ABCDE12345/"), ["post:ABCDE12345", "comments:ABCDE12345"]);
  assert.deepEqual(keys("https://www.instagram.com/test.author/tagged/"), ["profile:test.author", "grid:tagged:test.author"]);
  assert.deepEqual(keys("https://www.instagram.com/test.author/following/"), ["people:following:test.author"]);
  assert.deepEqual(keys("https://www.instagram.com/explore/search/keyword/?q=%23sunrise"), ["grid:tag:sunrise"]);
  assert.deepEqual(keys("https://www.instagram.com/explore/tags/sunrise/"), ["grid:tag:sunrise"]);
  assert.deepEqual(keys("https://www.instagram.com/explore/"), ["grid:explore"]);
  assert.equal(watchId("grid", "q:sun rise").startsWith("grid:h"), true);
  assert.equal(watchId("home", "foryou"), "home:foryou");
  assert.equal(watchId("home", "foryou", "explore"), "explore.home:foryou");
});

test("the first posts Instagram rendered into the document are read as one answer", () => {
  const root = { edges: [{ node: { media: { code: "abc" } } }], page_info: { has_next_page: true } };
  const script = JSON.stringify({ require: [["ScheduledServerJS", "handle", null, [{ __bbox: { require: [["RelayPrefetchedStreamCache", "next", [], ["k", { __bbox: { result: { data: { xdt_api__v1__feed__timeline__connection: root } } } }]]] } }]]] });
  const found = embeddedAnswer(["{\"other\":1}", "not json", script], ["xdt_api__v1__feed__timeline__connection", "xdt_api__v1__feed__reels_tray"]);
  assert.deepEqual(found, { data: { xdt_api__v1__feed__timeline__connection: root } });
  assert.equal(embeddedAnswer(["{\"a\":1}"], ["xdt_api__v1__feed__timeline__connection"]), null);
});
