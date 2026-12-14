# SDK reference

This kit matches the `hacklet` version it was released with, and the manifest schema, bundle format, protocol and page control API in the [compatibility table](#compatibility). The SDK has five public entry points:

| Import | Runs in | Use it for |
| --- | --- | --- |
| `hacklet/sdk` | The UI | The client. It connects, drives contexts, watches pages, and gives storage, services, notifications and the locator and field builders. It uses no UI framework. |
| `hacklet/sdk/page` | The website page | The page module with its feeds, readers, commands and `start` (see [page modules](page-modules.md)). |
| `hacklet/sdk/data` | The UI | The data layer: feed stores, derived stores, a shared scheduler and entity tables. It uses no UI framework (see [the data layer](#hackletsdkdata)). |
| `hacklet/sdk/router` | The UI | The optional router helper for routes, screens, Back and when the website shows. |
| `hacklet/sdk/react` | The UI | React bindings over the client, the router and the data layer's stores. React and React DOM `^19.3.1` are optional peer dependencies, needed only for this entry. |

Nothing else is public. The page module and the data layer (`src/page`, `src/shared` and `src/data`) must not import `hacklet/sdk/react` or a UI framework (see [page modules](page-modules.md#what-check-enforces)). If a feature needs something these exports cannot do, describe the missing capability instead of reaching into the bridge. The [protocol guide](protocol.md) describes what these calls send, and [page modules](page-modules.md) and [interactions](interactions.md) explain how to use them on a live page.

## Manifest (`applet.json`)

```json
{
  "schemaVersion": 6,
  "id": "example-reader",
  "name": "Example",
  "origins": ["https://example.com"],
  "foreground": { "kind": "web", "entry": "index.html" },
  "contexts": [
    { "id": "primary", "startUrl": "https://example.com/" },
    { "id": "me", "startUrl": "https://example.com/account", "start": "lazy" }
  ],
  "capabilities": { "storage": true, "services": [{ "id": "bookmarks", "config": "backend/service.json" }] },
  "shell": { "accent": "#ff6600", "icon": "assets/icon.png" },
  "build": { "foreground": { "entry": "src/main.tsx" }, "page": "src/page.ts" }
}
```

| Field | Rule |
| --- | --- |
| `id` | `[a-z0-9-]+`, at most 64 characters, as are context and service ids. Never change it after install, because storage and service credentials are keyed by it. |
| `name` | Shown in the launcher and on the launch splash. |
| `origins` | Exact `https://host` origins with an optional port and no path, in the form a browser writes them: lowercase, without the default port `:443`. The page agent runs only on these. |
| `foreground` | `kind` is always `web`. `entry` is the UI's HTML file inside the bundle, usually `index.html`. |
| `contexts` | One or more website sessions, each `{ id, startUrl, start? }` with `startUrl` on a declared origin. The first context is active at launch. Each context keeps its own history. `start: "lazy"` starts a context's page the first time the applet uses it, instead of at launch; the first context cannot be lazy. Use one context by default; each one is a live website in memory, and `check` warns above 3 (see [navigation](navigation.md#lazy-contexts)). |
| `capabilities.storage` | Enables document storage for this applet. |
| `capabilities.services` | HTTPS backends. `config` points at the service file that the tools use (see [services and data](services-and-data.md)). |
| `capabilities.notifications` | Optional. `{}` lets the UI notify the user with `hacklet.notifications.post`. Adding `service` (a declared service id) and `path` (starting with one `/`) also has the shell ask that service for news in the background, about every `intervalMinutes` (an integer from 15 to 1440, default 60). `service` and `path` go together. See [notifications](services-and-data.md#notifications). |
| `shell.accent` | `#rrggbb` brand color. The shell fills the applet's home-screen shortcut and Recents icon with it, and draws the first letter of `name` on it when there is no `shell.icon`. |
| `shell.icon` | Optional. A PNG under `assets/` (`assets/icon.png`), square, 192 to 1024 px on a side and at most 256 KiB. Use original artwork the applet may use, not the website's logo copied from its pages. The launcher, launch splash, home-screen shortcut and Recents card show it; the shell places it inside the adaptive icon's safe zone on the accent color, so keep the art's own background transparent or matching. `check` fails at `/shell/icon` when the file is missing, not a PNG, not square or out of range. |
| `build.foreground` | `{ entry }`, a source file the tool bundles with esbuild, or `{ command, dir }`, a command that writes the built UI into `dir`. See [frameworks](frameworks.md). |
| `build.page` | Optional. The page module file, bundled into `page.js` with the page agent. |
| `build.check` | Optional. A type check command that replaces `tsc -p tsconfig.json --noEmit`. |

The `build` section stays out of the bundled manifest. Routes and screens are code (see [`hacklet/sdk/router`](#hackletsdkrouter)). A manifest that still has `routes`, `foreground.screens` or `adapter` fails with one message that says where each moved. Unknown fields are errors. `hacklet applet check` reports each error with a JSON pointer such as `/contexts/1/startUrl`.

## `hacklet/sdk`

### Connecting

| Export | Signature | Purpose |
| --- | --- | --- |
| `connect` | `connect(options?: ConnectOptions): Promise<Hacklet>` | Connects the UI document to Hacklet. Rejects with `PROTOCOL_MISMATCH` when Hacklet speaks another protocol. |
| `ConnectOptions` | `{ transport?: Transport; url?: string }` | The WebView bridge and `location.href` by default. |
| `Hacklet` | interface | The connected applet, described below. |
| `openSession` | `openSession(transport: Transport, url: string): Promise<Session>` | The raw message session under `connect`, for tools and tests. |
| `Session` | interface | `bound`, `retired`, `request(method, params?, options?)` and `on(name, handler)`. |
| `webViewTransport` | `webViewTransport(bridge?): Transport` | The transport over the bridge that Hacklet installs in the UI WebView. Throws `NOT_READY` outside Hacklet. |
| `Transport` | `{ send(text); onMessage(listener); close() }` | A message channel. Implement it to run the client against something other than the WebView. |

```ts
import { connect } from "hacklet/sdk";

const hacklet = await connect();
document.getElementById("root")!.textContent = hacklet.manifest.name;
hacklet.ready();
```

`Hacklet` has these members:

| Member | Purpose |
| --- | --- |
| `appletId`, `revision`, `manifest`, `limits`, `compat` | The installed applet, its bundled manifest, the host's limits and its compatibility values. |
| `contextIds` | The declared context ids, in manifest order. |
| `context(id?)` | The `ContextHandle` of a context, the first one by default. |
| `forgetCached(contextId?)` | Forgets the page values Hacklet kept to show before a page reads, in memory and on the phone, of one context or every context. `ContextHandle.forget` does it for its context too. |
| `entities` | `EntityStore` | The records that watches with `entity` filed, from every context: `get(kind, key)`, `subscribe(kind, key, listener)`, `put(kind, key, record, at)` and `clear()`. A newer `at` (the value's `updatedAt`) wins. It is in memory only and keeps `ENTITIES_MAX` (2000) entries, dropping the ones put least recently. `ContextHandle.forget` clears it. |
| `setActiveContext(id)` | Tells Hacklet which context the applet shows now, so it never discards that context's page and restores it when it was discarded. The router calls it; an applet without the router calls it once at start, for the context it shows first, and again on each switch, because until then Hacklet may discard any idle page, the shown one included. Sent only where `limits.discard` is true, and only when it changed. When Hacklet discards an idle context's page, the context becomes unbound and loading, and its watches keep their data, `stale`, until the restored page reads (see [protocol](protocol.md#activity)). |
| `website` | Shows and hides a context's website (see [Website](#website)). |
| `onBack(handler)` | Handles Android Back. The newest handler runs first, and the first that returns `true` consumes Back. When none does, Hacklet leaves the applet. Handlers answer at once. |
| `leave()` | Leaves the applet, after a consumed Back that asked the person first. |
| `saved`, `save({ router?, app? })` | State kept when Hacklet recreates the UI. `save` replaces each key given, debounced by 500 ms. |
| `storage` | Document storage (`Storage`). |
| `services.request(serviceId, path, { method?, body? })` | Calls a declared backend service. |
| `notifications.post(input)` | Notifies the user (see [Notifications](#notifications)). |
| `notifications.enable()` | Turns the applet's notifications on after a tap; resolves with whether they are on (see [User actions](#user-actions)). |
| `files.pick(options?)`, `files.release(ids)` | Lets the user pick files, and lets go of them (see [User actions](#user-actions)). |
| `downloads.save({ context, url, filename? })` | Saves a file to Downloads after a tap. |
| `share({ title?, text?, url? })` | Opens Android's share sheet after a tap. |
| `links.openExternal(url)` | Opens a link in another app after a tap. |
| `ready()` | Reports the first layout. The shell then shows the UI. |
| `onResume`, `onSuspend`, `onRetired` | The applet came back, is going to the background, or this UI was closed. Each returns its unsubscribe function. |
| `retired` | `true` once the UI was closed. |
| `debug(ev, d?)` | Records `app.<ev>` in the applet's debug log while the user has the log on, and does nothing otherwise. `d` holds names, counts, durations and codes, never page text, stored data or typed text. |

### Contexts

`hacklet.context(id)` returns a `ContextHandle`. [Page modules](page-modules.md#reads) explains reads and watches, and [interactions](interactions.md#input) explains inputs, evidence and their results.

| Export | Purpose |
| --- | --- |
| `ContextHandle` | One context, with its state, its navigation, and the page agent in its current document. |
| `ContextState` | `{ id, url, generation, view, bound, loading, index, canGoBack, canGoForward, error }`. |
| `CallOptions` | `{ timeoutMs? }` for a call that reads. |
| `InputCallOptions` | `{ timeoutMs?, force?, input?, until?, expect?, navigates? }` for an input. |
| `Expect` | `{ url?, notUrl?, read? }`, which judges the page an input leads to. |
| `PendingInput` | `{ op, args }` of an input that has not settled. |
| `Watch` | `{ id, get(), subscribe(listener), resync(), close() }`. |
| `WatchOptions` | `{ when?: UrlGuard[]; persist?: boolean; entity?: EntitySpec }`. With `when`, a value watch reads only on matching URLs; a feed watch ignores it. With `persist`, Hacklet also keeps its last value on the phone for up to 7 days, to show on the next start. Both are part of the watch's specification. With `entity` (`{ kind, key? }`), each record the watch presents or receives, bound or not, is filed in `hacklet.entities` under `kind` and its record key, or the value of its field `key`; a `one` read is filed only with `key`. |

| `ContextHandle` member | Signature |
| --- | --- |
| State | `id`, `state`, `subscribe(listener)`, `navigation`, `onNavigated(listener)` |
| Navigation | `navigate(url, { mode?, sameDocument?, linkHint? })`, `back(steps?)`, `forward()`, `reload()` |
| Reads | `info()`, `read(spec)`, `inspect(target)`, `wait(condition, timeoutMs)`, `scroll(to, { target? })` |
| Inputs | `click(target, { gesture?, count?, at? })`, `longPress(target, { ms?, at? })`, `hover(target)`, `unhover()`, `focus(target)`, `blur(target)`, `fill(target, value)`, `type(target, text)`, `press(key, { target?, modifiers? })`, `select(target, { values?, labels? })`, `check(target, checked)`, `submit(target)`, `attachFiles(target, files, { via? })` |
| Sequences | `run(steps, { until?, navigates?, expect?, deadlineMs? })`, `invoke(command, args?, CommandOptions)`, `command(command, args?, CommandOptions)` |
| Pending | `pending(target?)`, `subscribePending(listener)`, `cancel()` |
| Watches | `watch(id, spec, { when? })`, `resync()`, `forget({ current?, keepInputs?, retireSource? })` |
| Grants | `allow(grant): Promise<GrantResult>`, `onGrantEnded(listener)`; see [User actions](#user-actions) |
| Holds | `hold(level?: ActivityLevel): () => void`; see [Holds](#holds) |
| Raw | `call(op, args?, options?)` sends one page agent operation as is. |

`resync()` asks every open watch of the context for a fresh snapshot. `forget()` drops the copies the watches kept of earlier history entries, and every entity, so none shows after the account changed; with `current: true` it also clears the data shown now. It settles the context's pending inputs as `unknown` with `CONTEXT_REPLACED`, unless `keepInputs` is true. Use `retireSource: true` when the old page could republish private data. This clears current data and blocks that document. Navigate active contexts to a fresh safe URL. Leave unused contexts lazy.

A watch Hacklet refuses to open, such as one past `limits.watchesMax` (`QUOTA_EXCEEDED`), turns `error` with that code, never staying `loading`; with the debug log on it writes an `error` line naming the watch. Each navigation of the context asks again, so a watch refused while too many were open opens once others close. Close the watches a screen no longer shows: an applet keeps its open watches under `watchesMax` per context, the router's own ready and account watches included.

A closed watch keeps its copies: the context keeps up to 32 closed watches, dropping the one closed longest ago. Opening the same id with the same specification again shows the kept data at once, marked `stale` with `status: "loading"`, until the page sends a snapshot.

`navigate`, `back`, `forward` and `reload` reject with a `HackletError` when Hacklet refuses them, such as a URL outside the declared origins or a retired context. `sameDocument: true` first offers a same-origin URL to the website's own router with `pushState` (or `replaceState`) and a `popstate` event, and loads the URL when the page does not change within one second (see [navigation](navigation.md#one-history-per-context)). Inputs resolve to an `ActionResult` and never reject for a page failure. Reads reject with a `HackletError`. `at: { x?, y? }` puts a tap, mouse click or long press at a point inside the target, as fractions 0 to 1 of its box (default 0.5, the centre); `click` takes it only with `gesture: "tap"`, `gesture: "mouse"` or `input: "trusted"` (see [Page control](interactions.md#input)). Only `click` (a single tap), `hover`, `unhover`, `type` and `press` take `input: "trusted"`. It needs `limits.trustedInput`, and a context whose website is shown refuses it with `INPUT_UNAVAILABLE`. A trusted tap, key or text is accepted only from a call whose operation is `click`, `longPress`, `fill`, `type`, `press`, `select`, `check`, `submit`, `attachFiles`, `run` or `invoke`; from any other call it fails with `INPUT_UNAVAILABLE`. Trusted hover works from any call. One call sends trusted input at most 64 times, hover included, and the next one fails with `INPUT_UNAVAILABLE`. Input calls spend the context's input budget (`limits.inputBurst`, `limits.inputRefillMs`); one over it is `failed` with `RATE_LIMITED` and never reaches the page.

```ts
import { connect, css, field } from "hacklet/sdk";

const hacklet = await connect();
const context = hacklet.context("primary");
// The page module publishes the feed "stories" from its start.
const stories = context.watch<unknown, { title: string; link: string }>("stories", { reader: "stories" }, { persist: true });
stories.subscribe(() => {
  const { order, records } = stories.get();
  console.log(order.map(key => records[key]?.title));
});
const result = await context.click(css("a.morelink"), { navigates: true });
if (result.outcome !== "observed") console.warn(result.code, result.message);
```

### Watch values

| Export | Signature | Purpose |
| --- | --- | --- |
| `WatchValue` | interface | `{ status, idle, stale, value, order, records, error, truncated, complete, view, updatedAt, bound }`. `bound` is true when the value was read from the page the context is on or is going to; it is false for kept copies, values kept on the phone and while nothing has been read. From `navigate`, `back` or `forward` until the next page commits, a read of the page being left is never presented, also for a watch opened meanwhile, such as the next screen's. `value` holds a `one` or `value` read, and `order` and `records` hold a list. `complete` is `false` while a list's "more" link is present. `updatedAt` is when the data last changed, in epoch milliseconds. A value Hacklet kept from an earlier visit shows at once as `ready` and `stale`, with its `updatedAt`, until the page's own snapshot. |
| `createWatchStore` | `createWatchStore({ historyEntriesMax, emptyHoldMs? }): WatchStore` | The client side of one watch stream. `ContextHandle.watch` uses it, and a custom transport or test can too. `emptyHoldMs` is how long stale data (a kept value, a history copy after Back, the last data during a reload) stays on show after the page's own read came back empty; a context passes `limits.documentReadyMs`. `expect(url, index?)` tells the store the context is going to `url` (the history entry `index` for Back and Forward), so it shows that entry's kept copy or an empty `loading` value at once; `expect(null)` shows the current page's value again. `ContextHandle.navigate`, `back` and `forward` call it. |
| `WatchStore` | interface | `get`, `subscribe`, `emit`, `navigated`, `gone` and the other entry points of a stream. |
| `EmitResult` | `"applied" \| "ignored" \| "resync"` | What `WatchStore.emit` did with a message. |
| `emptyWatchValue` | `emptyWatchValue(): WatchValue` | The `loading` value before the first snapshot. |
| `watchStatus` | `watchStatus(value: WatchValue): DataStatus` | The one state a screen shows for a watch value. |
| `DataStatus` | `"empty" \| "loading" \| "fresh" \| "stale" \| "failed"` | `fresh`: data the page just read. `stale`: data shown while the page reads again, or kept from an earlier visit. `loading`: no data yet. `failed`: no data and an error. `empty`: the page read and has nothing, or the watch is idle. |

The client applies the watch updates that arrive in one frame together, so a screen renders once per frame, and it compares a large snapshot in slices that let input run between them.

### Locators and fields

The builders return the plain objects the protocol uses, so a locator written by hand and one built here are the same.

| Export | Signature | Builds |
| --- | --- | --- |
| `css` | `css(selector, options?)` | `{ css }` |
| `role` | `role(name, accessibleName?, options?)` | `{ role, name? }` |
| `text` | `text(value, options?)` | `{ text }`. Add `{ exact: true }` to match the whole text. |
| `record` | `record(watchId, key, selector?)` | The element of one record of an open DOM list watch (`{ list, key, fields }` or a `list` reader), optionally narrowed by `selector`. Feed records have no element, and a `record` locator on a feed's watch fails with `INVALID_ARGUMENT`; a command finds its target from the arguments. |
| `field` | `field.text`, `ownText`, `exists`, `count`, `number`, `url`, `value`, `checked`, `visible`, `rect`, each `(at?, options?)`, and `field.attr(name, at?, options?)` | One field of a read specification. `at` is a CSS selector relative to the record. |

A locator's `options` take the other locator fields `within`, `has`, `nth`, `frame`, `pierce`, `strict` and `exact`. A field's `options` take `all`, `fields` and `max`.

### Website

| Export | Purpose |
| --- | --- |
| `Website` | `hacklet.website`, with `state`, `show(contextId)`, `hide()`, `subscribe(listener)` and `on(event, listener)`. |
| `WebsiteState` | `{ shown: string \| null }`, the context whose website is on screen. |

`on` takes `viewWebsite` (View website in the menu), `done` (Done on the website bar) and `showContext` (a link from outside opened in a context). The listener gets the context id, or `null` for `viewWebsite` when the user chose it while the UI was shown: the UI then picks the context to show. Without a listener the client shows the website for `viewWebsite` (the first context for `null`) and `showContext`, and hides it for `done`. The router helper listens to all three, and shows its active context for `null`.

### Storage and services

| Export | Purpose |
| --- | --- |
| `Storage` | `get(collection, key)`, `list(collection, { afterKey?, limit? })`, `commit(batch)` and `onChanged(listener)`. The host implements it, and an applet may implement it over its own backend. |
| `StorageBatch` | `{ checks?, puts?, deletes? }`. A check with `expectedRevision: null` requires the document to be absent. |
| `StorageKey` | `{ collection, key }`. |
| `StorageChange` | `{ changes, namespaceRevision }`, given to `onChanged`. |
| `StoredDocument` | `{ key, value, revision, updatedAtMs }`. |
| `Services` | `hacklet.services`, with `request(serviceId, path, { method?, body? })`. |
| `ServiceResponse` | `{ status, body }`. HTTP error statuses arrive as responses. |
| `SavedState` | `{ router?, app? }`, as `hacklet.save` takes it. |
| `Notifications` | `hacklet.notifications`, with `post(input: NotificationInput): Promise<NotificationResult>`. |
| `NotificationInput` | `{ id, title, body?, url? }`. |
| `NotificationResult` | `{ posted: true }`. |
| `Files` | `hacklet.files`, with `pick(options?: FilesPick): Promise<PickedFile[]>` and `release(ids): Promise<void>`. |
| `FilesPick` | `{ accept?, multiple? }`. |
| `FileHandle` | `{ id, name, type, size }` of a picked file. |
| `PickedFile` | `FileHandle & { previewUrl }`. |
| `previewUrl` | `previewUrl(id): string`, the URL the applet UI shows a picked file at. |
| `Downloads` | `hacklet.downloads`, with `save(input: DownloadSave): Promise<void>`. |
| `DownloadSave` | `{ context, url, filename? }`. |
| `ShareInput` | `{ title?, text?, url? }`, as `hacklet.share` takes it. |
| `Links` | `hacklet.links`, with `openExternal(url): Promise<void>`. |
| `AttachVia` | `"input" \| "drop" \| "paste"`, how `attachFiles` hands files to the page. |
| `GrantKind` | `"fullscreen" \| "download" \| "window" \| "handoff" \| "location"`, the website feature a one-time grant allows. |
| `GrantResult` | `{ granted: true, expiresInMs }`, what `context.allow` resolves with; `expiresInMs` is 0 for a revealed context, which needs no grant. |
| `ActivityLevel` | `"running" \| "awake"`, the level a hold keeps a covered website at. |
| `GrantEnded` | `{ id, grant, used }`, what `onGrantEnded` hears: `used` when the page used the grant, otherwise it expired or a navigation, reveal, cover or popup cleared it. |

### Errors

| Export | Purpose |
| --- | --- |
| `HackletError` | An `Error` with a `code` from `ErrorCode`. |
| `ServiceError` | A service request the shell could not complete, with `CONFIGURATION_REQUIRED`, `AUTHENTICATION_FAILED`, `CERTIFICATE_FAILED`, `SERVICE_UNREACHABLE`, `DEADLINE`, `QUOTA_EXCEEDED` (while `limits.pendingRequestsMax` requests are open) or `SERVICE_FAILURE`. |
| `serviceMessage` | `serviceMessage(error): string` turns a service error into a sentence for people. |

### Shared types

These come from `hacklet/contracts` and describe what the calls send and answer.

| Type | Meaning |
| --- | --- |
| `ActionResult` | `{ outcome, code?, message?, completedSteps?, partial?, reason?, noop?, exhausted? }`, how an input ended. |
| `ActionOutcome` | `observed`, `failed`, `cancelled` or `unknown`. |
| `CallDetails` | How far a failed page call got (`dispatched`, `navigating`, `completedSteps`, `reason`). |
| `ElementState` | `attached`, `visible`, `hidden` or `detached`, for `wait` and evidence. |
| `ErrorBody` | `{ code, message, details? }`, the error a watch or call reports. |
| `ErrorCode` | Every error code (see [errors and limits](#errors-and-limits)). |
| `Evidence` | `{ target, state }` or `{ read }`, which shows an input took effect. |
| `Field`, `Fields` | A field of a read specification, and a record of them. |
| `InspectResult` | `{ count, first? }`, the value of `inspect`. |
| `Limits` | The host's limits, as `hacklet.limits` holds them. |
| `ListValue` | `{ order, records, truncated? }`, the value of a list `read` or a list feed. |
| `Locator` | How the agent finds elements. |
| `Manifest` | The bundled `applet.json`. |
| `NavigateMode` | `push` or `replace`. |
| `PageInfo` | The value of `info`, with the URL, title, ready state, view, scroll and viewport. |
| `PageOp` | The names of the page agent operations. |
| `ReadSpec` | `{ reader, args?, key? }` for a module's reader or feed (`key` selects the entity of a keyed feed), `{ one, fields }` or `{ list, key, fields }`. |
| `ScrollPosition`, `ScrollTo` | The value and the target of `scroll`. |
| `Step` | One step of `run`, or of a command's steps. |
| `UrlGuard` | `{ pattern, query? }`, a URL with the pattern syntax of routes. |
| `ViewId` | The logical page a watch value was read from. |

## `hacklet/sdk/page`

| Export | Signature | Purpose |
| --- | --- | --- |
| `definePageModule` | `definePageModule({ readers?, commands?, start? }): PageModule` | Checks the module's shape and marks it. The module file default-exports its result. `start(page)` runs once when the agent starts in a page, before any watch opens. |
| `feed` | `feed(options?: FeedOptions): FeedReader` | A reader whose data the module publishes from `start` with `page.feed(name)`. |
| `value` | `value(read: (doc, args?) => T, options?: ValueOptions): ValueReader` | A reader of any JSON value from the document, run when a watch asks: for a `ready` check, the signed-in state or a one-off read. |
| `list`, `one` | `list(options: ListOptions)`, `one(options: OneOptions)` | DOM list and single-record readers. Deprecated for screen data: `check` warns and suggests a `feed()` reader. |
| `startAgent` | `startAgent(module?: PageModule): void` | Starts the page agent. The generated page script calls it, and applet code does not. |
| `FeedOptions` | `{ shape?, keyed?, persist?, max? }` | `shape` is `"list"` (the default) or `"value"`. `keyed` holds one state per entity key. `persist` declares that the applet's watches keep the last copy on the phone; the data layer passes `persist` too. `max` is the most records a list feed keeps, a positive integer; the default is `FEED_RECORDS_MAX`. |
| `FeedReader` | type | What `feed` returns. |
| `PageRuntime` | `{ net, feed(name, key?), document, location, onDocument(handler) }` | What `start` receives. `onDocument` calls its handler with each parsed document and after each same-document navigation, once the DOM has settled. |
| `PageRuntime.net` | `{ tap(patterns, handler), block(rule), supported }` | `tap` copies the page's own fetch and XMLHttpRequest responses whose URL contains one of `patterns` and returns an unsubscribe; `block(rule)` cancels images, media, fonts or URL patterns the page would load; `supported` says whether this engine taps. See [page modules](page-modules.md#responses-as-a-source). |
| `NetResponse` | `{ url, method, status, body }` | A copied response; `body` is its text. |
| `BlockRule`, `BlockType` | `{ types?, urls? }`, `"image" \| "media" \| "font"` | What `net.block` cancels. Each call replaces the previous rule, and `{}` stops blocking. |
| `FeedHandle` | `{ publish(records, options?), set(value) }` | `page.feed(name, key?)`. `publish` sets a list feed's records, each `{ key, value }` in display order; `set` replaces a value feed's value. |
| `PublishOptions` | `{ complete?, replace? }` | `complete: false` while the site has more. `replace: false` merges the records into the feed instead of replacing it. |
| `PageRecordInput` | `{ key, value }` | One published record: its unique string `key` and its JSON `value`. |
| `FEED_RECORDS_MAX`, `FEED_PUBLISH_BYTES_MAX`, `FEED_RECORD_BYTES_MAX`, `FEED_KEYS_MAX`, `NET_BODY_MAX` | constants | The most records a list feed keeps when it names no `max` (150), the most JSON one feed holds (200,000 bytes), the most JSON one record holds (48,000 bytes), the most entity keys a keyed feed keeps (50), and the largest response body `tap` copies (4 MiB). |
| `ListOptions`, `OneOptions`, `ValueOptions` | types | Options of `list`, `one` and `value`. |
| `ListReader`, `OneReader`, `ValueReader`, `Reader` | types | What the builders return, and their union. |
| `Command` | `(context: CommandContext, args) => unknown` | A command. |
| `CommandContext` | `{ document, url, element, args }` | What a command receives. `element` is the call's `target`, or `null`. |
| `CommandSteps` | `{ steps, until?, navigates?, deadlineMs? }` | Steps a command returns for the agent to run. |
| `PageModuleDefinition`, `PageModule` | types | The argument and the result of `definePageModule`. |
| `Evidence`, `Locator`, `Step`, `ReadSpec`, `UrlGuard` | types | The shared types a module uses in its steps. |

The [page modules guide](page-modules.md) has the rules and examples.

## `hacklet/sdk/data`

The data layer between the client and a renderer. It imports no UI framework and runs in any renderer, or in Node for tests. See [implementation patterns](services-and-data.md#the-data-layer).

| Export | Signature | Purpose |
| --- | --- | --- |
| `Store` | `{ subscribe(listener), getSnapshot() }` | A value a renderer reads. `getSnapshot()` returns the same object until the data changes. React reads one with `useStore`. |
| `createScheduler` | `createScheduler(): Scheduler` | Collects changes and tells listeners once per animation frame, or after 100 ms when frames stop. Stores that share a scheduler change together. |
| `Scheduler` | `{ version, schedule(), listen(listener) }` | `version` grows at every flush. |
| `feedStore` | `feedStore<R, V>(context, name, { key?, persist?, scheduler?, id? }): FeedStore<R, V>` | A store over a page feed. It opens the watch `{ reader: name, key? }` under the id `name`, or `name:key` for a keyed feed; pass `id` when the key holds characters a watch id cannot. The last items and value stay while the watch has none from the current page, so a list never empties during a navigation. |
| `FeedStore` | `Store<FeedSnapshot> & { watch, close() }` | `close()` closes the watch. |
| `FeedSnapshot` | `{ status, keys, items, value, complete, truncated, updatedAt, error }` | What a screen shows. `status` is `loading` (nothing yet), `stale` (an earlier copy, or the page failed after data came), `ready` (the current page published it) or `error` (the read failed with nothing to show). `keys` and `items` are a list feed's, in page order, and keep their identity while their items do. |
| `FeedStoreOptions`, `FeedStatus` | types | The options and the status above. |
| `derived` | `derived(scheduler, compute(previous), equal?): Store<T>` | A store computed at most once per flush. While `equal` (default `Object.is`) holds, the previous snapshot is kept. |
| `sameItems` | `sameItems(a, b): boolean` | Two arrays hold the same items by reference, the usual `equal` of a derived list. |
| `createEntities` | `createEntities({ id, max? }): Entities<T>` | One object per entity id: `intern(entity)` returns the known object while its JSON is unchanged, `get(id)` and `size`. Past `max` (`ENTITIES_KEPT_MAX`, 3000, by default) the least recently interned entity is dropped. |

## `hacklet/sdk/router`

The router helper keeps the Hacklet presentation rules in code. Per context it decides whether the applet or the website shows, keeps overlay screens, orders Back and reports each route's status. It is optional. Without it the UI decides with `hacklet.website` and `hacklet.onBack`. See [navigation](navigation.md#when-the-website-shows).

| Export | Signature | Purpose |
| --- | --- | --- |
| `createRouter` | `createRouter(hacklet: Hacklet, options: RouterOptions): Router` | Starts the router over a connected client. |
| `RouterOptions` | `{ routes, screens?, account?, decide?, onError?, navigation?, viewTransitions? }` | The route table, the overlay screen ids, how to tell the signed-in state (`{ signedIn: ReadSpec, signInUrl?(url) }`), an optional replacement for the presentation rules, `onError` and `navigation` as the defaults of every route that sets none (`"applet"` and `"load"` when unset), and `viewTransitions: true` to cross-fade screen changes with the View Transitions API. Off by default; it never runs under reduced motion or while the website shows. Leave it off with a `ScreenStack`, which animates screens itself. |
| `RouterRoute` | `{ id, pattern, query?, screen?, context?, ready?, requiresAccount?, website?, onError?, navigation? }` | One route. The first route whose pattern and query keys match a URL wins. `ready` is a read whose truthy value means the page is ready. `screen` defaults to the route id. `navigation: "inPage"` asks the website to route to the URL in its page where `limits.inPageNavigation` is true; a page that then fails or misses its deadline is reloaded once (see [navigation](navigation.md#one-history-per-context)). |
| `Router` | interface | `state`, `version`, `subscribe`, `screen()`, `transition`, `status(contextId?)`, `presentation(contextId?)`, `revealed()`, `navigate`, `select`, `back`, `reload`, `viewWebsite`, `done`, `setLeaveGuard`, `onConfirmLeave`, `onScrollToTop`, `onDone`, `visit()` and `destroy`. |
| `NavigateTarget` | `{ url, context?, mode?, sameDocument?, linkHint?, skipGuard? }` or `{ screen, params?, mode?, skipGuard? }` | A website URL in a context, or an overlay screen (`push`, `replace` or `root`). `linkHint` is `"present"` or `"absent"`, whether the page shows a link to the URL (see [navigation](navigation.md)). `skipGuard: true` navigates without asking the leave guard, which the navigation clears. |
| `CurrentScreen` | `{ key, id, params, context, overlay, index }` | The screen to render. `key` is `context:index` for a history entry, with a suffix once the router replaced the entry with another page, and unique per overlay screen. `index` is the history index, or the position in the overlay (0 for its root); it is not enumerable, so a spread copy leaves it out. |
| `ScreenTransition` | `{ seq: number; kind: TransitionKind; from: CurrentScreen \| null; to: CurrentScreen \| null }` | `router.transition`: the latest screen change. Each change takes a greater `seq`; the first record is `{ seq: 0, kind: "none", from: null }`. |
| `TransitionKind` | `"none" \| "push" \| "pop" \| "replace" \| "select" \| "reveal" \| "cover"` | Deeper or back in a context's history or the overlay, a screen swapped in place, a tab switch (another context or an overlay root), the website shown over the applet, and the applet back over it. |
| `RouteStatus` | `{ status, routeId, params, stale, error, signedIn, url }` | A context's route status, one of `loading`, `ready`, `error`, `auth` or `unsupported`. |
| `RouterVisit` | `{ key, startedAt, from }` | `router.visit()`: the visit of the shown screen, which starts when its key changes. `startedAt` is the `Date.now()` of the call that started it; `from` is `navigate`, `select` or `back` for a call of the router or Android Back, `page` for a move the website made, and `start` for the first screen, counted from the router's creation. |
| `CoordinatorState` | `{ active, overlay, contexts, leaveGuard }` | `router.state`. |
| `RouterContextState` | type | One context in `router.state.contexts` (the core `ContextState`). |
| `Presentation` | `"custom" \| "website"` | What a context shows. |
| `Screen` | `{ key, id, params }` | An overlay screen in `router.state.overlay`. |
| `TableRoute` | type | A route as the coordinator reads it, the second parameter of `decide`. |

```ts
import { connect } from "hacklet/sdk";
import { createRouter } from "hacklet/sdk/router";

const hacklet = await connect();
const router = createRouter(hacklet, {
  // Screens read feeds for their own loading and error states, so the routes need no `ready` read.
  routes: [
    { id: "home", pattern: "/", screen: "feed", context: "primary" },
    { id: "item", pattern: "/item", query: ["id"], screen: "item" },
  ],
  screens: ["saved"],
  account: { signedIn: { reader: "account" } },
  // Explicit presentation: the website shows when the person asks, for sign-in, or for a URL without a screen; no timer decides.
  decide: (context, route) => {
    if (context.pin !== "none") return "website";
    if (context.url === null) return "custom";
    if (route === null || route.website) return "website";
    return context.page.status === "auth" ? "website" : "custom";
  },
});
router.subscribe(() => console.log(router.screen()?.id, router.status().status));
```

## `hacklet/sdk/react`

| Export | Signature | Purpose |
| --- | --- | --- |
| `mount` | `mount(element, options?: MountOptions): Promise<{ hacklet, router }>` | Connects, renders into `#root`, reports the first layout after two animation frames, and unmounts when Hacklet retires the UI. |
| `MountOptions` | `ConnectOptions & { container?, router?: RouterOptions }` | With `router`, `mount` creates the router helper. |
| `HackletProvider` | `<HackletProvider hacklet router?>` | Provides a client you connected yourself. |
| `useHacklet` | `useHacklet(): Hacklet` | The connected client. |
| `useContextState` | `useContextState(contextId?): ContextState` | A context's state. |
| `useStore` | `useStore(store): T` | A data-layer store's snapshot, re-rendering when it changes; a covered screen of a `ScreenStack` holds the update until it is in front, as `useWatch` does. Screens read their data this way. |
| `useWatch` | `useWatch(id, spec, { when?, persist?, context? }): WatchValue` | Opens a watch while the component is mounted, for a value reader such as an account name. Screen data comes from the data layer's feed stores instead. An equal `id` and specification share one watch. |
| `useWatchStatus` | `useWatchStatus(id, spec, { when?, persist?, context? }): DataStatus` | `useWatch` reduced to its [`DataStatus`](#watch-values), for a component that only picks the state to show. |
| `useRecord` | `useRecord(watchId, key, contextId?)` | One record of a list watch that a `useWatch` in the same provider has open. It re-renders only when that record changes. With feed stores, memoize rows by key instead. |
| `useScreenData` | `useScreenData({ watches, select, emptyWhen?, waitWhen?, seed?, context? }): ScreenData` | The watches of one screen and the one phase it shows. `watches` maps names to `ScreenWatch`es (`{ id, spec, when?, persist?, required? }`, `required` true by default); `select(values, seed)` builds what the screen draws from the values by name, `undefined` meaning nothing yet; `emptyWhen(values)` says that bound values of a ready page mean the page has nothing, and a screen whose required watch is a list must pass it: without it an empty read is `fresh`, drawn as an empty list, and the page stays held for as long as the screen is in front; `waitWhen(values)` is true while the page still owes the screen something although every required watch is bound, such as rows the website draws after the screen's first data, and the router holds the page for it as for a required watch (not in `empty`, `auth` or `error`); `seed()`, read once per visit, gives data known before the page answers. Returns `{ phase, data, refreshing, error }`. A visit is one screen key: once it reached `fresh` it stays `fresh`, with its last data and `refreshing`, while the page reads again. While the screen is in front and a required watch has no bound data, and `emptyWhen` has not proven the page empty, or `waitWhen` returns true, the router holds the page, also past the readiness deadline: awake for at most 30 seconds per visit, then `running` ([how a covered page runs](page-modules.md#how-a-covered-page-runs)). |
| `useEntity` | `useEntity<R>(kind, key \| undefined): R \| undefined` | The newest record of an entity that any watch with `entity` delivered, from any context, re-rendering only when it changes. A detail screen opened from a list draws the record it was opened from at once, as the `seed` of `useScreenData`. |
| `ScreenPhase` | `"auth" \| "seed" \| "loading" \| "stale" \| "fresh" \| "empty" \| "error"` | The first that applies: `auth` when the route needs a sign-in; `fresh` when every required watch has a bound, ready, current value; `empty` when it has and `emptyWhen` says so on a ready route; `fresh` again for a visit that was; `error` when the route or a required watch failed, with the data the next two would give; `stale` when `select` draws from kept values; `seed` when it draws from the seed; else `loading`. |
| `useCommand` | `useCommand(name, contextId?)` | Returns `(args?, options?: CommandOptions) => Promise<ActionResult & { value? }>` for a page module command. The promise never rejects. |
| `useBoundedCommand` | `useBoundedCommand(name, contextId?)` | Returns `(args?, options?: CommandOptions) => Promise<CommandResult>` for a page module command: `outcome` `done`, `failed` or `retry`, with `value`, `code`, `message` and the underlying `action`. It never rejects and settles within the deadline (see [page control](interactions.md#bounded-commands)). |
| `CommandOptions` | `{ target?, expect?, navigates?, deadlineMs?, onNavigate?, timeoutMs? }` | Options of a command call. `deadlineMs` (default and maximum `limits.actionTimeoutMs`) bounds the whole call; `timeoutMs` is its deprecated name. `onNavigate: "retry"` runs a command that did not reach the page again on the next bound page; `"cancel"`, the default, answers `retry` at once. A `NOT_READY` from a page that becomes ready without a new document is not run again: the call waits for the deadline and answers `retry`. |
| `CommandResult` | `{ outcome: CommandOutcome, value?, code?, message?, action }` | What a bounded command answers; `CommandOutcome` is `"done" \| "failed" \| "retry"`. |
| `usePending` | `usePending(target?, contextId?): PendingInput[]` | Inputs that have not settled, for optimistic display. |
| `useRouter` | `useRouter(): RouterView` | The router helper's state and methods. Throws without a router. |
| `RouterView` | `{ active, screen, revealed, status, presentation, state, navigate, back, select, reload, viewWebsite, done, setLeaveGuard, onConfirmLeave }` | What `useRouter` returns. It re-renders on every router change, statuses included; prefer the narrower hooks below in screens. |
| `useRouterActions` | `useRouterActions(): RouterActions` | `{ navigate, back, select, reload, viewWebsite, done, setLeaveGuard, onConfirmLeave, status, presentation }`, the same object on every render. It never re-renders for the router; `status` and `presentation` read at call time. |
| `useScreen` | `useScreen(): CurrentScreen \| null` | The screen to render, re-rendering only for another screen or new params. Inside a `ScreenStack`, the screen the component belongs to, also while it is covered or leaving. |
| `useTransition` | `useTransition(): ScreenTransition` | `router.transition`, re-rendering when a new change starts. |
| `useRevealed` | `useRevealed(): string \| null` | The context whose website is shown, re-rendering only when that changes. |
| `ScreenStack` | `<ScreenStack screens presentations? motion? fallback? className? screenClassName? />` | Renders the router's screens and animates their changes from `router.transition` ([motion](native-feel.md#the-screen-stack)). `screens` maps a screen id to its component, and `fallback` renders for an id without a component. `presentations` maps a screen id to a `ScreenPresentation` (`page` by default), or is a function `(screen: CurrentScreen) => ScreenPresentation \| undefined` that decides per screen, from its params too; it is read once, when the screen first shows. `motion` is a function `(change: StackChange) => StackMotion \| undefined` that overrides the motion of a change between two pages, such as `fade` for a tab change where the router's kind would slide; undefined keeps the default, and sheets, drawers, modals and viewers keep their own. It keeps up to 3 screens per context and 6 in all; covered screens are frozen and hidden. A screen renders the router's state only while it is the router's front screen, so the screen leaving with motion keeps its own route and never draws the next one. It fills its nearest positioned ancestor. |
| `StackChange` | `{ kind: TransitionKind, from: CurrentScreen \| null, to: CurrentScreen }` | A change between two screens as `motion` sees it: the router's kind, the screen in front before (null for the first) and the new one. |
| `StackMotion` | `"push" \| "pop" \| "fade" \| "none"` | How a page-to-page change moves: `push` slides the new page in from the end edge, `pop` slides the old one out towards it, `fade` fades through, `none` swaps at once. |
| `ScreenPresentation` | `"page" \| "sheet" \| "drawer" \| "modal" \| "viewer"` | How a screen of a `ScreenStack` shows. A viewer grows from the element marked `data-viewer-source` into the one marked `data-viewer-target`. |
| `useScreenActive` | `useScreenActive(): boolean` | Whether the component's screen is the front one of its `ScreenStack`; `true` outside a stack. |
| `SheetHost` | `<SheetHost variant? onClose? label? className?>` | A panel over a backdrop: `variant` `sheet` (the default) on the bottom edge with a drag grip, `drawer` on the start edge, `modal` at the center. The backdrop, Escape and a drag past a quarter close it through `onClose`, `router.back()` by default. Focus moves into it and back to the opener. While dragged the panel carries the class `nv-dragging`, and past the closing quarter the attribute `data-armed`, for a style that marks the moment a release would close it. A `ScreenStack` wraps its sheet, drawer and modal screens in one. |
| `useRecords` | `useRecords(collection, { storage? })` | `{ records, loading, error, put, remove, commit }` over every document of a collection. |
| `useService` | `useService(serviceId)` | `request(path, { method?, body? })` for a declared service. |
| `useNotifications` | `useNotifications(): Notifications` | `hacklet.notifications`. |
| `useFilePicker` | `useFilePicker(): { files, pick, remove, clear }` | Picked files held while the component is mounted, released when it unmounts. `pick(options?)` adds to `files` with `multiple` and replaces them without. |
| `useGrant` | `useGrant(contextId?): { grant, allow(kind) }` | One-time grants of a context, the active context by default: `grant` is the `GrantKind` the hidden page may use now, or `null` once it ended. |
| `useHold` | `useHold(active, { context?, level? }): void` | Holds a context's covered website while `active` is true, the active context and `"running"` by default; see [Holds](#holds). |
| `useScrollMemory` | `useScrollMemory()` | A ref callback that keeps a scroll container's position per screen. |
| `ScrollMemory` | `<ScrollMemory {...divProps}>` | A `div` with `useScrollMemory`. |
| `VirtualList` | `<VirtualList keys estimateHeight renderItem overscan? className? id? columns? gap? recycle? />` | Renders only the rows near the visible part of a long list. `keys` are the row keys in order (a feed snapshot's `keys`), `estimateHeight` the usual row height in pixels, `renderItem(key)` one row, and `overscan` the rows kept beyond each edge past the one and a half view heights every list keeps there (2); the side the list last scrolled towards keeps one view height more. It scrolls with its nearest scrolling ancestor, such as a `ScrollMemory`, or the page, and measures each row once drawn. `columns` above 1 makes it a grid: keys fill rows of equal-width cells left to right, a row is as tall as its tallest cell, `estimateHeight` is the height of one row of cells, and `gap` is the space between cells and rows in pixels (0). Changing `columns` keeps the measured heights. `recycle` (off by default) keeps a pool of row slots: a row scrolled out gives its elements and component instances to the row scrolled in, which keeps its own `data-key`. Use it only for rows without state of their own; a row's `useState`, effects and playing media carry over to the next key shown in its slot. |
| `useLoadMore` | `useLoadMore(command, { deadlineMs?, context?, args?, isDone?, after? }?)` | Returns `{ state, load }` for a page module command that loads a list's next page. `load()` runs it as a [bounded command](interactions.md#bounded-commands), one at a time, and does nothing while `loading` or once `done`. `state` is `idle`, `loading`, `failed` (the page refused; the next `load()` tries again) or `done`, when `isDone(value)` says the end was reached (default: the command returned `false` or `{ done: true }`). A `retry` result returns to `idle`. Pass `after`, the key of the list's last row, or `null` while the list is empty or its screen is not `fresh`: `load()` then does nothing on an empty or unread list, and after a call that ended `retry`, such as one that reached its deadline at the end of the list, nothing until the last row changes. A list footer that calls `load()` whenever the end is near needs it. A navigation of the context, or the screen leaving, resets it to `idle` and drops the running call's result. |
| `useAppResume` | `useAppResume(callback)` | Runs on resume from the background and, with the router, after Done on the website. |

It also re-exports `createRouter`, `watchStatus` and the types `DataStatus`, `EntitySpec`, `ScreenData`, `ScreenDataOptions`, `ScreenWatch`, `CommandOutcome`, `LoadMore`, `LoadMoreState`, `CurrentScreen`, `NavigateTarget`, `Router`, `RouterOptions`, `RouterRoute`, `RouteStatus`, `ScreenTransition`, `TransitionKind`, `RouterVisit`, `ContextHandle`, `ContextState`, `Expect`, `PendingInput`, `Watch`, `WatchOptions`, `Hacklet` and `WatchValue`. Hooks that take `contextId` use the router's active context by default, or the first context without a router.

```tsx
import { connect } from "hacklet/sdk";
import { createScheduler, feedStore } from "hacklet/sdk/data";
import { createRouter } from "hacklet/sdk/router";
import { HackletProvider, useRouterActions, useStore } from "hacklet/sdk/react";
import { createRoot } from "react-dom/client";
import { decide } from "./data/presentation";

const hacklet = await connect();
const router = createRouter(hacklet, { routes: [{ id: "home", pattern: "/", screen: "feed" }], decide });
const stories = feedStore<{ title: string }>(hacklet.context("primary"), "stories", { persist: true, scheduler: createScheduler() });

function Feed() {
  const { items, keys } = useStore(stories);
  const { navigate } = useRouterActions();
  return <main>
    {items.map((story, i) => <button type="button" key={keys[i]}
      onClick={() => void navigate({ url: `https://news.ycombinator.com/item?id=${keys[i]}` })}>{story.title}</button>)}
  </main>;
}

createRoot(document.getElementById("root")!).render(<HackletProvider hacklet={hacklet} router={router}><Feed /></HackletProvider>);
requestAnimationFrame(() => requestAnimationFrame(() => hacklet.ready()));
```

### `useRecords`

```tsx
const { records, put, remove } = useRecords<Bookmark>("bookmarks");
await put(item.id, { title: item.title, savedAt: Date.now() });
```

Every write is checked against a revision and fails with `CONFLICT` when the document changed since it was read. `put(key, value)` and `remove(key)` check against the revision the hook last loaded, or the one the hook's own last write to that key left until a reload shows it, so quick successive writes to one key succeed; writes to one key run one after another. `put(key, value, expectedRevision)` checks against the one given, where `null` means the document must not exist yet. `commit(batch)` sends a batch as it is, so it must carry a check for each document it changes. Each document is at most 32 KiB of JSON.

### `useService`

```tsx
const request = useService("bookmarks");
const response = await request<{ documents: Doc[] }>("/v1/documents", { method: "POST", body: { ids } });
if (response.status !== 200) throw new Error("The bookmarks service refused the request");
```

The shell adds the credential. A request it could not complete throws `ServiceError`. Show `serviceMessage(error)` for it.

### Notifications

```ts
await hacklet.notifications.post({ id: `reply-${reply.id}`, title: "New reply", body: reply.text, url: `https://example.com/item?id=${reply.id}` });
```

In React, `useNotifications()` returns the same object. It notifies the user under the applet's name, when the manifest declares `capabilities.notifications`; otherwise it throws `CONFIGURATION_REQUIRED`. `id` is 1 to 64 letters, digits, `.`, `_` or `-`, and a later notification with the same id replaces the earlier one. `title` is 1 to 120 characters and `body` at most 500. `url` is optional, `https` on one of the applet's origins, and opens in the applet when the user taps the notification; without it the tap opens the applet where it was. Anything else throws `INVALID_ARGUMENT`. The result `{ posted: true }` means Hacklet accepted the request: it shows only if the user turned the applet's notifications on in Applet info, which is off by default.

### Website dialogs

A hidden context's page can open a JavaScript `alert`, `confirm` or `prompt`, or a `beforeunload` question. Hacklet shows it at once as its own dialog over the applet UI, titled with the page's origin, and the website stays hidden; the user's answer goes straight to the page. The SDK has no dialog API and the applet does nothing. While the dialog is open, the page calls of that context do not use up their budget.

### User actions

```tsx
const { files, pick, clear } = useFilePicker();
const context = useHacklet().context("primary");
return <>
  <button type="button" onClick={() => void pick({ accept: ["image/*"], multiple: true })}>Add photos</button>
  {files.map(file => <img key={file.id} src={file.previewUrl} alt={file.name} />)}
  <button type="button" onClick={async () => {
    const result = await context.attachFiles(css("input[type=file]"), files);
    if (result.outcome !== "failed") clear();
  }}>Attach</button>
</>;
```

`files.pick`, `downloads.save`, `share`, `links.openExternal` and `notifications.enable` are things only the user may start. Each runs only within 3 seconds of a tap on the applet UI, once per tap, so call it straight from the tap's handler. Otherwise it rejects with `USER_ACTION_REQUIRED`; ask the user to tap again. They need `limits.userActions`, and reject with `UNKNOWN_METHOD` without it. Each waits as long as the user stays in a picker or prompt, up to 10 minutes. One tap starts one of them. [Website features](interactions.md#website-features) gives a React recipe for each feature: a composer with attachments, saving, sharing, fullscreen video, other apps, sign-in windows, dialogs and location.

- `files.pick({ accept?, multiple? })` opens Android's photo picker for image and video types and the document picker for others. `accept` holds up to 16 MIME types (`image/*`) or `.ext` suffixes. It resolves with up to 16 files of at most 64 MiB each, or none when the user cancels. A file's `id` stays valid until `files.release(ids)`, until the UI is retired or the applet's window closes, or for 30 minutes. `previewUrl` shows the file in the applet UI, for example as an `<img>` or `<video>` source; website pages cannot load it. The bytes stay with Hacklet: never put an `id` in storage. An `<input type="file">` in the applet UI opens no picker, and `hacklet applet build` warns about one.
- `context.attachFiles(target, files, { via? })` gives picked files, by id or as `PickedFile`s, to a hidden page (see the [page control guide](interactions.md#attaching-files)).
- `downloads.save({ context, url, filename? })` saves an https URL with the cookies of the context's website, or a `data:` URL up to 240 KiB, to Downloads.
- `share({ title?, text?, url? })` opens Android's share sheet.
- `links.openExternal(url)` opens a `mailto`, `tel`, `sms`, `smsto`, `geo`, `intent` or `https` URL in another app. An `https` URL opens only in an app that is not a browser, and rejects with `NOT_FOUND` when none takes it.
- `notifications.enable()` asks Android for permission to notify when needed and turns the applet's notifications on; it resolves with whether they are on.
- `context.allow(grant)` lets the context's hidden page use one website feature once within 5 seconds: `fullscreen`, `download`, `window`, `handoff` or `location`. It resolves with `{ granted: true, expiresInMs }`, where `expiresInMs` is 0 for a revealed context, which needs no grant. `context.onGrantEnded(listener)` hears `{ id, grant, used }` when the grant is used, expires or is cleared by a navigation, a reveal, a cover or a window. It needs `limits.grants` and rejects with `UNKNOWN_METHOD` without it. See [One-time grants](interactions.md#one-time-grants).

### Holds

A covered website rests while the applet is not using it, and every call, input and navigation wakes it ([how a covered page runs](page-modules.md#how-a-covered-page-runs)). A hold is for work the page does alone:

- `context.hold(level?)` asks Hacklet to keep the context's covered website going and returns the release function. `"running"`, the default, keeps scripts, timers and media going without drawing, for as long as the hold lasts. `"awake"` is full speed for at most 30 seconds, after which the page falls back to its other holds.
- Holds are counted: the page stays at the highest level any unreleased hold asks for. Releasing twice does nothing. A new UI document starts with no holds.
- `useHold(active, { context?, level? })` holds while `active` is true and the component is mounted.
- It needs `limits.activity`. Without it, in an older Hacklet where a covered website always runs, `hold` does nothing and returns a release function that does nothing.

Hold while a value watch says the page is working, and no longer:

```tsx
function PlaybackHold() {
  // `playingSpec` reads true while the site's player plays.
  const playing = useWatch("playing", playingSpec, { context: "primary" });
  useHold(playing.value === true, { context: "primary" });
  return null;
}
```

## Errors and limits

`ErrorCode` is one of `RETIRED`, `CONFLICT`, `NOT_FOUND`, `DOCUMENT_TOO_LARGE`, `STORAGE_FAILURE`, `ORIGIN_NOT_DECLARED`, `MESSAGE_TOO_LARGE`, `PAGE_TOO_LARGE`, `PATCH_TOO_LARGE`, `DEADLINE`, `INVALID_STEPS`, `SERVICE_UNREACHABLE`, `SERVICE_FAILURE`, `AUTHENTICATION_FAILED`, `CERTIFICATE_FAILED`, `CONFIGURATION_REQUIRED`, `NOT_READY`, `UNKNOWN_METHOD`, `INVALID_ARGUMENT`, `QUOTA_EXCEEDED`, `PROTOCOL_MISMATCH`, `APPLET_INCOMPATIBLE`, `ENVELOPE_INVALID`, `CONTEXT_REPLACED`, `TARGET_NOT_FOUND`, `PRECONDITION_FAILED`, `ASYNC_READ`, `AUTH_REQUIRED`, `REJECTED`, `NOT_ACTIONABLE`, `AMBIGUOUS_TARGET`, `PROTECTED_FIELD`, `INPUT_UNAVAILABLE`, `UNKNOWN_OPERATION`, `USER_ACTION_REQUIRED`, `FILE_UNAVAILABLE` and `RATE_LIMITED`. Action results carry the same codes in `code`. The [protocol guide](protocol.md) says when each one occurs.

`hacklet.limits` holds most of the values below at run time. Read them from there rather than copying the numbers.

| Limit | `Limits` field | Value |
| --- | --- | --- |
| Contexts per applet | | No limit; `hacklet applet check` warns above 3 |
| Watch snapshot | `pageMaxBytes` | 192 KiB of JSON; a larger list feed snapshot is sent in parts |
| One watch update | `patchMaxBytes`, `patchRecordsMax` | 64 KiB and 200 records |
| List read | | 5 times `patchRecordsMax` records, then `truncated` |
| List feed | `FEED_RECORDS_MAX`, `FEED_PUBLISH_BYTES_MAX`, `FEED_RECORD_BYTES_MAX` | 150 records (or the feed's `max`) and 200,000 bytes of JSON, then `truncated`; one record at most 48,000 bytes |
| Keyed feed | `FEED_KEYS_MAX` | 50 entity keys per feed, the least recently used dropped |
| Tapped response body | `NET_BODY_MAX` | 4 MiB; a larger response is not copied |
| Open watches per page | `watchesMax` | 32 |
| Stored document | `storedDocumentMaxBytes` | 32 KiB of JSON |
| Message between a document and the host | `messageMaxBytes` | 256 KiB |
| Request deadline | `rpcDeadlineMs` | 15 s |
| Input or sequence | `actionTimeoutMs` | 15 s |
| Route ready deadline | `documentReadyMs` | 15 s, counted only while the applet is in the foreground and the context is the active one, after which a page still loading counts as late: the applet screen shows its error state, or the website with `onError: "website"` |
| Back answer | `backAnswerMs` | 300 ms, after which the shell leaves the applet |
| Stale copies kept for Back | `historyEntriesMax` | 16 history entries per context |
| Input calls per context | `inputBurst`, `inputRefillMs` | 20 at once, then one more per second; over it an input is `failed` with `RATE_LIMITED` |
| Trusted input | `trustedInput` | `true` where the shell can send real input |
| One-time grants | `grants` | `true` where `context.allow` works; a grant lasts 5 s and is used once |
| Context activity | `activity` | `true` where a covered website rests while unused and `context.hold` works; an `awake` hold lasts at most 30 s |
| User actions | `userActions` | `true` where the applet UI can pick files, save, share, open links and enable notifications, and `attachFiles` works |
| Picked files | | 16 per pick of at most 64 MiB each, 128 MiB per `attachFiles`; held for at most 30 minutes |
| Service request or response body | | 256 KiB, with 3 s to connect and 3 s to read |
| Notification | | `id` 64 characters, `title` 120, `body` 500; at most 5 per background check |
| Background news check | | Every 15 to 1440 minutes, only with a network and only after the user turns notifications on |

## Compatibility

Every part checks the others before it runs:

| Value | Current |
| --- | --- |
| Manifest schema | 6 |
| Bundle format | 3 |
| Protocol | 2 |
| Page control API (`adapterApi`) | 1 |
| SDK and tools | the version the kit was released with |

`check` and `build` compare the `schemaVersion` of `applet.json` with the one the tools read and fail with `APPLET_INCOMPATIBLE`, naming both numbers and the side to update: an older `applet.json` is brought to the current schema, a newer one needs a newer `hacklet`. When the applet resolves another copy of `hacklet` than the one the tools run from, they also compare that copy's protocol, bundle format, page control API and manifest schema with their own and fail with `APPLET_INCOMPATIBLE` on a difference, naming both `hacklet` versions and the side to update. The `hacklet` version itself is not compared: different versions with the same numbers build. A bundle records its values in `bundle.json`. Hacklet refuses to open an applet built for another version and marks it in the launcher as "Needs update" or "Needs a newer Hacklet". `dev install` and `dev status` report the same mismatch. `connect` rejects with `PROTOCOL_MISMATCH` when the UI was built for another protocol. Protocol 3 renamed the bridge and its messages with the framework, so an applet built against an SDK that speaks protocol 2 shows "Needs update" until it is rebuilt with the current `hacklet` and installed again.

## Receipts and gestures

On hosts with `features.actionJournal` and declared storage, `hacklet.actions.perform(scope, key, desired, owns, run, verdict)` checks existing receipts, grants one submission, calls `run(submission)` and settles the verdict. Returns `{ state, value?, checked? }`. The state is `"confirm" | "reject" | "unknown"`. Keep a pending result tied to its original owner and submission. See the [queue example](interactions.md#the-write-queue).

`hacklet.actions.lookup(scope, key)` reads outcomes. `await hacklet.actions.begin(scope, key, desired)` returns a grant with `submission` and `finish(verdict)`. Finish once with `"confirm"`, `"reject"` or `"unknown"`. Call the returned receipt’s `consume()` only after handling that outcome. See [action records](protocol.md#action-records).

The page export `readBatch(read, intervalMs = 100, maxDelayMs = 120)` exposes `schedule()`, `now()` (flush pending work) and `cancel()`. The interval can be a function. A feed store’s `subscribers` counts active listener subscriptions where available.

React exports `tap(open, prepare?, wakeOnPress?, endWake?)` and `usePullGesture(busy, draw, refresh)` from `hacklet/sdk/react`. Import `pager` from `hacklet/sdk/gestures` for equal-width browser snap pages. Pass the scroll element, initial zero-based page and settled callback. Use `go(index)` from accessible buttons. Call `dispose()` on teardown.
