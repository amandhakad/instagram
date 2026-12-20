import { audioOfLink } from "../page/audio.ts";
import {
  imageUrl, ORIGIN, postRef, safeLink, userOf, validUser,
  type ActivityRow, type CommentView, type GridItem, type MessageView, type PersonRow, type PostView, type TagRow, type ProfileHeader, type StoryRing, type TextPart, type ThreadHeader, type ThreadRow,
} from "../model.ts";

/**
 * Reading instagram.com's rendered pages. Instagram's class names change with every build, so the
 * readers use roles, `aria-label`s, `time`, `abbr` and link shapes instead. Each function reads only
 * the element it is given, its descendants and the row around it.
 */

/** Collapses whitespace and bounds the length of website text. */
export function clean(value: string | null | undefined, limit = 300): string {
  return [...(value ?? "").replace(/\s+/g, " ").trim()].slice(0, limit).join("");
}

/** A button's visible text, without the titles of its icons ("Following" rather than "FollowingDown chevron icon"). */
export function buttonLabel(button: Element | null | undefined, limit = 30): string {
  if (!button) return "";
  let text = "";
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) text += node.nodeValue ?? "";
    else if (node instanceof Element && node.localName !== "svg") node.childNodes.forEach(walk);
  };
  walk(button);
  return clean(text, limit);
}

/** A short stable key for website text. */
export function hash(text: string): string {
  let value = 5381;
  for (const char of text) value = (value * 33 + char.charCodeAt(0)) >>> 0;
  return value.toString(36);
}

const PROFILE_PICTURE = /'s profile picture$/;
export const AVATAR = 'img[alt$="profile picture"]';

/**
 * `base(element)`, made unique among `items`: an element whose base an earlier item already has
 * gets its place among the alike items, as `~1`, `~2`.
 */
export function placed(element: Element, items: Iterable<Element>, base: (item: Element) => string): string {
  const key = base(element);
  let place = 0;
  for (const item of items) {
    if (item === element) break;
    if (base(item) === key) place += 1;
  }
  return place > 0 ? `${key}~${place}` : key;
}

/** True when `a` comes before `b` in the document. */
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** The ancestor of `element` that is the largest one still holding a single match of `marker`. */
export function rowOf(element: Element, marker: string, stop?: Element | null): Element {
  let row = element;
  while (row.parentElement && row.parentElement !== stop && row.parentElement.querySelectorAll(marker).length <= 1) {
    row = row.parentElement;
  }
  return row;
}

/** Text as runs; emoji images become their alt text and links keep their resolved target. */
export function textParts(node: Element | null, limit = 4000, skip = "button, svg, time, [role=button]"): TextPart[] {
  const parts: TextPart[] = [];
  let length = 0;
  const push = (text: string, href?: string) => {
    if (length >= limit || !text) return;
    const slice = [...text].slice(0, limit - length).join("");
    length += [...slice].length;
    const last = parts[parts.length - 1];
    if (last && last.href === href) last.text += slice;
    else parts.push(href ? { text: slice, href } : { text: slice });
  };
  const walk = (current: Node, href?: string) => {
    if (current.nodeType === Node.TEXT_NODE) return push(current.textContent ?? "", href);
    if (!(current instanceof Element)) return;
    if (current.tagName === "IMG") return push(current.getAttribute("alt") ?? "", href);
    if (current.tagName === "BR") return push("\n", href);
    if (current.matches("script, style") || (current.matches(skip) && !current.matches("div[role=button][aria-disabled]"))) return;
    const link = current.tagName === "A" ? safeLink(current.getAttribute("href")) ?? undefined : href;
    for (const child of current.childNodes) walk(child, link);
  };
  if (node) walk(node);
  const first = parts[0];
  if (first) first.text = first.text.replace(/^\s+/, "");
  const last = parts[parts.length - 1];
  // A shortened text ends in the website's "... more" control; keep only the ellipsis.
  if (last) last.text = last.text.replace(/\s+$/, "").replace(/\s*(?:\.\.\.|…)\s*more$/, "…");
  return parts.filter(part => part.text.length > 0);
}

/** The text of the `span[role=button]` count next to an action icon, such as the like count. */
function countAfter(icon: Element | null): string | null {
  let element: Element | null = icon?.closest("[role=button]") ?? null;
  for (let depth = 0; element && depth < 4; depth += 1) {
    const next = element.nextElementSibling;
    if (next?.matches("span[role=button]")) return clean(next.textContent, 20) || null;
    element = element.parentElement;
  }
  return null;
}

/** The time of a row: `time[datetime]` with its shown text. */
function timeOf(root: Element): { time: string | null; dateTime: string | null } {
  const time = root.querySelector("time");
  return { time: clean(time?.textContent, 40) || null, dateTime: time?.getAttribute("datetime") ?? null };
}

const avatarOf = (root: Element) => imageUrl(root.querySelector(AVATAR)?.getAttribute("src"));
const verifiedIn = (root: Element) => root.querySelector('svg[aria-label="Verified"]') !== null;

// ---- Feed and post ----------------------------------------------------------------------------

/** The link that holds a post's time: its permalink. */
export function permalinkOf(article: Element) {
  for (const time of article.querySelectorAll("a[href] time")) {
    const link = time.closest("a[href]");
    if (!link) continue;
    const ref = postRef(link.getAttribute("href"));
    if (ref) return ref;
  }
  return null;
}

