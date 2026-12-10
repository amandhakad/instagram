# Presentation

At any moment each context shows either the applet's screen for its page or the website itself. This guide covers that choice, and what the screen shows while its data loads, changes and fails.

## The rule

The website shows for three reasons, and no others:

1. **Signed out.** The page needs an account the person is not signed in to, so the website shows its own sign-in until a page reports an account again.
2. **The person asked.** They chose View website in the Genesis menu, or a control such as "Open on the website", and the website shows until Done.
3. **On purpose.** The URL has no applet screen, or its route is marked `website: true`, such as the site's settings or messages when the applet does not customize them.

A slow page, a failed page or an empty page never shows the website. The screen shows its own loading, error and empty states, and no timer decides anything. A person who sees the website flash over the applet sees a broken app.

Write the rule as the router's `decide` in `src/data/presentation.ts`. `let-applet create` scaffolds it:

```ts
import type { RouterOptions } from "@nirvanacp/sdk/router";

export const decide: NonNullable<RouterOptions["decide"]> = (context, route) => {
  if (context.pin !== "none") return "website";
  if (context.url === null) return "custom";
  if (route === null || route.website) return "website";
  return context.page.status === "auth" ? "website" : "custom";
};
```

`context.pin` is `"user"` while the person asked for the website and `"auth"` while the router sent them to sign in; `route` is the route the URL matches, or `null`. Pass it to the router with `createRouter(genesis, { routes: ROUTES, decide })`. The router calls `genesis.website.show` and `genesis.website.hide` as `decide` says, and screens never decide this themselves: `useRouter().presentation(contextId)` reports it, and `useRevealed()` names the context whose website is shown.

Without `decide`, the router applies a default table that also shows the website for a route with `onError: "website"` once its page misses the readiness deadline. Do not rely on it: pass `decide`.

### What the person sees on each side

