# Implementation patterns

## Layout

```text
applet.json
src/main.ts               connect, create the router and the data layer, call the renderer
src/routes.ts             the router's routes and overlay screens
src/page.ts               definePageModule: feeds, value readers, commands and start
src/page/*.ts             normalizers and commands: one file per source or sort of page
src/shared/*.ts           feed names, record types and pure helpers the page module and the data layer share
src/data/index.ts         createAppData: the feed stores and derived stores the screens read
src/data/presentation.ts  decide: when the website shows
src/data/actions.ts       writes: the queue, the optimistic overlay and the outcomes
src/view/renderer.ts      the renderer seam: the one type a UI implements
src/ui/*.tsx              the renderer: the app shell, the data context, shared rows, skeletons, sheets
src/screens/*.tsx         one file per screen
src/theme.css             tokens and base styles
backend/                  optional service
```

`let-applet create` scaffolds this layout with one feed, one store and one screen. Three folders stay free of any UI framework: `src/page`, `src/shared` and `src/data`. `check` fails with `DATA_LAYER_INVALID` when a file there imports a UI framework or `@nirvanacp/sdk/react`, or is a component file. The page module runs inside the website's page and is bundled apart from the UI; it and the data layer share types and pure helpers through `src/shared`, never code with side effects. Extract a helper only after a second real use.

## The renderer seam

The data layer and the router are the applet; the renderer only draws them. `src/view/renderer.ts` names the one input every renderer takes:

```ts
import type { Genesis } from "@nirvanacp/sdk";
import type { Router } from "@nirvanacp/sdk/router";
import type { AppData } from "../data";

export interface RendererInput {
  genesis: Genesis;
  router: Router;
  data: AppData;
}

/** Draws the UI into `root` and calls `genesis.ready()` after its first frame; the returned function removes it. */
export type Renderer = (root: HTMLElement, input: RendererInput) => () => void;
```

`src/main.ts` connects, creates the router with the applet's `decide`, creates the data layer, and calls the renderer. The React renderer puts `data` in a context that screens read with `useData()`. Swapping React for another framework replaces `src/ui` and `src/screens` and touches nothing else; see [frameworks](frameworks.md).

## The data layer

`createAppData(genesis)` in `src/data/index.ts` opens the stores the screens read. Every store has `subscribe` and `getSnapshot`, so React reads it with `useStore` and any other renderer calls the two functions itself.

```ts
import type { Genesis } from "@nirvanacp/sdk";
import { createScheduler, feedStore, type FeedStore } from "@nirvanacp/sdk/data";
import { FEEDS, type Story } from "../shared/types";

export interface AppData {
  stories: FeedStore<Story>;
  close(): void;
}

export function createAppData(genesis: Genesis): AppData {
  const scheduler = createScheduler();
  const stories = feedStore<Story>(genesis.context("primary"), FEEDS.stories, { persist: true, scheduler });
  return {
    stories,
    close() {
      stories.close();
    },
  };
}
```

- **One scheduler.** Stores that share a scheduler change together, once per animation frame, so a response that updates three feeds renders once.
- **Persist what a screen opens on.** `persist: true` on the store, matching `persist` on the module's `feed()`, makes Genesis replay the last copy at start. See [services and data](services-and-data.md#the-data-layer).
- **Derived stores.** `derived(scheduler, compute, equal?)` computes a snapshot from other stores once per flush and keeps the previous snapshot while `equal` holds, so a screen that compares by reference skips.
- **Keyed feeds.** Open a store per entity the screen shows, such as one thread per post id, and close stores the person has left behind; keep a small least-recently-used set open so Back is instant.
- **Lists that never empty.** A feed store keeps its last items while a navigation is under way, so a list does not blank between pages.

## The entity table

Several feeds often show the same thing: a post in the timeline, in a thread and on a profile. Keep one object per id with `createEntities({ id, max? })` from `@nirvanacp/sdk/data`. `intern(entity)` returns the table's object when the JSON is unchanged, so every list that shows the post holds one object and a memoized row skips. The table keeps `ENTITIES_KEPT_MAX` (3000) entities by default and drops the least recently used past that.

The table is also where a write shows at once. Keep an overlay per id over the stored record:

- A write sets the overlay at once (`liked: true`), and every row that shows the record draws it, with counts moved by one from the stored state.
- A copy of the record that arrives while the write is in flight updates the stored record and keeps the overlay.
- A failed write removes the overlay; the stored record never changed.
- After the write, a fresh copy that agrees with the overlay replaces the stored record and drops the overlay.

## The write pattern

A write is a page module command that clicks the website's own control after proving the target (see [page modules](page-modules.md#writes)), and a data-layer queue that drives it:

```text
tap  ─▶ overlay set, row redrawn ─▶ queue (one write at a time)
     ─▶ invoke "act" in the context that shows the target, or in a lazy context sent to its page
     ─▶ the module clicks; the site sends its request; the tap copies the response
     ─▶ ok: keep the overlay until a fresh copy agrees
        failed: roll the overlay back and say so
        unknown: keep the overlay and offer "Check on the website"
```

- The command takes `{ id, action, on, dryRun? }`. It returns a report for a dry run or a refusal, or steps whose `until` waits for the tapped response.
- The module publishes each tapped write response to a small list feed, such as `mutations` holding the last 20, with `replace: false`, so the data layer and a debug screen see every answer.
- Writes run one at a time per applet, in tap order. A second tap on the same control before its write starts replaces it, so only the last state is written.
- The data layer never retries a write on its own, and never sends one from a timer.