/** A post's key: its shortcode. */
export function postKey(article: Element): string {
  return permalinkOf(article)?.code ?? `x${hash(clean(article.textContent, 400))}`;
}

/** The caption: the first top-level text after the action bar that is not the author, a link or the time. */
function captionOf(article: Element, section: Element | null): Element | null {
  for (const span of article.querySelectorAll("span[dir=auto]")) {
    if (section && !before(section, span)) continue;
    if (span.closest("a") || span.querySelector("time")) continue;
    const outer = span.parentElement?.closest("span[dir=auto]");
    if (outer && article.contains(outer) && (!section || before(section, outer))) continue;
    const text = clean(span.textContent, 80);
    if (!text || /^(View all|Liked by|View replies|Add a comment)/i.test(text)) continue;
    return span;
  }
  return null;
}

export function readPost(article: Element): PostView | null {
  const permalink = permalinkOf(article);
  if (!permalink) return null;
  const section = article.querySelector("section");
  const author = [...article.querySelectorAll("a[href]")].map(link => userOf(link.getAttribute("href"))).find(Boolean) ?? null;
  const user = permalink.user ?? author ?? "";
  const media = [...article.querySelectorAll("img")].filter(img =>
    !PROFILE_PICTURE.test(img.getAttribute("alt") ?? "") && (!section || before(img, section)) && !img.closest("a[href] > span, header a"));
  const images = media.map(img => ({ src: imageUrl(img.getAttribute("src")), alt: clean(img.getAttribute("alt"), 300) }))
    .filter((image): image is { src: string; alt: string } => image.src !== null && !/^data:/.test(image.src));
  const unique = images.filter((image, index) => images.findIndex(other => other.src === image.src) === index);
  const video = article.querySelector("video") !== null;
  const dots = article.querySelectorAll('button[aria-label^="Go to slide"]').length;
  const subtitleLink = article.querySelector('a[href^="/reels/audio/"], a[href^="/explore/locations/"]');
  const labels = [...article.querySelectorAll("span")].filter(span => !section || before(span, section))
    .map(span => clean(span.textContent, 60));
  const reposter = labels.map(label => /^Reposted by @?([a-z0-9._]{1,30})$/i.exec(label)?.[1]).find(Boolean);
  const caption = captionOf(article, section);
  const after = (element: Element) => !section || before(section, element);
  const more = [...article.querySelectorAll("[role=button]")].some(button => after(button) && /^(… ?)?more$/i.test(clean(button.textContent, 10)));
  const all = [...article.querySelectorAll('a[href$="/comments/"]')].find(after);
  const icon = (label: string) => section?.querySelector(`svg[aria-label="${label}"]`) ?? null;
  return {
    code: permalink.code,
    url: `${ORIGIN}/${permalink.kind === "reel" ? "reel" : "p"}/${permalink.code}/`,
    kind: permalink.kind,
    user,
    avatar: imageUrl(article.querySelector<HTMLImageElement>(AVATAR)?.currentSrc) ?? avatarOf(article),
    verified: (() => {
      const mark = article.querySelector('svg[aria-label="Verified"]');
      return mark !== null && (!section || before(mark, section));
    })(),
    subtitle: subtitleLink ? clean(subtitleLink.textContent, 80) || null : null,
    subtitleUrl: safeLink(subtitleLink?.getAttribute("href")),
    audio: audioOfLink(subtitleLink?.textContent, subtitleLink?.getAttribute("href")),
    suggested: labels.includes("Suggested for you"),
    sponsored: labels.includes("Sponsored"),
    ...(reposter ? { repostedBy: reposter } : {}),
    images: video ? [] : unique.slice(0, 20),
    slides: Math.max(1, dots),
    video,
    poster: video ? unique[0]?.src ?? null : null,
    likes: countAfter(icon("Like") ?? icon("Unlike")),
    comments: countAfter(icon("Comment")),
    reposts: countAfter(icon("Repost")),
    shares: countAfter(icon("Share")),
    liked: icon("Unlike") !== null,
    saved: icon("Remove") !== null,
    caption: textParts(caption),
    excerpt: more,
    ...timeOf(article),
    allComments: all ? { text: clean(all.textContent, 60), url: safeLink(all.getAttribute("href")) ?? "" } : null,
  };
}

/** Story rings of the tray above the feed. */
export function readStory(ring: Element): StoryRing | null {
  const label = clean(ring.getAttribute("aria-label"), 120);
  const match = /^Story by ([A-Za-z0-9._]{1,30}), (not seen|seen)/.exec(label);
  if (!match) return null;
  return { user: match[1], avatar: imageUrl(ring.querySelector("img")?.getAttribute("src")), seen: match[2] === "seen", own: false, label };
}

export const storyKey = (ring: Element) => /^Story by ([A-Za-z0-9._]{1,30})/.exec(ring.getAttribute("aria-label") ?? "")?.[1]
  ?? `s${hash(ring.getAttribute("aria-label") ?? "")}`;

// ---- Comments ---------------------------------------------------------------------------------

/** A comment row: the largest element around its `time` that holds no other comment's time. */
export const commentRow = (time: Element) => rowOf(time, "time", time.closest("main"));

