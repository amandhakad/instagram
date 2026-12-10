# Page modules

A page module is applet code that runs inside the website page, next to the Genesis page agent. It turns what the website receives into data for the applet, and it decides what to do when the applet asks the page to act. This guide covers the module itself; the [page control guide](page-control.md) covers the calls the UI makes, and the [SDK reference](sdk-reference.md#nirvanacpsdkpage) lists every signature.

## The data path

Every list and record an applet shows travels one path:

1. The website loads its data with its own requests, or renders it into the document it serves.
2. The page module copies those responses with `page.net.tap`, or reads the parsed document with `page.onDocument`. Small pure functions, the normalizers, turn each response or document into records.
3. The module publishes the records to its feeds: readers declared with `feed()`.
4. The applet's data layer opens a `feedStore` on each feed. Genesis replays the last copy of a persisted feed at once, then sends what the page publishes.
5. The renderer draws from the stores and nothing else.

The module never issues a request of its own to the website. A signed-in site sees exactly the traffic its own page makes; the module only copies what arrives. It does not call the site's API, replay a request with other parameters, or read cookies or tokens to build one. When the applet needs data the page has not loaded, it moves the page there, with a navigation or a command that clicks the site's own control, and the site makes the request.

`build.page` in `applet.json` names the module file. Its default export is `definePageModule(...)` from `@nirvanacp/sdk/page`:

```ts
import { definePageModule, feed, value } from "@nirvanacp/sdk/page";
import { readAccount } from "./page/account";
import { readTimeline } from "./page/timeline";
import { FEEDS } from "./shared/feeds";

export default definePageModule({
  readers: {
    [FEEDS.home]: feed({ persist: true }),
    [FEEDS.thread]: feed({ keyed: true, persist: true, max: 300 }),
    account: value(readAccount),
  },
  start(page) {
    page.net.block({ types: ["image", "media", "font"] });
    page.net.tap(["/api/timeline"], response => {
      if (response.status !== 200) return;
      let json: unknown;
      try {
        json = JSON.parse(response.body);
      } catch {
        return;
      }
      const timeline = readTimeline(json);
      page.feed(FEEDS.home).publish(timeline.records, { complete: !timeline.more });
    });
  },
});
```

The data layer then opens the feed with `feedStore(genesis.context("primary"), FEEDS.home, { persist: true })` (see [the data layer](services-and-data.md#the-data-layer)).

## `start`

`start(page)` runs once per document, before the agent says hello and before any watch opens. It is where the module taps responses, sets the block rule and subscribes to documents. It runs synchronously; work that comes later happens in the handlers it registers.

`page` is a `PageRuntime`:

| Member | What it does |
| --- | --- |
| `net.tap(patterns, handler)` | Calls `handler` with a copy of each of the page's own `fetch` and `XMLHttpRequest` responses whose final URL contains one of `patterns`, plain substrings such as `"/api/timeline"`. Returns an unsubscribe. |
| `net.block(rule)` | Cancels the page's requests of `rule.types` (`image`, `media`, `font`) and to `rule.urls` while the website is hidden. Each call replaces the rule, and `{}` stops blocking. |
| `net.supported` | False on an engine without the tap and the block; the calls then do nothing. |
| `feed(name, key?)` | The handle of a `feed()` reader, with `publish` and `set`. A keyed feed needs `key`; any other feed refuses one. |
| `onDocument(handler)` | Calls `handler` with the parsed document, and again after each same-document navigation once the DOM has been quiet for 100 ms (at most one second). Returns an unsubscribe. |
| `document`, `location` | The page's document and location. |

If `start` throws, every feed that has not published yet fails with "The page module's start failed: …", so the screens show an error instead of loading forever. A later publish on a feed clears its error.

## Feeds

`feed(options?)` declares a reader that the module fills itself. A watch on it emits what the module last published, and stays `loading` until the first `publish` or `set`. A feed keeps its state for the document's life, with or without an open watch, so a screen that opens later sees what arrived before.

| Option | Meaning |
| --- | --- |
| `shape` | `"list"` (the default): keyed records in order, written with `publish`. `"value"`: one JSON value, written with `set`. |
| `keyed` | One state per entity, such as one thread per post id. The module writes `page.feed(name, key)`, and a watch reads `{ reader: name, key }`. |
| `persist` | Says that the applet's watches of this feed open with `persist`, so Genesis replays the last copy, marked stale, at the next start. The declaration does nothing by itself: the data layer's `feedStore` must pass `persist: true` too, and `check` warns when the two disagree. |
| `max` | List feeds only: the most records the feed keeps, a positive integer. The default is `FEED_RECORDS_MAX` (150). |

### Publishing

`publish(records, options?)` writes a list feed. `records` are `{ key, value }` pairs in display order; `value` must be JSON data.

| Option | Meaning |
| --- | --- |
| `replace` | `true` (the default): the records become the whole list. `false`: a merge. A record whose key the list has replaces it in place, and the others are appended in the given order. Use it for the next page of a list and for responses that arrive together. |
| `complete` | `false` while the website has more records to load, `true` at the end. Left out, a replace sets it to unknown and a merge keeps it. |

Watches receive the difference from what they last sent, and a record keeps its identity in the UI while its value is unchanged. `set(value)` writes a value feed.

`publish` throws on a value feed, an empty or repeated key, or a value that is not JSON data; `set` throws on a list feed or a value over `FEED_PUBLISH_BYTES_MAX`. Catch nothing here: a throw is a bug in the normalizer, and it shows in the debug log.

### Keys

A key is the same string for the same thing across responses and reloads: the site's id for the post, not its position. The UI uses keys as row keys, and a merge relies on them to replace a record in place. Two records with one key in a publish is a bug in the normalizer.

A keyed feed's entity key is usually the site's id too, such as a thread's post id or a search query. The page keeps the 50 entity keys (`FEED_KEYS_MAX`) written or read last and forgets the others. A watch id has at most 64 letters, digits, `_`, `.`, `:` or `-`, so a data layer that keys a feed by free text, such as a search query, passes its own `id` to `feedStore`, for example a short hash of the key.

### Limits

| Limit | Value | What happens past it |
| --- | --- | --- |
| Records in a list feed | `max`, default `FEED_RECORDS_MAX` (150) | Records are dropped from the end, or from the start after a merge |
| JSON of one publish or one value | `FEED_PUBLISH_BYTES_MAX` (200,000 bytes) | As above for a list; `set` throws |
| JSON of one record | `FEED_RECORD_BYTES_MAX` (48,000 bytes) | The record is dropped, with a console warning |
| Entity keys of a keyed feed | `FEED_KEYS_MAX` (50) | The key used longest ago is forgotten |
| One tapped response body | `NET_BODY_MAX` (4 MiB) | The response is not delivered. The debug log has `net.drop` only when the body passed the limit as UTF-8 bytes; a longer one leaves no line |

Set `max` to what the screen needs. A timeline that the person scrolls through for a while can keep a few hundred records; a list the screen shows in full should keep that many.

## Responses as a source

Most modern websites load their records with their own `fetch` or `XMLHttpRequest` calls. Tap them.

- Find the calls first. Open the site on a debuggable Genesis build, use it as a person would, and list each request the page makes, its URL pattern and the response shape. This census decides the feeds.
- Tap the narrowest stable substring of the URL, such as an API path. One tap can serve several feeds: route each response by its operation or path to the normalizer that owns it.
- Write each normalizer as a pure function from parsed JSON to `{ key, value }` records and a `more` flag. It validates every field, keeps `https:` URLs only, and turns unknown values into `null`, never into zero or an empty string. It returns small records with exactly what the screens draw.
- Treat a response as untrusted. A status other than 200, a body that does not parse, or a shape the normalizer does not know publishes nothing; count it in the debug log. Never publish an error over good data.
- A response for the next page of a list merges (`replace: false`). A response for the first page replaces.

What the tap copies, on both engines:

- the response's final URL, method, status and text body, for the document's own `fetch` and `XMLHttpRequest`;
- responses that arrive between the document's start and `start`, kept up to 8 MiB for at most 10 seconds and replayed to the taps in order, so the first response of a page is not lost.
- Only the taps made while `start` runs get the kept responses. Call `page.net.tap` directly in `start`, never from a timer, an `onDocument` handler or a command.

What it does not copy: bodies over 4 MiB, opaque cross-origin responses, event streams, WebSocket messages, binary and media content, failed or aborted requests, the response that is the document itself (read that with `page.onDocument`), requests made inside frames, and requests a service worker or web worker makes. It runs only on the manifest's origins. A handler that throws is logged and never disturbs the page.

## Documents as a source

Some websites render their records on the server and change the document in place, as Hacker News does. Read the document:

```ts
import { definePageModule, feed } from "@nirvanacp/sdk/page";
import { readStories } from "./page/stories";
import { FEEDS } from "./shared/feeds";

export default definePageModule({
  readers: {
    [FEEDS.stories]: feed({ persist: true, max: 120 }),
  },
  start(page) {
    page.net.block({ types: ["image", "font"] });
    page.onDocument(doc => {
      const stories = readStories(doc);
      page.feed(FEEDS.stories).publish(stories.records, { complete: !stories.more });
    });
  },
});
```

The normalizer reads one parsed document and returns records, with the same rules as a response normalizer. When the site changes the document in place after a person's action, such as a vote count, observe the one container that holds the records with a `MutationObserver`, wait until it has been quiet for about 100 ms, and publish again. Observe nothing wider.

A site can do both: render the first page into the document and load later pages with requests. Read the document for the first page and tap the requests for the rest. A search box that the site serves from a separate API is tapped; when `page.net.supported` is false, read the results from the document instead.

## When a `value()` reader is still right

`value(read, options?)` computes a JSON value from the whole document each time the page changes, and only while a watch or a read asks for it. Keep it for small facts the DOM states and no response carries:

- readiness evidence for a route (`ready.home`): `true` only when the content the screen needs is on the page;
- the signed-in account, from the page's own signed-in or signed-out markup;
- the state of a website form the applet fills, with `fields: true`;
- a small read that needs arguments, through a command that returns a value.

A `value` reader is pure and synchronous. `read(doc, args)` receives the document and the read's `args`. The optional `root` selector limits which changes read it again; by default every change in the document does.

```ts
import { value } from "@nirvanacp/sdk/page";

/** The signed-in account's name, false when the page shows the login link, and null when it shows neither. */
export const account = value((doc: Document): string | false | null => {
  const me = doc.querySelector("#me")?.textContent?.trim();
  if (me) return me;
  return doc.querySelector("a[href^='login']") ? false : null;
});
```

Return `null` for a fact the page does not show. An account reader returns `false` only when the page shows the person is signed out, and the router treats `null` as unknown. Recognize every signed-out page the site serves: the login link, a signed-out landing page, a sign-up wall, a consent page. When the site shows its own failure text, throw an `Error` with that text from the route's `ready` reader, so the route's status becomes `error` with the site's message.

`list()` and `one()`, which read records out of the DOM on request, still exist for older applets, and `check` warns about each one. Do not write new ones: a DOM list re-reads the page on every mutation, breaks when the site's markup changes, misses rows a virtualized site has removed, and cannot show anything before the page has drawn. Publish a feed instead.

## Blocking resources

While the website is hidden, it does not need to draw, so a module can cancel the downloads that only drawing uses:

```ts
page.net.block({ types: ["image", "media", "font"], urls: ["https://video.example.com/*"] });
```

`types` cancels the page's images, audio and video, and fonts; `urls` cancels requests whose whole URL matches a pattern, where `*` matches any characters. The applet's own screens still load the images the records name, since they run apart from the website.

- Genesis lifts the rule while it shows the website, and the page then loads what it had skipped, so the website is complete when the person looks at it.
- The document's own load is never cancelled, and neither is a request the page started before the rule was set.
- Each call replaces the whole rule. A module that lets the website play a video in place, as a full-screen player does, sets a narrower rule while it plays and the wider one again after.
- Do not block scripts, styles or the site's API calls. The page would stop working, and the feeds with it.

## Writes

A write changes the person's account: a like, a vote, a follow, a post. A write runs as a command that clicks the website's own control in the page, so the site sends its own request with its own tokens. The module never sends one.

A write command follows four rules.

1. **Prove the target.** Click only when exactly one element proves, by the site's own ids or permalinks, that it is the thing the person tapped, and when the selector the click uses resolves to that element alone. A selector that reaches a quoted copy of the post, or two candidates, is a refusal.
2. **Fail closed.** When any proof fails, return a report that says why, and click nothing. The data layer may try another page that shows the target, never a guess.
3. **Offer a dry run.** With `dryRun: true`, the command locates the control and reports what it would click and the state the page shows, and clicks nothing. The report holds ids, selectors, counts and states, never page text.
4. **Confirm by the response.** After the click, the command waits for the site's own response to the write, copied by a tap, and reports whether it succeeded. The page's markup changing is not proof; the site may roll it back.

```ts
import { definePageModule, type CommandContext, type CommandSteps } from "@nirvanacp/sdk/page";

interface LikeArgs { id?: unknown; on?: unknown; dryRun?: unknown }
interface LikeReport { status: "would-click" | "satisfied" | "not-found" | "ambiguous" | "no-control" | "bad-args"; dryRun: boolean }

/** The site's answer to the last like the command started, copied by the tap in `start`. */
let answer: { id: string; ok: boolean } | null = null;

const POST = (id: string) => `article[data-post-id="${id}"]`;

function like(context: CommandContext<LikeArgs>, args: LikeArgs): LikeReport | CommandSteps {
  const dryRun = args?.dryRun === true;
  const id = typeof args?.id === "string" && /^\d{1,25}$/.test(args.id) ? args.id : null;
  if (id === null || typeof args?.on !== "boolean") return { status: "bad-args", dryRun };
  const on = args.on;
  const posts = context.document.querySelectorAll(POST(id));
  if (posts.length === 0) return { status: "not-found", dryRun };
  if (posts.length > 1) return { status: "ambiguous", dryRun };
  const control = `${POST(id)} [data-action="${on ? "like" : "unlike"}"]`;
  const shown = context.document.querySelectorAll(`${POST(id)} [data-action="${on ? "unlike" : "like"}"]`).length;
  if (shown === 1) return { status: "satisfied", dryRun };
  if (context.document.querySelectorAll(control).length !== 1) return { status: "no-control", dryRun };
  if (dryRun) return { status: "would-click", dryRun };
  answer = null;
  return {
    steps: [{ op: "click", target: { css: control, strict: true } }],
    until: () => answer?.id === id,
    deadlineMs: 8000,
  };
}

export default definePageModule({
  commands: {
    like,
    likeResult: () => answer,
  },
  start(page) {
    page.net.tap(["/api/like", "/api/unlike"], response => {
      const id = new URL(response.url).searchParams.get("id");
      if (id) answer = { id, ok: response.status === 200 };
    });
  },
});
```

The data layer then runs the write and shows it at once:

- **Optimistic state.** The row shows the new state as soon as the person taps, from an overlay the data layer keeps over the feed's record.
- **One write at a time.** Writes run in tap order, one after another, per applet. A second tap on a write that has not started replaces it.
- **Three outcomes.** `ok`: the site's response succeeded; the overlay stays until a fresh copy of the record agrees. `failed`: the command refused, or the response failed; the overlay rolls back and the screen says the action did not go through. `unknown`: the click ran and no response came within the deadline; keep the overlay, roll nothing back, and tell the person to check on the website.
- **Where it runs.** In the context whose page shows the target. When none does, a lazy context navigates to the target's own page and runs the command there (see [navigation](navigation.md#lazy-contexts)).

[Interactions](interactions.md#writes) covers the screen's side, and [verification](verification.md#writes) how to prove a write without acting on a real account.

## Commands

A command is a function of the page and the call's arguments. It runs synchronously and changes nothing itself; it returns what the agent should do.

```ts
type Command<A = any> = (context: CommandContext<A>, args: A) => unknown;
// CommandContext<A> is { document: Document; url: string; element: Element | null; args: A }
```

`element` is the element of the call's `target` locator, or `null` without one. `args` is the second parameter of `invoke`, and is also `context.args`.

| Return | Result of `invoke` |
| --- | --- |
| `{ satisfied: true }` | `{ outcome: "observed", noop: true }`. The wanted state already holds, so nothing runs. |
| `{ steps, until?, navigates?, deadlineMs? }` | The agent runs the steps with the rules of `run`. `until` is evidence, or a function of the document that returns `true` once the steps took effect. `deadlineMs` shortens the call's deadline. |
| Any other value | `{ outcome: "observed", value }`, with `undefined` sent as `null`. Use this for a report, a dry run or a read that needs arguments. |

A command that loads more of a list clicks the site's "more" control, or scrolls the page to its end, and returns `until` evidence that the tapped response for the next page was merged. The site sends its own request for the next page; the tap merges it.

| Failure | Code |
| --- | --- |
| No command of that name | `NOT_FOUND` |
| The command throws | `INVALID_STEPS`, with the thrown message |
| The command returns a promise | `INVALID_STEPS` ("A command must return synchronously") |
| The steps or `until` break the step rules | `INVALID_STEPS`, naming the command |

The steps fail as `run` does, for example with `TARGET_NOT_FOUND` or `DEADLINE`. `invoke` never rejects for these; the failure arrives as the result's `outcome` and `code`. A call wakes the page first, so commands run on an awake page. A command that waits for the site returns `until`; it runs no timer loop of its own, which a resting page would not run on time.

## Website engines

An applet's websites run in Android WebView or in GeckoView, the engine of Firefox for Android. The user chooses the engine per applet in Applet info and can change it at any time; the applet's UI always runs in WebView. The same build runs on both, so module code must not assume either engine.

- Read the DOM and the responses the tap copies, and nothing else of the page. Do not read the website's JavaScript globals, prototypes it changed, or properties it put on elements. On GeckoView the module runs in a content-script world that does not see the page's own objects.
- Data the website embeds for its own scripts is DOM too: read the text of a `<script type="application/json">` element and parse it.
- Do not branch on the user agent or the engine. A markup difference between the engines is a difference in the website, handled as any other variant.
- The engines keep separate sign-ins, so the applet's signed-out path must work on both.

Known differences and limits of the tap and the block:

- On both engines, requests a service worker or a web worker makes are not tapped: the tap sees only the `fetch` and `XMLHttpRequest` calls of the document itself. A site that loads its records from a worker needs the document as its source.
- A request the page started before `start` set the block rule is not cancelled.
- The tap wraps the page's `fetch` and `XMLHttpRequest`. The wrappers keep their names, lengths and native `toString`, but a page determined to find them could in principle.

## Layout and the seam

Keep the module's code in three framework-free folders:

| Folder | Holds |
| --- | --- |
| `src/page/` | Normalizers and page helpers: pure functions from a response or a document to records, and the module's commands. |
| `src/shared/` | Feed names, record types and small pure helpers that both the module and the data layer import. |
| `src/data/` | The data layer: feed stores, derived stores, writes and presentation. It runs in the UI, but imports no UI framework. |

`src/page.ts` is the module entry that `build.page` names. `check` fails with `DATA_LAYER_INVALID` when `src/page.ts` itself or a file under `src/page`, `src/shared` or `src/data` imports a UI framework (React, Preact, Vue, Svelte, Solid, Lit, Angular and others, or `@nirvanacp/sdk/react`), or is a component file (`.tsx`, `.jsx`, `.vue`, `.svelte`). The renderer imports the data layer; nothing in these folders imports the renderer. See [patterns](patterns.md#layout).

## What `check` enforces

`let-applet check` bundles the module with esbuild, imports it in Node and checks it before the build.

- The default export must come from `definePageModule`, or the check fails with `PAGE_MODULE_INVALID`. `definePageModule` rejects names that do not match `^[A-Za-z][A-Za-z0-9_.-]{0,63}$`, readers not made with `feed`, `value`, `list` or `one`, a `feed` `max` that is not a positive integer, commands that are not functions, and a `start` that is not a function.
- It warns about each `list()` and `one()` reader, about a `page.feed("name")` call whose literal name no `feed()` reader declares, about a feed whose `persist` differs from a `feedStore(context, name, { persist })` call with a literal name or `FEEDS.name`, about a reader with an `async` function, and when the page script is over 100 KiB gzip.
- Each of the module's own files is checked line by line, skipping comments and the contents of strings. A line fails with `PAGE_MODULE_INVALID` when it:
  - imports a UI framework or `@nirvanacp/sdk/react` (reported as `DATA_LAYER_INVALID`);
  - calls `fetch` or uses `XMLHttpRequest` ("page modules issue no requests of their own (they may copy the website's own responses with page.net.tap)"). `page.net.tap` reads the page's own responses without either and passes the check;
  - calls `eval` or uses `new Function`;
  - reads `document.cookie`, or uses `localStorage`, `sessionStorage` or `indexedDB` ("page modules keep no storage");
  - reaches the website's JavaScript (`wrappedJSObject`, `unsafeWindow`, `cloneInto`, `exportFunction`, `__reactFiber`, `__reactProps`, `__vue__`, `__NEXT_DATA__`, `__NUXT__` and similar). Reading the text of `<script id="__NEXT_DATA__">` by a selector stays allowed;
  - uses a browser extension API (`browser.runtime`, `chrome.storage` and similar);
  - reads `navigator.userAgent`, `userAgentData`, `vendor`, `platform` or `appVersion`.
- These rules are a text lint, not a sandbox. They cover only files inside the applet directory and miss code that reaches an API indirectly. Treat them as a guard against mistakes.

Keep top-level module code free of side effects: `check` imports the module in Node, where there is no document. `check` runs your code, so check only applets you trust.

## Trying it

The tools cannot run a module against a saved page. `check` proves the module loads and has the right shape; that its normalizers read correctly is proven on the device against the live website, and by unit tests of the normalizers over saved responses with personal data removed. To see the page's requests and try selectors, open the context's page on a debuggable Genesis build in Chrome's remote inspector (`chrome://inspect`) on WebView, or in desktop Firefox's `about:debugging` over USB on GeckoView. The applet's debug log shows each feed's publishes and each dropped response.
