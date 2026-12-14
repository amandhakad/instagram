# Services and data

An applet reads website data through feeds and keeps its own data in Hacklet document storage, in a local servelet, in its own HTTPS service, or a mix. The website keeps its own data. Decide which store owns each record type and write it in `.specs/current.md`.

## Choosing the store

| Need | Store |
| --- | --- |
| Data the website already keeps (its posts, bookmarks, votes, follows) | The website: its own responses or documents, published by the page module as feeds and held in [feed stores](#feed-stores); writes through page module commands ([interactions](interactions.md#writes)) |
| Data on this device only: categories, notes, read state, preferences | [Document storage](#document-storage) (`capabilities.storage: true`) |
| Data the app owns that needs queries or rules, on this device | A local servelet ([servelet guidance](../../servelets/AGENTS.md)) |
| Data shared across devices or with other tools, or computed on a server | A [declared service](#declaring-a-service) |

- Never copy website data into a store as a second source of truth, and never as a cache for faster starts: a persisted feed is that cache ([website state is kept by Hacklet](#website-state-is-kept-by-hacklet)).
- When a feature joins applet records with website data (categories over the website's bookmarks), store only what the applet owns, keyed by the website's stable ids, and read the rest from the feeds.
- Keep one authoritative store per record type and name it in the current spec.
- Do not invent synchronization or migrations the user did not ask for.

## The data layer

Website data reaches the screens on one path: the site's own responses or documents, the page module's normalizers, a feed, a feed store in `src/data`, and the renderer ([page modules](page-modules.md#the-data-path) covers the page side). The applet never sends requests of its own to the site.

`src/data` holds everything the screens read, so every screen reads one kind of thing: a store.

| File | Holds |
| --- | --- |
| `src/data/index.ts` | `createAppData(hacklet)`: the feed stores, derived stores and entity tables |
| `src/data/presentation.ts` | `decide`, the presentation rule ([navigation](navigation.md#when-the-website-shows)) |
| `src/data/actions.ts` | The write queue and its overlays ([interactions](interactions.md#writes)) |
| `src/data/<record type>.ts` | One module per applet record type (saved items, settings, drafts) and its storage or service calls, behind a store |

- Import no UI framework and no `hacklet/sdk/react` in `src/data`, `src/shared`, `src/page` or `src/page.ts`, and put no component file there. `check` fails with `DATA_LAYER_INVALID` otherwise.
- Every store is a `Store<T>` from `hacklet/sdk/data`: `subscribe(listener)` and `getSnapshot()`. `getSnapshot()` returns the same object until the data it holds changes. React reads a store with `useStore` from `hacklet/sdk/react`; any other renderer calls the two functions itself ([frameworks](frameworks.md#the-renderer-seam)).
- Screens read stores through the renderer seam (`useData()` in the React template), never by opening watches in a component. Which hooks keep a re-render small is in [performance](performance.md#render-narrowly).
- Validate stored and service values when reading them. Treat a missing or malformed record as absent, not as a crash.

```ts
// src/data/index.ts
import type { Hacklet } from "hacklet/sdk";
import { createScheduler, feedStore, type FeedStore } from "hacklet/sdk/data";
import { FEEDS, type Story } from "../shared/types";

export interface AppData {
  stories: FeedStore<Story>;
  close(): void;
}

export function createAppData(hacklet: Hacklet): AppData {
  const scheduler = createScheduler();
  const stories = feedStore<Story>(hacklet.context("primary"), FEEDS.stories, { scheduler });
  return {
    stories,
    close() {
      stories.close();
    },
  };
}
```

`src/main.ts` creates the data layer once and calls `data.close()` in `hacklet.onRetired`.

**One scheduler.** Create one `createScheduler()` in `createAppData` and pass it to every store. Stores that share it change together: it tells listeners once per animation frame, or after 100 ms when frames stop (a hidden document), so a response that updates three feeds renders once. A store without a scheduler tells its listeners on every change.

**Derived stores.** `derived(scheduler, compute, equal?)` computes a snapshot from other stores at most once per flush. `compute` gets the previous snapshot; while `equal` (default `Object.is`) holds between the previous and the new one, the previous one is kept, so a renderer that compares by reference skips. Pass `sameItems` as `equal` for an array: it compares two arrays item by item, by reference.

```ts
// The first ten stories; the array keeps its identity while those ten are the same objects.
const top = derived(scheduler, () => stories.getSnapshot().items.slice(0, 10), sameItems);
```

## Feed stores

Define one scope per context, document, account epoch, route, query and filter. Give each entity a stable key. Repeated placements can use separate row keys over that entity. Recheck scope after each await, including A → B → A. Keep one canonical entity and field-specific pending overlays. Reuse unchanged references.

| Incoming observation | Update |
| --- | --- |
| Complete replacement, including explicit empty | Replace membership and ordering for exactly that scope. Drop removed rows. |
| Partial, virtualized or loading | Merge present fields by key. Hold previously confirmed rows. A missing root is inconclusive. |
| Next page | Admit the expected cursor once, deduplicate by placement and append in order. Ignore late pages from the previous refresh. |
| Concurrent edit or prepend | Preserve the reader’s anchor. Hold new rows above it behind a count. A chat follows the tail only while already pinned. |
| Lost predecessor or retired scope | Keep eligible rows stale while the SDK resynchronizes. Discard old continuations. Account changes clear rows and feedback immediately. |

Bound row memory and keyed stores. Evict idle entries first. Track mounted consumers separately from internal subscriptions and close every watch on retirement.

`feedStore<R, V>(context, name, options?)` opens a watch of the page module's feed `name` in `context` and returns a `FeedStore`: a store with `close()`, which closes the watch, and `watch`, the watch itself.

| Option | Meaning |
| --- | --- |
| `persist` | Hacklet keeps the last value on the phone and shows it, marked `stale`, at the next start. Set it to match `persist` on the module's `feed()`. |
| `scheduler` | The data layer's one scheduler. |
| `key` | The entity of a keyed feed, such as a thread id. |
| `id` | The watch id. Default `name`, or `name:key` for a keyed feed. It must match `[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}`, or `feedStore` throws; pass `id` when a key would break it. |

A snapshot (`FeedSnapshot`) holds:

| Field | Meaning |
| --- | --- |
| `status` | `loading`, `stale`, `ready` or `error` (below) |
| `keys`, `items` | A list feed's keys and records in page order |
| `value` | A value feed's value; `null` for a list feed or before any value |
| `complete` | `false` while the page offers more items ([loading more](interactions.md#loading-more)) |
| `truncated` | The page kept fewer items than it has |
| `updatedAt` | Epoch milliseconds when the data last changed, or `null` without data |
| `error` | The read's error, or `null` |

| Status | Means | Data |
| --- | --- | --- |
| `loading` | Nothing yet | None |
| `stale` | An earlier copy (a navigation, a reload, a kept value), or the page failed after data came | The last data stays; `error` says why when the page failed |
| `ready` | The page the context is on published it | Current, possibly empty |
| `error` | The read failed and there is nothing to show | None |

What a screen draws in each status is in [native feel](native-feel.md#screen-states).

- **Lists never empty under the reader.** While the watch has nothing from the current page, the store keeps its last items and value, so a list does not blank between pages.
- **Identity is stable.** `keys` and `items` keep their array identity while their items are the same objects, and a record keeps its identity while its JSON is unchanged, so memoized rows skip. Key rows by `keys[i]`.
- **Keep an explicit lifetime.** Default to memory. Enable persistence in both reader and store only when the whole record is safe across accounts, including a cold start before identity arrives.
- **Keyed feeds.** Open one store per entity the screen shows, such as `feedStore(context, FEEDS.thread, { key: postId, scheduler })`. Close the stores of entities the person has left behind, and keep a small least-recently-used set open so Back is instant.

## Entities

Several feeds often show the same thing: a post in the timeline, in a thread and on a profile. Keep one object per id in an entity table, `createEntities({ id, max? })` from `hacklet/sdk/data`.

- `intern(entity)` returns the table's object when the entity's JSON is unchanged, else stores and returns `entity`. Every list that shows the post then holds one object, and a memoized row skips.
- `get(id)` returns the entity or `null`; `size` counts them.
- The table keeps `max` entities, by default `ENTITIES_KEPT_MAX` (3000), and drops the least recently interned past that.
- Intern in a derived store over the same scheduler, so it runs once per flush:

```ts
const posts = createEntities<Post>({ id: post => post.id });
const timeline = derived(scheduler, () => timelineFeed.getSnapshot().items.map(post => posts.intern(post)), sameItems);
```

`createEntities` is the data layer's own table. `hacklet.entities` and `useEntity` are a different store: they hold records of watches opened with an `entity` option so a screen can draw a seed before its page answers ([navigation](navigation.md#opening-a-screen)).

### Overlays

The entity table is also where a write shows at once. Keep an overlay per id, in the data layer beside the table, over the stored record; the write queue sets and settles it ([interactions](interactions.md#writes)).

- A write sets the overlay at once (`liked: true`). Every row that shows the record draws it, with counts moved by one from the stored state.
- A copy of the record that arrives while the write is in flight updates the stored record and keeps the overlay.
- A failed write removes the overlay; the stored record never changed.
- After the write, a fresh copy that agrees with the overlay replaces the stored record and drops the overlay.
- Build a new object only for ids that have an overlay, so every other row keeps its identity.

## Website state is kept by Hacklet

Hacklet keeps the last value of every watch while the applet runs and shows it at once, as `stale`, when a page of that context opens again. Each entity of a keyed feed keeps its own value. A watch with `persist: true` is also kept on the phone for up to 7 days, so the next start shows it before the website loads. This is the applet's cache: open the feeds a screen starts on with `persist` in the data layer, and declare `persist` on the module's `feed()` to match. How the first frame waits for the kept copy is in [performance](performance.md#start-from-kept-data).

| Limit | Value |
| --- | --- |
| Values kept per applet, in memory | 64; past it the least recently used go |
| Bytes of values kept per applet, in memory | 8 MiB of JSON; past it the least recently used go |
| Bytes of persisted values per applet, on the phone | 4 MiB; past it the least recently used are deleted |
| Largest value kept | 256 KiB of JSON; a larger value is followed but not kept, so size each feed's `max` well under it |
| Age of a persisted value | 7 days |

- Keep overlays, drafts, read markers and account-specific fields out of shared replay. Clear in-memory views immediately on sign-out or switch, even if the next identity is still unknown.
- A value that read nothing never replaces a kept value with data, so a page that is still loading never blanks a cached list.
- When the applet signs the user out or switches account, call `hacklet.forgetCached()` (every context) or `hacklet.forgetCached(contextId)`, or `context.forget()` for one context's watches, kept copies and entities, so the next account never sees the last one's data. Hacklet erases kept values itself when the user clears the website's data.

**Website sign-in.** By default every applet shares one website sign-in with the others: signing in to a site in one applet signs every applet in. The user can turn on a separate sign-in in Applet info; the applet then starts signed out in its own profile, and turning it off deletes that sign-in. Design every journey to work either way: never assume another applet is signed in, and handle `auth` on every page that needs an account.

## Document storage

Documents live in collections, are JSON values of at most 32 KiB, and carry a `revision`. Every write accepts revision checks.

```ts
const { records, put, commit } = useRecords<Category>("categories");

// Create only if absent.
await put(id, { name, createdAt: Date.now() }, null);

// Rename a category and move its items in one atomic batch.
await commit({
  checks: [{ collection: "categories", key: id, expectedRevision: category.revision }],
  puts: [{ collection: "categories", key: id, value: { ...category.value, name } }],
});
```

- Keys are stable ids: the website's id for records about website entities, a generated id for applet-only records. Never use a list position or a display name as a key.
- Normalize names that users type before comparing them: Unicode NFKC, trimmed and collapsed whitespace, case-folded. Keep the user's display form separately.
- Use revision checks for every update of an existing document. On `CONFLICT`, reread and show the current state; do not overwrite.
- Keep stored shapes versioned once they ship (`{ v: 1, ... }`), and read old shapes rather than rewriting the collection.
- Storage belongs to the applet id. Changing the id loses it.
- Each applet's screens run at their own origin, `https://hacklet-<applet-id>.invalid`, so browser storage (`localStorage`, IndexedDB) and the applet's files are its own. Other applets cannot read them, and the applet cannot read theirs.

## Declaring a service

```json
"capabilities": { "services": [{ "id": "bookmarks", "config": "service.json" }] }
```

The config file has two shapes. A local servelet names the servelet that runs on the phone:

```json
{ "serviceId": "bookmarks", "runtime": "local", "servelet": "bookmarks-store" }
```

`build` compiles the servelet into the bundle, and the host answers its requests with no address, token or connection step. Build and change the servelet with the [servelet guidance](../../servelets/AGENTS.md); its README is the route table the applet calls. A local servelet cannot drive background notifications.

A remote service is a backend on a server. Its config, by convention `backend/service.json`, describes it for the tools:

```json
{
  "serviceId": "bookmarks",
  "entry": "backend/server.mjs",
  "healthPath": "/health",
  "port": 8787,
  "environment": {
    "token": "APP_BACKEND_TOKEN",
    "database": "APP_BACKEND_DB",
    "port": "APP_BACKEND_PORT",
    "certificate": "HACKLET_TLS_CERT",
    "key": "HACKLET_TLS_KEY"
  }
}
```

The backend is a Node HTTPS server. It requires `Authorization: Bearer <token>` on every request, answers `GET <healthPath>` with status 200 and `{ "ready": true }`, accepts and returns JSON bodies up to 256 KiB, and does not redirect. The `environment` map names the variables through which it receives its token, database path, port and TLS certificate and key.

The UI calls either kind with `hacklet.services.request("bookmarks", path, { method, body })`, or `useService("bookmarks")` in React. For a remote service the shell adds the credential, which it keeps in the Android Keystore; the UI and the bundle never see it. Tokens, certificates and server addresses never go into the applet's files, records or bundle.

## Handling service failures

- A 4xx or 5xx status is a response: read its body and show a specific message. The exceptions are 401 and 403, which the shell turns into `ServiceError` with `AUTHENTICATION_FAILED`.
- `ServiceError` means the shell could not complete the request. `CONFIGURATION_REQUIRED` means the user has not connected the service yet; tell them to use Service connections in the Hacklet menu. Use `serviceMessage(error)` for the others.
- A local servelet never answers `CONFIGURATION_REQUIRED` or `AUTHENTICATION_FAILED`, and its 401 and 403 are ordinary responses. `SERVICE_FAILURE` means the servelet could not run; its message names the reason.
- After `DEADLINE` or `SERVICE_UNREACHABLE` on a write, the write may have happened. Reread before offering to retry, or make the write idempotent with a client-generated id.
- A failed read is not an empty collection. Keep showing the last good data with a failure notice.
- Reread service data when the app resumes (`useAppResume` in React).

## Notifications

An applet notifies only after the user turns on Notifications in its Applet info; it is off by default, and Android 13 and later also ask the user. Each applet's notifications appear under its own name in Android's settings, and tapping one opens the applet.

- **While the applet runs**, the foreground posts with `useNotifications()` (see the [SDK reference](sdk-reference.md#notifications)). Declare `"notifications": {}` under `capabilities`.
- **In the background**, the shell asks a declared service for news. Declare the service and a path:

```json
"capabilities": {
  "services": [{ "id": "bookmarks", "config": "backend/service.json" }],
  "notifications": { "service": "bookmarks", "path": "/v1/notifications", "intervalMinutes": 60 }
}
```

Android runs the check about every `intervalMinutes` (15 to 1440, default 60) when the phone has a network, possibly later to save battery. The shell sends `GET <path>?since=<cursor>` with the service's credential and expects status 200 with:

```json
{ "cursor": "2026-11-12T10:00:00Z", "notifications": [{ "id": "reply-881", "title": "New reply", "body": "…", "url": "https://example.com/item?id=881" }] }
```

- The backend owns deduplication. `since` is empty on the first check, then the `cursor` from the previous answer; the shell keeps it, at most 256 characters, and sends it back unchanged. Return the notifications that are new after `since`, and a cursor that marks the newest one.
- Each notification follows the `useNotifications()` rules. The shell shows at most 5 per check and skips invalid ones, so put the most important first.
- Any status other than 200, or a body without a string `cursor` and a `notifications` array, shows nothing and keeps the old cursor; the next check tries again. Only an unreachable service is retried sooner.
- The check runs without the applet, its page module or its websites, so the backend has to know on its own what is new for the user.

A route for it in the backend's request handler, where `db` is its SQLite database (`node:sqlite`) and `json(response, status, value)` writes a JSON answer:

```js
if (request.method === "GET" && url.pathname === "/v1/notifications") {
  const since = url.searchParams.get("since") ?? "";
  const items = db.prepare("SELECT id, title, body, url, created_at FROM notices WHERE created_at > ? ORDER BY created_at LIMIT 5").all(since);
  const cursor = items.length ? items[items.length - 1].created_at : since;
  return json(response, 200, { cursor, notifications: items.map(({ id, title, body, url }) => ({ id, title, body, url })) });
}
```

## Local startup and ports

This section applies to remote services; a local servelet has nothing to start. Coding agents do not start, stop or provision backends unless the user asks. Maintain the commands so the user can:

```sh
npx hacklet applet service start . --local                      # local process and health check
npx hacklet applet service start . --device emulator-5554       # also forwards the port and connects Hacklet on the device
npx hacklet applet service status . --local
npx hacklet applet service stop . --local                       # data is preserved
```

With the Hacklet developer build, add `--application hacklet.nirvana.computer.dev` to each `--device` command, as for `dev install`. The tools keep the token, a self-signed certificate, the database and the log in a private directory under `~/.local/share/hacklet/services/<applet-id>/<service-id>/`. Never print, copy or commit its contents. `service provision . --device <serial>` with `HACKLET_SERVICE_ORIGIN` and `HACKLET_SERVICE_TOKEN_FILE` connects the device to a remote server instead. The user can also enter a server address and token under Service connections in the Hacklet menu.

Give each service a fixed port that no other applet in the same workspace uses, and record it in the applet's service declaration. In a workspace, `node hacklet/scripts/applet-servers.mjs <applet directory>` starts every backend the applet declares, and `--stop` stops them.

## Account changes

An account change invalidates pending actions and derived rows. Keep local drafts separate by verified owner. Preserve data of unknown ownership without displaying it under the next account. Retire pages that can republish the previous account’s rows with [forget](sdk-reference.md).
