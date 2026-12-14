# Page modules

A page module is applet code that runs inside the website page, next to the Hacklet page agent. It turns what the website receives into records for the applet. This guide covers everything that reads the website: the module, its feeds, and the reads and watches the UI opens on a page. [Interactions](interactions.md) covers everything that acts on it, and the [SDK reference](sdk-reference.md#hackletsdkpage) lists every signature.

## The data path

Every list and record an applet shows travels one path:

1. The website loads its data with its own requests, or renders it into the document it serves.
2. The page module copies those responses with `page.net.tap`, or reads the parsed document with `page.onDocument`. Small pure functions, the normalizers, turn each response or document into records.
3. The module publishes the records to its feeds: readers declared with `feed()`.
4. The data layer opens a `feedStore` on each feed. Hacklet replays the last copy of a persisted feed at once, then sends what the page publishes ([the data layer](services-and-data.md#the-data-layer)).
5. The renderer draws from the stores and nothing else.

The module never issues a request of its own. A signed-in site sees exactly the traffic its own page makes: the module does not call the site's API, replay a request with other parameters, or read cookies or tokens to build one. When the applet needs data the page has not loaded, it moves the page there, with a navigation or a command that uses the site's own control, and the site makes the request. Writes and commands, the other half of a module, are in [interactions](interactions.md#writes) and [commands](interactions.md#commands).

`build.page` in `applet.json` names the module file, `src/page.ts`. Its default export is `definePageModule(...)` from `hacklet/sdk/page`:

```ts
import { definePageModule, feed, value } from "hacklet/sdk/page";
import { readAccount } from "./page/account";
import { readTimeline } from "./page/timeline";
import { FEEDS } from "./shared/feeds";

export default definePageModule({
  readers: {
    [FEEDS.home]: feed({ max: 400 }),
    account: value(readAccount),
  },
  start(page) {
    page.net.block({ types: ["image", "font"] });
    page.net.tap(["/api/timeline"], response => {
      if (response.status !== 200) return;
      let json: unknown;
      try {
        json = JSON.parse(response.body);
      } catch {
        return;
      }
      const timeline = readTimeline(json); // null for a shape it does not know
      if (!timeline) return;
      const first = !new URL(response.url).searchParams.has("cursor");
      page.feed(FEEDS.home).publish(timeline.records, { replace: first, complete: !timeline.more });
    });
  },
});
```

The data layer then opens the feed with `feedStore(hacklet.context("primary"), FEEDS.home)`. Keep normalizers in `src/page/` and feed names and record types in `src/shared/` ([project layout](getting-started.md#project-layout)).

## Choosing a source

Prefer the rendered DOM for a new read. Verify that the page actually shows the intended entity, query and owner. A changed URL alone cannot prove the old markup has gone. Use narrow readers and observe the container and its replacement boundary.

| Situation | Source and behavior |
| --- | --- |
| The page renders the fields | Read the smallest stable subtree. Register [document handling](#documents-as-a-source) and coalesce later edits with `readBatch`. |
| The page provides structured document data | Parse only the fields the screen needs. Validate their identity against the rendered page. |
| An existing feed needs rows the site removes or never draws | Keep its passive [response reader](#responses-as-a-source). Accept only replies the site already received for this scope. No direct API calls. |
| Sources overlap | Assign field ownership. A partial DOM row may fill missing fields. Absence from a virtualized list cannot delete an item. An unrelated reply cannot confirm a write. |

The timeline example above illustrates the passive case. For a new dynamic DOM feed, import `readBatch` from `hacklet/sdk/page`. Schedule on relevant mutations, disconnect the observer and cancel queued work on replacement. Verify the document and scope again after each asynchronous yield.

- Parse every source with a pure normalizer: a function from parsed JSON or a document to `{ key, value }` records and a `more` flag, with no access to anything else.
- Use a `value()` reader only for a small single value the DOM states and no response carries, such as the signed-in account ([when a value reader is still right](#when-a-value-reader-is-still-right)).
- `list()` and `one()` readers are deprecated, and `check` warns about each one. Do not write them.

## Start

`start(page)` runs once per document, at document start, before the agent says hello and before any watch opens. It runs synchronously; work that comes later happens in the handlers it registers. `page` is a `PageRuntime`:

| Member | What it does |
| --- | --- |
| `net.tap(patterns, handler)` | Calls `handler` with a copy of each of the page's own `fetch` and `XMLHttpRequest` responses whose final URL contains one of `patterns`, plain non-empty substrings such as `"/api/timeline"`. Returns an unsubscribe. |
| `net.block(rule)` | Cancels the page's requests of `rule.types` (`"image"`, `"media"`, `"font"`) and to `rule.urls` while the website is hidden ([blocking resources](#blocking-resources)). |
| `net.supported` | `false` on an engine without the tap and the block; both calls then do nothing. |
| `feed(name, key?)` | The `FeedHandle` of a `feed()` reader, with `publish` and `set`. A keyed feed needs `key`; any other feed throws on one. |
| `onDocument(handler)` | Calls `handler` with the parsed document, and again after each same-document navigation once the DOM has been quiet for 100 ms (at most 1 s after the navigation). Returns an unsubscribe. |
| `document`, `location` | The page's document and location. |

Make every tap in `start` itself, synchronously, never from a timer, an `onDocument` handler, a command or after an `await`. Only those taps receive the early responses:

- From document start, the engine keeps each response it can copy, up to 8 MiB of bodies in all. A response past that total is never delivered.
- The early window ends once `start` has run, or 10 s after document start if the agent has not run by then.
- When it ends, each tap made by then receives the kept responses that match it, in arrival order. A tap made later receives only responses that arrive after it.

The first response of a page usually arrives before anything else could subscribe, so a late tap misses the first screen's data.

If `start` throws, every feed that has not published fails with "The page module's start failed: …", so the screens show an error instead of loading forever. A later publish on a feed clears its error. A handler passed to `net.tap` or `onDocument` that throws is logged to the console and never disturbs the page.

## Feeds

`feed(options?)` declares a reader that the module fills itself. A watch on it emits what the module last published, and stays `loading` until the first `publish` or `set`. A feed keeps its state for the document's life, across same-document navigations, with or without an open watch, so a screen that opens later sees what arrived before.

| Option | Meaning |
| --- | --- |
| `shape` | `"list"` (default): keyed records in order, written with `publish`. `"value"`: one JSON value, written with `set`. |
| `keyed` | One state per entity, such as one thread per post id ([keys](#keys)). |
| `persist` | The applet's watches of this feed open with `persist`, so Hacklet replays the last copy, marked stale, at the next start. The data layer's `feedStore` must pass `persist: true` too; `check` warns when the two disagree. The mechanism and its limits are in [website state](services-and-data.md#website-state-is-kept-by-hacklet). |
| `max` | List feeds only: the most records the feed keeps ([limits](#limits)). |

### Publishing

`publish(records, options?)` writes a list feed. `records` are `{ key, value }` pairs in display order; `value` must be JSON data.

| Option | Meaning |
| --- | --- |
| `replace` | `true` (default): the records become the whole list. `false`: a merge. A record whose key the list already has replaces it in place, at its old position; every other record is appended at the end, in the given order. |
| `complete` | `false` while the website has more records to load, `true` at the end. Left out, a replace sets it to unknown and a merge keeps the previous value. |

`set(value)` writes a value feed. Watches receive the difference from what they last sent, and a record keeps its object identity in the UI while its value is unchanged.

Publish by these rules:

- **Only what the screen shows.** Publish only the records the screen draws, each with only the fields it draws. A record is not a copy of the site's response.
- **Never an unchanged list.** Compare before publishing and skip a publish whose records equal the last one. The watch would send nothing, but the page still serializes and compares every record.
- **Pages merge.** The response or document for the first page publishes with `replace: true`. Every later page publishes with `replace: false`, so it merges by key and keeps every earlier page. Set `max` high enough that a merge never trims: past `max`, a merge drops records from the start of the list, the earliest pages first. A feed lives as long as its document, so this holds for pages the document loads with requests; a site whose next page is a new document, as Hacker News's "More" is, starts the feed again ([loading more](interactions.md#loading-more)).
- **Say when the list ends.** Pass `complete: !more` with every publish, so the screen knows whether to offer loading more ([loading more](interactions.md#loading-more)).

`publish` throws on a value feed, an empty or repeated key, or a value that is not JSON data; `set` throws on a list feed or a value over `FEED_PUBLISH_BYTES_MAX`. Catch nothing here: a throw is a bug in the normalizer.

## Keys

- A record's key is the same string for the same thing across responses and reloads: the site's id for the post, never its position. The UI uses keys as row keys, and a merge relies on them to replace a record in place.
- Two records with one key in a publish throw. That is a bug in the normalizer.
- A keyed feed holds one state per entity key, usually the site's id too, such as a thread's post id or a search query. The module writes `page.feed(name, key)` and a watch reads `{ reader: name, key }`.
- The page keeps the 50 entity keys (`FEED_KEYS_MAX`) written or read last, and forgets the others.
- A watch id is a letter or digit followed by at most 63 letters, digits, `_`, `.`, `:` or `-`. `feedStore`'s default id is `name:key`, so a data layer that keys a feed by free text passes its own `id`, such as a short hash of the key.

```ts
page.net.tap(["/api/thread"], response => {
  const thread = readThread(response); // null for a failed or unknown response
  if (thread) page.feed(FEEDS.thread, thread.postId).publish(thread.records, { complete: !thread.more });
});
```

## Limits

| Limit | Value | What happens past it |
| --- | --- | --- |
| Records in a list feed | `max`, default `FEED_RECORDS_MAX` (150) | A replace drops records from the end; a merge drops them from the start |
| JSON of the whole list after a publish, or of one value | `FEED_PUBLISH_BYTES_MAX` (200,000 bytes) | The list is trimmed the same way; `set` throws |
| JSON of one record | `FEED_RECORD_BYTES_MAX` (48,000 bytes) | The record is dropped, with a console warning |
| Entity keys of a keyed feed | `FEED_KEYS_MAX` (50) | The key used longest ago is forgotten |
| One tapped response body | `NET_BODY_MAX` (4 MiB) | The response is not delivered |
| Records one watch sends | 5 × `limits.patchRecordsMax` | The watch sends the first ones and reports `truncated: true` |

`max` must be a positive integer; `definePageModule` sets no upper bound on it. In practice a list is bounded by the 200,000 bytes of JSON and by what one watch sends, so small records matter more than a large `max`. Set `max` to the most records a person reaches on that screen: a few hundred for a timeline they scroll through, the whole list for one the screen shows in full. A trimmed publish adds `feed.trim` and a dropped body adds `net.drop` to [the debug log](performance.md#the-debug-log).

### Large lists

- A watch snapshot larger than `limits.pageMaxBytes` is sent in parts for a feed, and fails with `PAGE_TOO_LARGE` for any other read.
- A JSON list read keeps at most its `limit` items, and never more than 5 × `limits.patchRecordsMax`.
- How the screen renders a long list is in [lists and images](performance.md#lists-and-images).

## Responses as a source

Most modern websites load their records with their own `fetch` or `XMLHttpRequest` calls. Tap them.

- **Take a census first.** Open the site on a debuggable Hacklet build, inspect its page from Chrome's remote inspector (`chrome://inspect`) on WebView or desktop Firefox's `about:debugging` on GeckoView, use the site as a person would, and list each request, its URL pattern and its response shape. The census decides the feeds.
- **Tap narrowly.** Tap the narrowest stable substring of the URL, such as an API path. One tap can serve several feeds: route each response by its operation or path to the normalizer that owns it.
- **Normalize strictly.** The normalizer validates every field, keeps `https:` URLs only, and turns unknown values into `null`, never into zero or an empty string.
- **Distrust every response.** A status other than 200, a body that does not parse, or a shape the normalizer does not know publishes nothing. Never publish an error over good data.
- **First page replaces, later pages merge** ([publishing](#publishing)).
- **Test the normalizers** with unit tests over saved responses with personal data removed.

What the tap copies, on both engines: the response's final URL, method, status and text body, for the document's own `fetch` and `XMLHttpRequest`. A response without a body, such as a 204, has `body: ""`. An `XMLHttpRequest` read as an `arraybuffer` or a `blob` is copied only when its content type is text, JSON, JavaScript, XML or a form. Each handler gets its own copy.

What it does not copy:

- bodies over 4 MiB, opaque cross-origin responses, event streams, WebSocket messages, and binary or media content;
- failed and aborted requests;
- the response that is the document itself (read it with `page.onDocument`);
- requests made inside frames, and requests a service worker or a web worker makes;
- anything outside the manifest's origins.

## Documents as a source

Some websites render their records on the server and change the document in place, as Hacker News does. Read the document:

```ts
import { definePageModule, feed } from "hacklet/sdk/page";
import { readStories } from "./page/stories";
import { FEEDS } from "./shared/feeds";

export default definePageModule({
  readers: {
    [FEEDS.stories]: feed({ persist: true, max: 120 }),
  },
  start(page) {
    page.net.block({ types: ["image", "font"] });
    let last = "";
    const publish = (doc: Document) => {
      const stories = readStories(doc);
      const json = JSON.stringify(stories);
      if (json === last) return; // never republish an unchanged list
      last = json;
      page.feed(FEEDS.stories).publish(stories.records, { complete: !stories.more });
    };
    page.onDocument(publish);
  },
});
```

The normalizer reads one parsed document and returns records, by the same rules as a response normalizer. Read embedded JSON the same way: find the element by a selector, parse its `textContent`, and normalize the result.

When the site changes the list in place after a person's action, such as a vote count, observe it with one `MutationObserver`:

- Observe the element that contains the list's rows, never `document.body` or `document.documentElement` with `subtree`.
- Use `readBatch(read)` from `hacklet/sdk/page`. Call `schedule()` on mutation and `cancel()` on teardown. It coalesces isolated changes into the next task and spaces repeated scans by at least 100 ms. Skip publication when nothing changed.
- Attach the observer again from `onDocument`, since a same-document navigation can replace the container.

```ts
let observer: MutationObserver | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
page.onDocument(doc => {
  observer?.disconnect();
  const container = doc.querySelector("table.itemlist > tbody");
  if (!container) return;
  observer = new MutationObserver(() => {
    timer ??= setTimeout(() => { timer = undefined; publish(doc); }, 100);
  });
  observer.observe(container, { childList: true, subtree: true, characterData: true });
});
```

A site can do both: render the first page into the document and load later pages with requests. Read the document for the first page and tap the requests for the rest. When `page.net.supported` is false, read every feed from the document.

## When a value reader is still right

`value(read, options?)` computes a JSON value from the whole document each time the page changes, and only while a watch or a read asks for it. Keep it for small single facts the DOM states and no response carries:

- readiness evidence for a route's `ready` read: `true` only when the content the screen needs is on the page;
- the signed-in account, from the page's own signed-in or signed-out markup;
- the state of a website form the applet fills, with `fields: true`.

A `value` reader is pure and synchronous: `read(doc, args)` receives the document and the read's `args`. Its options:

| Option | Meaning |
| --- | --- |
| `root` | Only a change under this selector reads it again; by default any change in the document does. Set it. |
| `dependsOn` | Selectors outside `root` whose changes also read it again. |
| `fields` | Also read again on `input` and `change` events. |
| `measure` | Also read again when an element changes size. |

```ts
import { value } from "hacklet/sdk/page";

/** The signed-in account's name, false when the page shows the login link, and null when it shows neither. */
export const account = value((doc: Document): string | false | null => {
  const me = doc.querySelector("#me")?.textContent?.trim();
  if (me) return me;
  return doc.querySelector("a[href^='login']") ? false : null;
}, { root: "#hnmain" });
```

Return `null` for a fact the page does not show. An account reader returns `false` only when the page shows the person is signed out; the router treats `null` as unknown ([routes in code](navigation.md#routes-in-code)). Recognize every signed-out page the site serves: the login link, a signed-out landing page, a sign-up wall, a consent page. When the site shows its own failure text, throw an `Error` with that text from the route's `ready` reader, so the route's status becomes `error` with the site's message.

## Locators

A locator says which element an operation acts on. It is plain JSON, resolved when the operation runs, so it stays valid when the website re-renders the element. The helpers come from `hacklet/sdk`:

| Helper | Locator | Finds |
| --- | --- | --- |
| `css(".titleline > a")` | `{ css }` | Elements matching a CSS selector |
| `role("button", "Reply")` | `{ role, name }` | Elements with an ARIA role whose accessible name contains the text |
| `text("More", { exact: true })` | `{ text, exact }` | The deepest elements whose text contains (or equals) the text |
| `record("stories", key, ".votearrow")` | `{ record, css }` | Inside one record's element of an open DOM list watch. Feed records have no element, so locate by the site's own ids instead |

Each helper takes the other keys as options:

| Key | Use |
| --- | --- |
| `within` | Search inside the first match of another locator |
| `has` | Keep only elements that contain a match of another locator |
| `nth` | Pick one match by index; `-1` is the last |
| `text` | With `css` or `role`, keep matches whose text contains it |
| `strict` | Fail with `AMBIGUOUS_TARGET` when more than one element matches |
| `pierce` | Also search open shadow roots |
| `frame` | Search inside a same-origin iframe; a cross-origin one fails with the reason `cross-origin-frame` |

```ts
import { css, role } from "hacklet/sdk";

const reply = role("link", "reply", { within: css('tr.comtr[id="41234570"]') });
const loginForm = css("form", { has: css("input[name=acct]") });
```

- Locate anything inside a list item by the site's own id for the item, such as an `id` attribute or a permalink, never by its position.
- Prefer `role` and visible text over class names that a website build renames. Text comparisons ignore case and collapse white space.
- A locator that matches nothing fails with `NOT_FOUND`; a record key no longer on the page fails with `TARGET_NOT_FOUND`. Several matches use the first unless the locator is `strict`.

## Reads

`context.read(spec)` returns a value once. Use it for a fact at the moment of a call, such as evidence before an input or a check in a test, never to poll the page; data arrives through feed watches.

| Spec | Value |
| --- | --- |
| `{ reader, args?, key? }` | The module's reader: a feed's current records or value (`key` names a keyed feed's entity), or what a `value` reader returns |
| `{ one, fields, measure? }` | One record, or `null` when `one` matches nothing |
| `{ list, key, fields, within?, virtualized?, limit? }` | `{ order, records, truncated?, complete? }`, every element `list` matches. For one-off checks only |

A field says where to look (`at`, a selector inside the element) and what to take. Build fields with `field.text(at)`, `field.ownText(at)`, `field.number(at)`, `field.url(at)`, `field.value(at)`, `field.checked(at)`, `field.visible(at)`, `field.rect(at)`, `field.exists(at)`, `field.count(at)` and `field.attr(name, at)`.

```ts
import { connect, css, field } from "hacklet/sdk";

const hn = (await connect()).context("primary");
const form = await hn.read<{ signedIn: boolean; title: string | null } | null>({
  one: css("form[action=comment]"),
  fields: { signedIn: field.exists("textarea[name=text]"), title: field.text("input[type=submit]") },
});
```

| Take | Value |
| --- | --- |
| `text` | Rendered text, white space collapsed, at most `max` characters (default and largest 2000) |
| `ownText` | The element's own text, without its children's |
| `number` | The first number in the text, thousands separators removed, or `null` |
| `url` | `href` or `src` as an absolute URL |
| `value` | A form control's value |
| `checked` | A checkbox or radio state, or `aria-checked`, `aria-pressed` or `aria-selected`; `null` when none applies |
| `visible` | Whether the element is rendered and not hidden |
| `rect` | `{ x, y, width, height }` in CSS pixels |
| `exists`, `count` | Whether `at` matches, and how many elements it matches |
| `attr` | An attribute's value, or `null` |

A field whose `at` matches nothing is `null`, so a missing score reads `points: null` rather than failing the read. `all: true` reads every match of `at` into an array, and `fields` in place of `take` reads a nested record. A list read's `key` must be unique and non-empty: two items with one key fail with `CONFLICT`.

### Protected values

The agent never reads a password, a hidden input, or a field whose `autocomplete` is `current-password`, `new-password`, `one-time-code` or `cc-*`. Their `value` reads `null`. A selector, in a locator or a field's `at`, may not test the `value` attribute: it fails with `INVALID_ARGUMENT`, because `[value^=a]` would reveal the value one character at a time. Input into those fields is in [protected fields](interactions.md#protected-fields).

## Watches

A watch keeps a read up to date. On a feed reader the page sends what the module publishes, as the difference from what it last sent. On a `value` reader or a JSON spec the agent observes the page, reads again what changed, and sends the result. Open feed watches through `feedStore` from `hacklet/sdk/data` ([the data layer](services-and-data.md#the-data-layer)); the handle underneath is `context.watch(id, spec, options?)`, with `when`, `persist` and `entity` options.

```ts
const stories = hn.watch<never, Story>("stories", { reader: "stories" }, { persist: true });
const stop = stories.subscribe(() => {
  const now = stories.get();
  if (now.status === "ready") console.log(now.order.length, "stories");
});
```

`get()` returns a `WatchValue`:

| Field | Meaning |
| --- | --- |
| `status` | `loading` until the first snapshot of the current page, then `ready` or `error` |
| `idle` | The URL matches none of the `when` guards, so the agent is not reading |
| `stale` | The data comes from an earlier copy of this page |
| `value` | A value feed's, a `value` reader's or a `one` read's value; `null` for a list |
| `order`, `records` | A list's keys in order and its records by key |
| `error` | The failure when `status` is `error`, such as a module whose `start` failed |
| `truncated` | The list has more items than the watch keeps |
| `complete` | As the module last published it; `undefined` when unknown |
| `view` | The page the data was read from |
| `updatedAt` | When the data last changed, or `null` without data |
| `bound` | Read from the page the context is on or going to; `false` for kept copies and before the first read |

- When the context starts a navigation (`navigate`, `back`, `forward`), every watch of the context shows at once what belongs to the destination: the kept copy of that history entry, `stale`, or an empty `loading` value. The first read of the new page makes the value `bound`.
- Records keep their object identity while their data is unchanged, so a UI can compare them by reference.
- Opening the same id with the same spec returns a handle to the same watch; the watch closes when every handle is closed. The same id with another spec throws `CONFLICT`.
- A context document allows `hacklet.limits.watchesMax` open watches, and the next fails with `QUOTA_EXCEEDED`. Open at most `limits.watchesMax − 5`, so the router's ready and account watches and the shell keep headroom.

### `when` and idle

`when` lists URL guards, `{ pattern, query? }`, in route syntax. While the URL matches none, the watch is `idle` and costs nothing; when it matches again, a fresh snapshot arrives. Give every `value` watch a `when` that names the pages it belongs to. A feed watch needs none: the module publishes only what the page in front of it received.

A single-page website changes its URL without loading a new document. The agent counts such a route change as a new view, waits for the DOM to settle, and sends a fresh snapshot, so records of the old route never mix with the new one.

### Stale data

- The client keeps the last ready copy of each watch per history entry, for up to `limits.historyEntriesMax` entries. Back to an entry, or a reload of the same URL, shows that copy at once with `stale: true` and `status: "loading"` until the new snapshot.
- When the page fails after it was ready, the watch keeps its data with `stale: true` and sets `error`.
- After the applet comes back from the background, every open watch whose `when` matches asks for a fresh snapshot. A patch that arrives out of order makes the client ask for one too.
- How a screen draws stale data is in [stale data and errors](native-feel.md#stale-data-and-errors).

## How a covered page runs

A website the applet covers does not need to draw, so where `limits.activity` is true Hacklet runs it at one of three levels:

| Level | The page | When |
| --- | --- | --- |
| Awake | Runs at full speed | While it loads and until the first data reaches an open watch; during a call, an input or a navigation and for a few seconds after; during a one-time grant; while the website is shown |
| Running | Scripts, requests and media run; nothing is drawn. On GeckoView the document is hidden to the website: timers fire at most about once a second, and animations and frame callbacks stop | While a watch of the page is open, and while the applet holds it |
| Resting | Timers and drawing are paused; the network and the page's state stay | The rest of the time |

- Every call, input and navigation wakes the page first, so an action works on the first tap. Nothing in the applet wakes a page.
- Once the first data reaches an open watch, the page drops from awake to running, so a page whose responses keep arriving keeps feeding its watches without drawing.
- The router holds the active context's page while its route loads and while a navigation it started is open.
- Contexts start one after another, the one on screen first; a `"start": "lazy"` context starts on first use ([lazy contexts](navigation.md#lazy-contexts)).
- Module code must not depend on `requestAnimationFrame`, `IntersectionObserver`, `document.hidden` or short timers: a resting page does not run them on time, and neither does a running page on GeckoView.
- The host reopens every subscribed watch in each new page of the context. A module never opens watches itself.
- For work the page does alone, such as playing music, hold it: `const release = context.hold()` keeps it running until `release()`, and `useHold(active)` does the same from a component. `hold("awake")` is full speed for at most 30 seconds ([holds](sdk-reference.md#holds)).

What a hidden page may cost, and how to keep it idle, is in [keep the hidden page cheap](performance.md#keep-the-hidden-page-cheap).

## Blocking resources

While the website is hidden it draws nothing, so cancel the downloads that only drawing uses:

```ts
page.net.block({ types: ["image", "media", "font"], urls: ["https://video.example.com/*"] });
```

- `types` cancels the page's images, audio and video, and fonts. `urls` cancels requests whose whole URL matches a pattern, where `*` matches any characters. The applet's screens still load the images the records name, since they run apart from the website.
- Each call replaces the whole rule, and `block({})` stops blocking. A module that lets the website play a video in place sets a narrower rule while it plays and the wider one again after.
- Hacklet lifts the rule while it shows the website, and the page loads what it had skipped, so the website is complete when the person looks at it.
- The document's own load is never cancelled, and neither is a request the page started before the rule was set.
- Never block scripts, styles or the site's API calls: the page would stop working, and the feeds with it.
- Do not block media a site fetches again when it fails, such as a video player that retries a segment: each failure starts another request. Leave `"media"` out of `types` for such a site and pause the hidden autoplay instead: in `start`, listen for `play` on the document in the capture phase and call `pause()` on the element unless `navigator.userActivation.isActive`.
- Never read an image's size, pixels or load state in the module: a blocked image has none.

## Website engines

An applet's websites run in Android WebView or in GeckoView, the engine of Firefox for Android. The person chooses the engine per applet in Applet info and can change it at any time; the applet's UI always runs in WebView. The same build runs on both, so module code assumes neither.

- Read the DOM and the responses the tap copies, and nothing else of the page. Do not read the website's JavaScript globals, prototypes it changed, or properties it put on elements: on GeckoView the module runs in a content-script world that does not see the page's own objects.
- Data the website embeds for its own scripts is DOM too: read the element's text and parse it.
- Do not branch on the user agent or the engine. A markup difference between the engines is a difference in the website, handled as any other variant.
- The engines keep separate sign-ins, so the signed-out path must work on both.
- On both engines, requests a service worker or a web worker makes are not tapped. A site that loads its records from a worker needs the document as its source.
- The tap wraps the page's `fetch` and `XMLHttpRequest`. The wrappers keep their names, lengths and native `toString`, but a page determined to find them could in principle.

## What check enforces

`hacklet applet check` bundles the module with esbuild, imports it in Node and checks it before the build. Keep top-level module code free of side effects: Node has no document. `check` runs your code, so check only applets you trust.

`definePageModule` fails the check with `PAGE_MODULE_INVALID` for:

- a default export not made by `definePageModule`;
- a reader or command name that does not match `^[A-Za-z][A-Za-z0-9_.-]{0,63}$`;
- a reader not made with `feed`, `value`, `list` or `one`;
- a feed `shape` other than `"list"` or `"value"`, a `keyed` or `persist` that is not a boolean, or a `max` on a value feed or one that is not a positive integer;
- a command or a `start` that is not a function.

It warns about:

- each `list()` and `one()` reader;
- a `page.feed("name")` call whose literal name no `feed()` reader declares;
- a feed whose `persist` differs from a `feedStore(context, name, { persist })` call with a literal name or `FEEDS.name`;
- a reader with an `async` function;
- a page script over its size budget ([budgets](performance.md#budgets)).

Each of the module's own files is checked line by line, skipping comments and the contents of strings. A line fails with `PAGE_MODULE_INVALID` when it:

- calls `fetch` or uses `XMLHttpRequest`; `page.net.tap` uses neither;
- calls `eval` or uses `new Function`;
- reads `document.cookie`, or uses `localStorage`, `sessionStorage` or `indexedDB`;
- reaches the website's JavaScript (`wrappedJSObject`, `unsafeWindow`, `cloneInto`, `exportFunction`, `__reactFiber`, `__reactProps`, `__vue__`, `__NEXT_DATA__`, `__NUXT__` and similar). Reading the text of `script#__NEXT_DATA__` by a selector string stays allowed;
- uses a browser extension API (`browser.runtime`, `chrome.storage` and similar);
- reads `navigator.userAgent`, `userAgentData`, `vendor`, `platform` or `appVersion`.

`check` fails with `DATA_LAYER_INVALID` when `src/page.ts` or a file under `src/page`, `src/shared` or `src/data` imports a UI framework or `hacklet/sdk/react`, or is a component file (`.tsx`, `.jsx`, `.vue`, `.svelte`).

These rules are a text lint, not a sandbox: they cover only files inside the applet directory and miss indirect uses. `check` proves the module loads and has the right shape; that its normalizers read correctly is proven by their unit tests and on the device against the live website ([verification](verification.md)).