export function commentHeart(row: Element) {
  const hearts = row.querySelectorAll('svg[aria-label="Like"], svg[aria-label="Unlike"]');
  const heart = hearts.length === 1 ? hearts[0] : null;
  const button = heart?.closest('button, div[role="button"][tabindex]');
  return heart && button && row.contains(button) ? { heart, button } : null;
}

export function commentId(row: Element): string | null {
  const ids = new Set<string>();
  for (const element of [row, ...row.querySelectorAll("[data-comment-id]")]) {
    const id = element.getAttribute("data-comment-id");
    if (id && /^\d+$/.test(id)) ids.add(id);
  }
  // An empty string means conflicting identifiers. A null means no id was exposed.
  if (ids.size > 1) return "";
  if (ids.size) return [...ids][0];
  for (const link of row.querySelectorAll('a[href*="comment_id="]')) {
    const match = /[?&]comment_id=(\d+)(?:&|$)/.exec(link.getAttribute("href") ?? "");
    if (match) return match[1];
  }
  for (const link of row.querySelectorAll('a[href*="/c/"]')) {
    const id = /\/c\/(\d+)(?:\/|[?#]|$)/.exec(link.getAttribute("href") ?? "")?.[1];
    if (id) return id;
  }
  return null;
}

export function commentKey(time: Element): string {
  const row = commentRow(time);
  return commentId(row) || commentFingerprint(time);
}

// Counts and relative timestamps change on a tap. Neither identifies a comment.
export function commentFingerprint(time: Element) {
  const row = commentRow(time);
  const user = row.querySelector("a[href]")?.getAttribute("href");
  const body = [...row.querySelectorAll("span[dir=auto]")].find(span =>
    !span.closest("a, button, [role=button], time") && !span.querySelector("a, time"));
  return "c" + hash([user, time.getAttribute("datetime"), clean(body?.textContent, 2200)].join("|"));
}

/** "View all 1 replies" as "1 reply", "View 12 replies" as "12 replies". */
function replyCount(text: string) {
  const count = /\d[\d,.KM]*/.exec(text)?.[0] ?? "";
  return count === "1" ? "1 reply" : `${count} replies`;
}

export function replyButton(row: Element) {
  const buttons = [...row.querySelectorAll('button,[role=button]')].filter(b => clean(b.textContent) === "Reply");
  return buttons.length === 1 ? buttons[0] : null;
}

export function readComment(time: Element): CommentView | null {
  const row = commentRow(time);
  const userLink = [...row.querySelectorAll("a[href]")].find(link => userOf(link.getAttribute("href")) && link.textContent?.trim());
  const user = userOf(userLink?.getAttribute("href"));
  if (!user) return null;
  // The text is the `span[dir=auto]` after the username that is not a link, the time or a count.
  const text = [...row.querySelectorAll("span[dir=auto]")].find(span =>
    userLink && before(userLink, span) && !span.closest("a") && !span.querySelector("time") && !span.closest("time")
    && clean(span.textContent, 5) !== "" && !span.parentElement?.closest("span[dir=auto]:not(:has(a))"));
  const likes = [...row.querySelectorAll('a[href$="/liked_by/"]')].map(link => clean(link.textContent, 30)).find(Boolean) ?? null;
  const replies = [...row.querySelectorAll("[role=button], span")].map(element => clean(element.textContent, 40))
    .find(value => /^View (all )?\d[\d,.KM]* repl/i.test(value)) ?? null;
  return {
    mentionOnly: !replyButton(row),
    readOnly: !commentHeart(row),
    id: commentKey(time),
    user,
    avatar: avatarOf(row),
    verified: verifiedIn(row),
    parts: textParts(text ?? null, 2200),
    ...timeOf(row),
    likes,
    liked: row.querySelector('svg[aria-label="Unlike"]') !== null,
    replies: replies ? replyCount(replies) : null,
  };
}

// ---- Profiles -------------------------------------------------------------------------------

/** The count in a header stat such as "1,407 posts"; the exact number in `title` when shown. */
function stat(root: Element, selector: string, word: RegExp): string | null {
  const element = selector ? root.querySelector(selector) : [...root.querySelectorAll("span[dir=auto]")].find(span => word.test(clean(span.textContent, 40)));
  if (!element) return null;
  const text = clean(element.textContent, 40);
  return /^([\d.,]+[KMB]?)/i.exec(text)?.[1] ?? null;
}

export function readProfile(header: Element): ProfileHeader | null {
  const doc = header.ownerDocument;
  const user = clean(header.querySelector("h2")?.textContent ?? header.querySelector("h1")?.textContent, 40);
  if (!user) return null;
  const sections = [...header.querySelectorAll(":scope > div > section, :scope > section")];
  const about = sections.find(section => section.querySelector("span[dir=auto]") && !section.querySelector("h2") && !section.querySelector("button"))
    ?? sections[2] ?? null;
  const name = about ? clean([...about.querySelectorAll("span[dir=auto]")].find(span => !span.closest("a, [role=button]"))?.textContent, 80) || null : null;
  const bioRoot = about?.querySelector("[role=button][aria-disabled] span[dir=auto], [role=button] > span[dir=auto]") ?? null;
  const links = [...header.querySelectorAll('a[target="_blank"][href]')].map(link => ({
    text: clean(link.textContent, 80), url: safeLink(link.getAttribute("href")) ?? "",
  })).filter(link => link.url && link.text);
  const followed = about?.querySelector('a[href$="/followers/mutualOnly"]');
  const buttons = [...header.querySelectorAll("button, [role=button]")].map(button => buttonLabel(button));
  const follow = buttons.find(text => /^(Follow|Following|Follow Back|Requested)$/.test(text)) ?? null;
  const own = buttons.some(text => /^Edit profile$/i.test(text));
  const main = header.closest("main") ?? doc.body;
  return {
    user,
    avatar: avatarOf(header) ?? imageUrl(header.querySelector("img")?.getAttribute("src")),
    verified: verifiedIn(header),
    name,
    bio: textParts(bioRoot, 1000),
    links,
    posts: stat(header, "", /posts?$/i),
    followers: stat(header, 'a[href$="/followers/"]', /followers/) ?? stat(header, "", /followers$/i),
    following: stat(header, 'a[href$="/following/"]', /following/) ?? stat(header, "", /following$/i),
    followedBy: followed ? clean(followed.textContent, 160) || null : null,
    follow: own ? null : follow,
    canMessage: buttons.includes("Message"),
    own,
    private: /This account is private/i.test(main.textContent ?? ""),
  };
}

/**
 * One's own profile when Instagram's mobile website shows it without a header: the page then has
 * the own section links (`/<user>/saved/`) and the account's picture, but no counts, name or bio.
 */
export function ownProfile(main: Element | null, user: string): ProfileHeader | null {
  if (!main || !validUser(user) || main.querySelector("header")) return null;
  const own = [...main.querySelectorAll("a[href]")].some(link => link.getAttribute("href")?.toLowerCase() === `/${user.toLowerCase()}/saved/`);
  if (!own) return null;
  const picture = [...main.ownerDocument.querySelectorAll("img[alt]")].find(img => img.getAttribute("alt") === `${user}'s profile picture`);
  return {
    user, avatar: imageUrl(picture?.getAttribute("src")), verified: false, name: null, bio: [], links: [],
    posts: null, followers: null, following: null, followedBy: null, follow: null, canMessage: false, own: true, private: false,
  };
}

/** The keys of grid links: the shortcode, with a suffix for a repeated post. */
export function gridKey(link: Element): string {
  const ref = postRef(link.getAttribute("href"));
  if (!ref) return `g${hash(link.getAttribute("href") ?? "")}`;
  const root = link.closest("main") ?? link.ownerDocument.body;
  const same = [...root.querySelectorAll("a[href]")].filter(other => postRef(other.getAttribute("href"))?.code === ref.code);
  const index = same.indexOf(link);
  return index > 0 ? `${ref.code}~${index}` : ref.code;
}

export function readGridItem(link: Element): GridItem | null {
  const ref = postRef(link.getAttribute("href"));
  if (!ref || [...link.querySelectorAll("span")].some(span => clean(span.textContent, 30) === "Sponsored")) return null;
  const img = link.querySelector("img");
  const label = (name: string) => link.querySelector(`svg[aria-label="${name}"]`) !== null;
  const video = ref.kind === "reel" || label("Clip") || label("Reel") || label("Video");
  const views = [...link.querySelectorAll("span")].map(span => clean(span.textContent, 20)).find(text => /^[\d.,]+[KMB]?$/i.test(text)) ?? null;
  return {
    code: ref.code,
    url: `${ORIGIN}/${ref.kind === "reel" ? "reel" : "p"}/${ref.code}/`,
    kind: ref.kind,
    src: imageUrl(img?.getAttribute("src")),
    alt: clean(img?.getAttribute("alt"), 200),
    carousel: label("Carousel"),
    video,
    views,
  };
}

/** Grid links of posts and reels. */
export const GRID = 'a[href*="/p/"], a[href*="/reel/"]';

// ---- People ---------------------------------------------------------------------------------

/** Username links survive even when the adjacent photo is decorative or missing. */
export function connections(main: Element, limit = Infinity) {
  const people = new Map<string, PersonRow>();
  let suggested = false;
  for (const node of main.querySelectorAll(AVATAR + ', a[href], h1,h2,h3,h4,[role="heading"],span,div[dir="auto"]')) {
    if (node.closest('header, nav, [role="navigation"], [hidden], [aria-hidden="true"]')) continue;
    if (node.matches(AVATAR)) {
      const row = readPerson(node);
      if (row) people.set(row.user.toLowerCase(), row);
    } else if (node.matches("a[href]")) {
      const user = userOf(node.getAttribute("href"));
      if (!user || people.has(user.toLowerCase()) || clean(node.textContent, 64).replace(/^@/, "").toLowerCase() !== user.toLowerCase()) continue;
      people.set(user.toLowerCase(), {
        user, url: ORIGIN + "/" + user + "/", avatar: null, verified: verifiedIn(node), name: null, button: null,
      });
    } else if (node.childElementCount <= 3 && !node.closest("a,button,[role=button]") &&
      /^(?:suggested for you|suggested accounts|suggestions for you|people you may know|discover people)$/i.test(clean(node.textContent, 40))) {
      suggested = true;
      break;
    }
    if (people.size >= limit) break;
  }
  return { rows: [...people.values()], suggested };
}

export function connectionsRoot(doc: Document) {
  return doc.querySelector('[role="dialog"]:has(input[aria-label="Search input"]), [role="dialog"]:has(a[href$="/followers/"])')
    ?? doc.querySelector('main, [role="main"]');
}

export const personRow = (avatar: Element) => rowOf(avatar, AVATAR, avatar.closest("main"));

function personBase(avatar: Element): string {
  const match = /^(.+)'s profile picture$/.exec(avatar.getAttribute("alt") ?? "");
  return match?.[1] ?? `u${hash(clean(personRow(avatar).textContent, 200))}`;
}

/** A person row's key: the username, with a place when the page shows the same person twice. */
export const personKey = (avatar: Element) => placed(avatar, avatar.ownerDocument.querySelectorAll(AVATAR), personBase);

export function readPerson(avatar: Element): PersonRow | null {
  const row = personRow(avatar);
  const user = /^([A-Za-z0-9._]{1,30})'s profile picture$/.exec(avatar.getAttribute("alt") ?? "")?.[1]
    ?? [...row.querySelectorAll("a[href]")].map(link => userOf(link.getAttribute("href"))).find(Boolean);
  if (!user) return null;
  const texts = [...row.querySelectorAll("span[dir=auto]")].filter(span => !span.querySelector("span[dir=auto]"))
    .map(span => clean(span.textContent, 120)).filter(text => text && text !== user);
  const button = [...row.querySelectorAll("button, [role=button]")].map(element => clean(element.textContent, 30))
    .find(text => /^(Follow|Following|Follow Back|Requested|Remove|Message)$/.test(text)) ?? null;
  return {
    user,
    url: `${ORIGIN}/${user}/`,
    avatar: imageUrl(avatar.getAttribute("src")),
    verified: verifiedIn(row),
    name: texts[0] ?? null,
    button,
  };
}

// ---- Activity -------------------------------------------------------------------------------

const PERIODS = /^(New|Today|Yesterday|This week|This month|Last 7 days|Last 30 days|Earlier|Older)$/;

/** An activity row: the pressable container around its time. */
export const activityRow = (time: Element) => time.closest("[data-pressable-container]") ?? rowOf(time, "abbr", null);

/** A row's trailing time, as the website writes it without an `abbr`: "2w", "Dec 04", "Nov 30, 2025". */
const TRAILING_TIME = /\s*\b(\d+[smhdw]|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}(?:, \d{4})?)\s*$/;

/**
 * Each activity row's anchor: its time (`abbr[aria-label]`) or, where the website writes the time
 * as plain text, the row's text. Rows under "Suggested for you" are suggestions, not activity.
 */
export function activityAnchors(doc: Document): Element[] {
  const times = [...doc.querySelectorAll("abbr[aria-label]")];
  if (times.length) return times;
  const suggested = [...doc.querySelectorAll("span, h2, h3, h4")].find(heading => /^Suggested for you$/i.test(clean(heading.textContent, 30)));
  return [...doc.querySelectorAll("[data-pressable-container]")]
    .filter(row => !row.parentElement?.closest("[data-pressable-container]") && !(suggested && before(suggested, row)))
    .map(row => row.querySelector("span[dir=auto]"))
    .filter((text): text is Element => text !== null && TRAILING_TIME.test(clean(text.textContent, 600)));
}

function activityBase(time: Element): string {
  const row = activityRow(time);
  return `a${hash(clean(row.textContent?.replace(/\d+[smhdw]\b/g, ""), 400) + (row.querySelector("img")?.getAttribute("alt") ?? ""))}`;
}

/** An activity row's key: a hash of its text, with a place for rows that read the same ("alice liked your post."). */
export const activityKey = (time: Element) => placed(time, activityAnchors(time.ownerDocument), activityBase);

export function readActivity(time: Element, id = activityKey(time), headings = time.ownerDocument.querySelectorAll("span, h2, h3, h4")): ActivityRow | null {
  const row = activityRow(time);
  // The heading the row is under: the last period heading before it.
  let period: string | null = null;
  for (const heading of headings) {
    if (!before(heading, row)) break;
    const text = clean(heading.textContent, 30);
    if (PERIODS.test(text) && !row.contains(heading)) period = text;
  }
  const textRoot = time.closest("span[dir=auto]") ?? row.querySelector("span:has(a)") ?? row;
  const parts = textParts(textRoot, 600, "abbr, button, svg, [role=button]");
  // A time written as plain text ends the row's text: it moves to `time`.
  const plain = time.tagName === "ABBR" ? null : TRAILING_TIME.exec(clean(textRoot?.textContent, 600))?.[1] ?? null;
  const last = parts[parts.length - 1];
  if (plain && last && !last.href) {
    const rest = last.text.replace(TRAILING_TIME, "");
    if (rest) parts[parts.length - 1] = { ...last, text: rest }; else parts.pop();
  }
  const profile = [...row.querySelectorAll("a[href]")].map(link => userOf(link.getAttribute("href"))).find(Boolean) ?? null;
  const target = [...row.querySelectorAll("a[href]")].map(link => postRef(link.getAttribute("href"))).find(Boolean);
  const images = [...row.querySelectorAll("img")];
  const thumb = images.find(img => !PROFILE_PICTURE.test(img.getAttribute("alt") ?? "") && img !== images[0]);
  return {
    id,
    period,
    parts,
    user: profile,
    avatar: imageUrl(images[0]?.getAttribute("src")),
    thumb: imageUrl(thumb?.getAttribute("src")),
    url: target ? `${ORIGIN}/${target.kind === "reel" ? "reel" : "p"}/${target.code}/` : profile ? `${ORIGIN}/${profile}/` : null,
    time: plain ?? (clean(time.textContent, 20) || null),
    button: [...row.querySelectorAll("button, [role=button]")].map(element => clean(element.textContent, 30))
      .find(text => /^(Follow|Following|Follow Back|Requested|Message)$/.test(text)) ?? null,
  };
}

// ---- Messages -------------------------------------------------------------------------------

/** An inbox row: a button holding the chat's title (`span[title]`) and its last activity (`abbr`). */
export const THREAD = ':is(div[role="button"], button, a[href^="/direct/t/"]):has(span[title]):is(:has(abbr), :has(time), [href^="/direct/t/"])';

export function directList(doc: Document, requests: boolean) {
  const rows = [...doc.querySelectorAll(THREAD)].filter(row => !row.querySelector(THREAD));
  const heading = [...doc.querySelectorAll('h1, h2, h3, [role="heading"], header span')]
    .find(node => /^(message requests|requests)$/i.test(clean(node.textContent, 80)));
  const chats = /^chats will appear here(?: after you send or receive a message)?[.!]?$/i;
  const empty = requests
    ? /^(?:no (?:new )?(?:message )?requests(?: yet)?|you (?:don['’]t have (?:any )?|have no )(?:message )?requests(?: right now)?|(?:new )?message requests (?:will )?(?:appear|show up) here)[.!]?$/i
    : /^no messages(?: yet)?[.!]?$/i;
  const blank = (requests || !rows.length) && [...doc.querySelectorAll('h1,h2,h3,h4,[role="heading"],span,p,div[dir="auto"]')]
    .some(node => {
      if (node.closest('button, [role="button"], [role="article"], a, [hidden], [aria-hidden="true"]')) return false;
      const text = clean(node.textContent, 120);
      return empty.test(text) || chats.test(text) && !rows.some(row => !row.closest('[role="navigation"]'));
    });
  if (requests && blank) return { rows: [], empty: true };
  if (requests && !heading || !requests && heading && !rows.length) return { rows: [], empty: false };
  const shown = requests ? rows.filter(row => !row.closest('[role="navigation"]') || heading?.closest('[role="navigation"]')?.contains(row)) : rows;
  return { rows: shown, empty: !shown.length && blank };
}

export function inboxScroller(doc: Document, last: Element) {
  for (let box = last.parentElement; box && box !== doc.body; box = box.parentElement) {
    if (box.clientHeight && /auto|scroll/.test(doc.defaultView?.getComputedStyle(box).overflowY ?? "")) return box;
  }
  return doc.scrollingElement;
}

export function threadId(row: Element) {
  const link = row.closest('a[href^="/direct/t/"]') ?? row.querySelector('a[href^="/direct/t/"]');
  return /^\/direct\/t\/([A-Za-z0-9_-]{1,80})\/?$/.exec(link?.getAttribute("href") ?? "")?.[1];
}

const threadTitle = (row: Element) => clean(row.querySelector("span[title]")?.getAttribute("title"), 120) || hash(clean(row.textContent));

/** The file name of a row's picture: stable for one chat while the CDN's signed query changes. */
function pictureName(row: Element): string {
  const src = row.querySelector("img")?.getAttribute("src") ?? "";
  try { return new URL(src, "https://www.instagram.com").pathname.split("/").pop() ?? ""; } catch { return ""; }
}

/**
 * An inbox row's key: the chat's title. The inbox shows no link to the chat, and the page module
 * reads only the DOM, so Instagram's own id for the chat is not available. When chats share a
 * title (two "Family" groups), the key adds the chat's picture, and only chats that also share a
 * picture fall back to their place among the alike rows.
 */
export function threadKey(row: Element): string {
  return threadKeys([...row.ownerDocument.querySelectorAll(THREAD)]).get(row) ?? threadTitle(row);
}

/**
 * Whether Instagram marks an inbox row unread: a label or a screen-reader text "Unread" on the row's
 * dot or preview. True when it does, null otherwise: a row without the mark is not known read.
 * Probe, not yet seen on a device.
 */
export function unreadMark(row: Element): true | null {
  for (const element of row.querySelectorAll("[aria-label]")) {
    if (/^(\d+\s+)?unread\b/i.test((element.getAttribute("aria-label") ?? "").trim())) return true;
  }
  for (const span of row.querySelectorAll("span")) {
    if (span.childElementCount === 0 && /^unread( message)?:?$/i.test((span.textContent ?? "").trim())) return true;
  }
  return null;
}

export function readThread(row: Element): ThreadRow | null {
  const title = clean(row.querySelector("span[title]")?.getAttribute("title"), 120);
  if (!title) return null;
  const preview = [...row.querySelectorAll("span[dir=auto]")].map(span => clean(span.textContent, 200))
    .find(text => text && text !== title && !row.querySelector("abbr")?.textContent?.includes(text)) ?? null;
  return {
    title,
    avatar: imageUrl(row.querySelector("img")?.getAttribute("src")),
    verified: row.querySelector('svg[aria-label="Verified"]') !== null,
    preview,
    time: clean(row.querySelector("abbr")?.textContent, 20) || null,
    thread: threadId(row),
    unread: unreadMark(row),
  };
}

export const MESSAGE = 'div[role="article"][aria-roledescription="message"]';

const messageId = (message: Element) => message.querySelector('[id^="double_tappable_id"]')?.id.replace("double_tappable_id.", "") ?? "";

/** A message's key: Instagram's id, or else a hash of its text with a place among alike messages (two "ok"). */
export function messageKey(message: Element): string {
  const id = messageId(message);
  if (id) return id;
  const base = (item: Element) => messageId(item) ? "" : `m${hash(clean(item.textContent))}`;
  return placed(message, message.ownerDocument.querySelectorAll(MESSAGE), base);
}

/**
 * Whether a message is the account's own. Instagram marks no sender on one's own messages; it
 * lays their row out reversed, so the message's parent is a `row-reverse` flex box, and a received
 * message's a `row` one. The style holds while Instagram hides a group of messages with
 * `display: none`, which it does as it loads and scrolls the chat. Without it, the side is the
 * bubble's place on the right, and null for a bubble that has no layout.
 */
function sideOf(message: Element, bubble: Element, width: number): boolean | null {
  const holder = message.parentElement;
  const style = holder ? message.ownerDocument.defaultView?.getComputedStyle?.(holder) : undefined;
  if (style?.display === "flex" && (style.flexDirection === "row" || style.flexDirection === "row-reverse")) return style.flexDirection === "row-reverse";
  const rect = bubble.getBoundingClientRect();
  return rect.width > 0 ? rect.left + rect.width / 2 > width / 2 : null;
}

/**
 * A message, on its side as `sideOf` measures it.
 * Text sits in a `div[dir=auto]` or, on a notice such as "Message unavailable", a `span[dir=auto]`;
 * the bubble's hidden label ("Like message") is never its text. A shared video draws Instagram's
 * own play icon (a relative `/images/` path) before its CDN thumbnail, so the image is the first
 * one from the CDN.
 */
export function readMessage(message: Element, id = messageKey(message), mine?: boolean | null): MessageView | null {
  const bubble = message.querySelector('[id^="double_tappable_id"]') ?? message;
  const text = [...bubble.querySelectorAll(":is(div, span)[dir=auto]")].filter(element => !element.closest("[hidden]"))
    .map(element => clean(element.textContent, 2000)).find(Boolean) ?? null;
  const image = [...bubble.querySelectorAll("img")].filter(img => !PROFILE_PICTURE.test(img.getAttribute("alt") ?? ""))
    .map(img => imageUrl(img.getAttribute("src"))).find(Boolean) ?? null;
  const unsupported = !text && !image ? (bubble.querySelector('audio,[aria-label*="Voice"]') ? "Voice message" : "Message") : undefined;
  if (mine === undefined) mine = sideOf(message, bubble, message.ownerDocument.documentElement.clientWidth);
  return { id, mine, text, image, ...(unsupported ? { unsupported } : {}) };
}

/** The chat's header: the `h2` title and, for a one-to-one chat, the profile link next to it. */
export function readThreadHeader(doc: Document): ThreadHeader | null {
  // The inbox stays in the page, hidden, as a navigation region with the account's own name in an h2.
  const outside = (element: Element) => !element.closest('[role="navigation"], nav');
  const title = clean([...doc.querySelectorAll("h2")].find(outside)?.textContent, 120);
  if (!title) return null;
  const link = [...doc.querySelectorAll("a[href]")].find(a => outside(a) && userOf(a.getAttribute("href")) !== null);
  return {
    title,
    user: link ? userOf(link.getAttribute("href")) : null,
    avatar: imageUrl(link?.querySelector("img")?.getAttribute("src")),
  };
}

// ---- Account --------------------------------------------------------------------------------

/** The bottom navigation: the smallest element holding the Explore and Reels links. */
export function navOf(doc: Document): Element | null {
  const explore = doc.querySelector('a[href="/explore/"]');
  const reels = doc.querySelector('a[href="/reels/"]');
  if (!explore || !reels) return null;
  let nav: Element | null = explore;
  while (nav && !nav.contains(reels)) nav = nav.parentElement;
  return nav;
}

/**
 * The signed-in username: the profile link of the navigation bar, whose picture is the account's.
 * `false` when the page shows Instagram's sign-in form, `null` when it shows neither.
 */
export function accountOf(doc: Document): { user: string; avatar: string | null } | false | null {
  const nav = navOf(doc);
  if (nav) {
    for (const link of nav.querySelectorAll("a[href]")) {
      const user = userOf(link.getAttribute("href"));
      const img = link.querySelector(AVATAR);
      if (user && img && img.getAttribute("alt") === `${user}'s profile picture`) {
        return { user, avatar: imageUrl(img.getAttribute("src")) };
      }
    }
  }
  // Adding another account opens a login dialog over the signed-in profile.
  // Its form alone does not prove that the current account has signed out.
  if (doc.querySelector('[role="dialog"] svg[aria-label="Instagram"]')) return null;
  const signIn = doc.querySelector('input[name="username"], input[name="email"]') && doc.querySelector('input[type="password"]');
  if (signIn || (!nav && doc.querySelector('a[href^="/accounts/login"]') && !doc.querySelector('a[href="/direct/new/"]'))) return false;
  if (!nav && doc.location?.pathname.startsWith("/direct/")) {
    // The recipient's heading is outside the inbox navigation. Never use it as the sender.
    const headings = doc.querySelectorAll('[role="navigation"] h2');
    const user = headings.length === 1 ? headings[0].textContent?.trim() : null;
    if (validUser(user)) return { user: user.toLowerCase(), avatar: null };
  }
  return null;
}

/**
 * Instagram's own failure text, such as "Sorry, this page isn't available." Instagram's error view
 * is the whole text alone in its own element, beside a "Go back to Instagram." link or a reload
 * button, so a caption, bio or message with the same words is not taken for an error.
 */
export function failureText(doc: Document): string | null {
  const main = doc.querySelector("main") ?? doc.body;
  if (!main || main.querySelector("article")) return null;
  const companion = [...main.querySelectorAll('a[href="/"], button, [role=button]')]
    .some(element => /^(Go back to Instagram\.?|Reload page|Try again)$/i.test(clean(element.textContent, 40)));
  if (!companion) return null;
  for (const element of main.querySelectorAll("h1, h2, span")) {
    if (element.closest("article, header, li, ul, a")) continue;
    const text = clean(element.textContent, 120);
    if (/^(Sorry, this page isn't available|Something went wrong|Page not found)\.?$/i.test(text)) return text;
  }
  return null;
}

/** A hashtag row of search: a link to the tag's page with the tag and its post count. */
export function readTag(link: Element): TagRow | null {
  const match = /^\/explore\/tags\/([^/]+)\/?$/.exec(link.getAttribute("href") ?? "");
  if (!match) return null;
  let tag: string;
  try { tag = decodeURIComponent(match[1]); } catch { return null; }
  const texts = [...link.querySelectorAll("span")].filter(span => span.childElementCount === 0).map(span => clean(span.textContent, 80)).filter(Boolean);
  return { tag: clean(tag, 100), posts: texts.find(text => /\bposts?$/i.test(text)) ?? null };
}

/** Compute duplicate suffixes once per pass, in the same order as placed(). */
function indexRows(rows: Iterable<Element>, base: (element: Element) => string) {
  const counts = new Map<string, number>();
  const keys = new Map<Element, string>();
  for (const row of rows) {
    const key = base(row);
    const place = counts.get(key) ?? 0;
    keys.set(row, place ? key + "~" + place : key);
    counts.set(key, place + 1);
  }
  return keys;
}

export function listIndex(doc: Document, main: Element | null) {
  return {
    grid: () => indexRows((main ?? doc).querySelectorAll("a[href]"), row =>
      postRef(row.getAttribute("href"))?.code ?? "g" + hash(row.getAttribute("href") ?? "")),
    people: () => indexRows(doc.querySelectorAll(AVATAR), personBase),
    activity() {
      const rows = activityAnchors(doc);
      const keys = indexRows(rows, activityBase);
      const headings = doc.querySelectorAll("span, h2, h3, h4");
      return { rows, key: (row: Element) => keys.get(row)!, read: (row: Element) => readActivity(row, keys.get(row), headings) };
    },
    messages() {
      const rows = [...doc.querySelectorAll(MESSAGE)];
      const width = doc.documentElement.clientWidth;
      const positions = new Map<Element, boolean | null>();
      const tops = new Map<Element, number>();
      for (const row of rows) {
        const bubble = row.querySelector('[id^="double_tappable_id"]') ?? row;
        const rect = bubble.getBoundingClientRect();
        if (rect.height > 0) tops.set(row, rect.top);
        positions.set(row, sideOf(row, bubble, width));
      }
      // The website virtualizes older groups inside a column-reverse container.
      // Sort the measured bubbles, not the ids or text of their contents.
      if (tops.size === rows.length) rows.sort((a, b) => tops.get(a)! - tops.get(b)!);
      const keys = indexRows(rows, row => messageId(row) || "m" + hash(clean(row.textContent)));
      const key = (row: Element) => messageId(row) || keys.get(row)!;
      return { rows, key, read: (row: Element) => readMessage(row, key(row), positions.get(row)) };
    },
  };
}

export function threadKeys(rows: Element[]) {
  const counts = new Map<string, number>();
  const titles = rows.map(row => threadId(row) ? "thread:" + threadId(row) : threadTitle(row));
  for (const title of titles) counts.set(title, (counts.get(title) ?? 0) + 1);
  const places = new Map<string, number>();
  return new Map(rows.map((row, i) => {
    const title = titles[i];
    if (counts.get(title) === 1) return [row, title];
    const picture = pictureName(row);
    const id = JSON.stringify([title, picture]);
    const place = places.get(id) ?? 0;
    places.set(id, place + 1);
    return [row, title + "#" + hash(picture) + (place ? "#" + place : "")];
  }));
}