## The screen switch

```tsx
const SCREENS = { feed: FeedScreen, story: StoryScreen, reply: ReplyScreen };
const PRESENTATIONS = { reply: "sheet" } as const;
const TAB_ROOTS = new Set(["feed", "saved"]);
// One tab root to another fades through, as a tab change; the router's push and pop slide.
const motionOf = ({ from, to }: StackChange): StackMotion | undefined =>
  from && TAB_ROOTS.has(from.id) && TAB_ROOTS.has(to.id) ? "fade" : undefined;

export function App() {
  return <div className="app">
    <main className="content"><ScreenStack screens={SCREENS} presentations={PRESENTATIONS} motion={motionOf} /></main>
    <Tabs />
  </div>;
}
```

`ScreenStack` renders the router's screen and keeps the few under it mounted, frozen and hidden, so Back returns to a screen with its state. While the active context shows a page without a route the website shows, and the stack keeps its screens out of sight under it. Each history entry gets its own screen element, so a new entry gets fresh component state. The stack animates push, pop, tab and sheet changes from the router's transition record, and `motion` turns a change between two tab roots into a fade; `presentations` may also be a function of the screen. [Motion](motion.md#the-screen-stack) covers both. `.content` needs `position: relative` and a height, because the stack fills it.

## Screens

```tsx
const StoryRow = memo(function StoryRow({ story }: { story: Story }) {
  return <Row story={story} />;
});

function FeedScreen() {
  const stories = useStore(useData().stories);
  if (stories.items.length === 0) {
    if (stories.status === "error") return <LoadError message={stories.error?.message} />;
    if (stories.status === "ready") return <Empty />;
    return <FeedSkeleton />;
  }
  return <ScrollMemory className="screen" aria-busy={stories.status === "stale"}>
    {stories.status === "stale" && stories.error && <p className="inline-error" role="alert">Couldn't refresh. Showing the last copy.</p>}
    {stories.items.map((story, i) => <StoryRow key={stories.keys[i]} story={story} />)}
  </ScrollMemory>;
}
```

- Read stores through the seam (`useData()`), never by opening watches in a component.
- Handle each status: `loading` with no items (skeleton), `stale` (the content with an unobtrusive refreshing state), `ready` with no items (empty), and `error` with no items (an error with Retry and View website). Signed-out pages show the website, so screens do not draw a sign-in wall of their own. See [presentation](presentation.md).
- Key rows by the feed's keys and memoize them. A record keeps its identity while unchanged, so one changed record re-renders one row.
- Put each screen's scroll container in `ScrollMemory`, and render a list over 50 rows with `VirtualList` from `@nirvanacp/sdk/react`.

## Composers and attachments

A composer is a screen, usually on the route of the site's composer URL. It holds the person's text in component state and the picked files in `useFilePicker`, shows each file with its `previewUrl` and a Remove button, and on Post fills the site's editor, attaches the files and clicks the site's Post button with evidence. Keep the draft after a failure. Put the previews in one component the composer and replies share. [Website features](website-features.md#post-with-photos-or-video) has the full screen.

Website dialogs need nothing: Genesis shows them over the applet. Call every user action (`files.pick`, `downloads.save`, `share`, `links.openExternal`, `notifications.enable`, `allow`) first in its tap handler, and turn its errors into a message with one shared helper.

## Records and services

Keep the applet's own records (saved items, settings, drafts) and service calls in the data layer, in one module per record type, behind stores like the feeds. Keep one authoritative store per record type and say which in the current spec. Validate stored values when reading; treat a missing or malformed record as absent, not as a crash. See [services and data](services-and-data.md).

## Performance

These are the bars an applet must meet, measured against the official app on a phone (see [verification](verification.md#performance)):

| Measure | Must | Goal |
| --- | --- | --- |
| A response's records painted, from the end of the response | median at most 0.3 s | at most 0.2 s |
| Cached rows on a cold open | no later than the official app | |
| The website flashing over the applet | never | |

What gets there:

- **First paint from the cache.** Persist the feeds a screen opens on, and report the first frame once the replayed copy is drawn or 150 ms have passed (see [presentation](presentation.md#loaders-and-skeletons)).
- **A hidden page that does not draw.** Block images, media and fonts in the page module (see [page modules](page-modules.md#blocking-resources)). Never keep a page busy to "keep it warm": no polling with `read`, no timer that calls the page. Records arrive through feeds.
- **Small records.** Normalizers keep what the screens draw and nothing else, and every feed has a `max` that fits its screen.
- **One render per frame.** Share one scheduler between stores, intern entities, and memoize rows by key.
- **Short handlers.** Work that takes more than about 50 ms, such as sorting hundreds of records, runs in slices with `await scheduler.yield()` (or `setTimeout(0)` where it is missing) between them, so taps still land.
- **Lazy, sized images.** `width`, `height`, `loading="lazy"` and `decoding="async"` on every `<img>`.
- **A small bundle.** `let-applet check` and `build` warn when the UI's JavaScript is over 350 KiB gzip or the page script over 100 KiB gzip. A clean applet has no warning.
- **Few contexts.** Every context is a website page in memory. Use one by default, and declare the others `"start": "lazy"` so they start only when first used (see [navigation](navigation.md#lazy-contexts)).
- **Holds only for real work.** Hold a page (`useHold`) only for work it does alone, such as playing music, and release the hold when that work ends.