- While the website is shown, Genesis lifts the page module's block rule, so the page loads the images, media and fonts it had skipped and is complete. The rule returns when the applet covers it again.
- The website appears under a website bar with Done, below the floating menu button. A window the website opens for another site appears as a sheet over the revealed website, only from a tap. A hidden context opens one only with a `window` grant from the person's tap on the applet UI (see [website features](website-features.md#sign-in-with-another-provider)).
- When the website is shown the router shows it first and then tells the UI, so the screen changes under the website unseen. When the applet returns it tells the UI first, so the screen renders before the website hides; `router.transition.kind` is `reveal` or `cover` for these changes, and the [`ScreenStack`](motion.md#the-screen-stack) does not animate them.
- Overlay screens always render over the active context, whatever it shows.

## Opening a screen

How a screen is opened decides what the person sees while the next page loads:

- `navigate({ url })` with the default `push` mode shows the destination route's screen at once, as a pending entry with status `loading`. The screen draws its cached copy or its skeleton until the page's data arrives. When the page never arrives within `limits.documentReadyMs`, counted while the context is shown, the status becomes `error` with code `NOT_READY`; `reload()` (the screen's Retry) tries again. Back while the entry is pending or failed returns to the screen it left.
- `navigate({ url, mode: "replace" })` does the same in place, as a new screen at the same history index.
- A click on the website's own link (`context.click(..., { navigates: true })`) starts no pending entry. The previous screen stays until the new page binds, which reads as a dead tap. Open details, profiles and other destinations with `navigate({ url })` from the URL the record carries.

A detail opened from a list draws what the list already knows at once: the data layer keeps the record by id, and the detail screen draws it as its header while the page loads the rest.

## Loaders and skeletons

The fastest screen is the one Genesis already has. A feed the data layer opens with `persist: true` gets its last copy replayed at start, marked `stale`, before the page has loaded anything. Draw it.

- **Report the first frame after the cached copy.** A skeleton that shows for one frame and is then replaced by cached rows is a flash. Wait up to 150 ms for the persisted copy before reporting the first frame with `genesis.ready()`, then report whatever is drawn.
- **Show a skeleton only with nothing to show.** A feed in `loading` with no items draws a skeleton shaped like its destination: rows for a feed, a title block for a detail, a banner and avatar for a profile. Keep known headings, tabs and the Close control available. See [design](design.md#skeletons).
- **Never swap content for a skeleton.** A feed in `stale` draws its items with an unobtrusive refreshing state.

```ts
import type { FeedStore } from "@nirvanacp/sdk/data";

/** Resolves once `store` has items, or after `ms`, whichever comes first. */
export function cachedOrAfter(store: FeedStore, ms = 150): Promise<void> {
  return new Promise(resolve => {
    if (store.getSnapshot().items.length > 0) return resolve();
    const done = () => {
      clearTimeout(timer);
      stop();
      resolve();
    };
    const timer = setTimeout(done, ms);
    const stop = store.subscribe(() => {
      if (store.getSnapshot().items.length > 0) done();
    });
  });
}
```

The renderer calls `void cachedOrAfter(data.home).then(() => requestAnimationFrame(() => requestAnimationFrame(() => genesis.ready())))` after it mounts, so the first frame Genesis shows has the cached rows when there are any. The `create` templates do this: `cachedOrAfter` is in `src/data/index.ts`.

A screen reads its feed with `useStore` in React, or `subscribe` and `getSnapshot` in any other renderer. A `FeedSnapshot` has one of four statuses:

| Status | Meaning | The screen shows |
| --- | --- | --- |
| `loading` | Nothing yet | The skeleton |
| `stale` | A kept copy (a persisted value, an earlier visit, the list kept during a navigation), or the page failed after data came | The items, with the refreshing state |
| `ready` | What the page in front of the context published | The items; when there are none and `complete` is true, the empty state |
| `error` | The read failed and there is nothing to show | The error, with Retry and View website |

```tsx
import { useStore } from "@nirvanacp/sdk/react";

export function Home() {
  const stories = useStore(useData().stories);
  if (stories.items.length === 0) {
    if (stories.status === "error") return <LoadError message={stories.error?.message} />;
    if (stories.status === "ready") return <Empty />;
    return <FeedSkeleton />;
  }
  return (
    <ScrollMemory className="screen" aria-busy={stories.status === "stale"}>
      {stories.items.map((story, i) => <StoryRow key={stories.keys[i]} story={story} />)}
    </ScrollMemory>
  );
}
```

Unknown is not empty. A field the record does not have yet is missing because the site has not sent it. Draw a placeholder for it, and a fallback such as "(no title)" or a zero count only once the feed is `ready` and the field is still missing.

## Stale data

Genesis keeps the last copy of each watch per history entry (up to `limits.historyEntriesMax` per context) and, for persisted feeds, across starts. On Back or a reload the screen shows that copy at once as `stale`, and updates in place when the page publishes.

- Render stale content normally with an unobtrusive refreshing state: `aria-busy` on the scroll container and a thin progress bar under the header that appears after a short delay (see [motion](motion.md#loaders)).
- Writes on stale content are allowed; they run against the website's current page, which proves the target first (see [interactions](interactions.md#writes)).
- When the reload fails, keep the stale content and show a short inline error ("Couldn't refresh. Showing the last copy.").

## Errors

A route in `error` carries `status().error` with a code and message, and a feed in `error` carries its own `error`. Show the message, a Retry that calls `reload()`, and a View website control that calls `viewWebsite()`, both from `useRouter`, so the person can see what the site shows. A feed's error affects only what that feed shows: keep the rest of the screen and say which part could not be read.

## The switch to the website

When a context starts showing the website, the shell reveals that context's page under the website bar; when it returns to the applet, the shell covers it again. No screen code runs for the switch. Design for it:

- A signed-out person who opens a page that needs an account sees the site's sign-in. Done or Back leaves it and returns past the page that needed the account. When nothing is behind it, because the first context's start page needs the account, Done leaves the applet. After signing in, the applet screen returns on its own.
- A link to a page the applet does not customize opens the website in the same session, with the same history. Back goes to the previous entry, which shows the applet screen again if it has a route.
- A link shared from another app shows the applet screen when it matches a route, and the website otherwise (see [navigation](navigation.md#links-from-other-apps)).
- While the website or a window it opened covers the applet, Genesis does not draw the applet's page. While the page is quiet its document is hidden, so animations and `requestAnimationFrame` pause and timers run at most about once a second. Do not read `visibilityState` to learn whether the applet is covered; `useRouter().revealed` says that. End a script animation that is running when the page is hidden with `finish()`, as `ScreenStack` does.

## Motion

Genesis does not animate the switch between the applet and the website, and the router swaps the screen at once when the page changes. The UI gives its own changes direction and feedback, following [motion](motion.md):

- Animate screen changes from where the screens sit: forward pushes, Back pops, tab roots fade through, sheets rise. Animate a copy of the outgoing screen, so the new screen is live from its first frame and Back never waits for motion.
- Fade skeletons in after a short delay; fade content in once where it replaces a skeleton. Cached content shows without a fade.
- Animate state changes on a control the person touched, such as a like or a saved icon, within about 200 ms of the tap, before the site answers.
- Respect `prefers-reduced-motion`: drop non-essential motion, and keep every state change and progress indicator.
