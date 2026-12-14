# Navigation

An applet has one or more contexts; one is the default, and every other one costs memory ([lazy contexts](#lazy-contexts)). Each context is a live website session with one history, the website's own. At any moment the active context shows either the applet's screen for its page or the website itself ([when the website shows](#when-the-website-shows)). Overlay screens show applet data above the active context. The shell owns the floating Hacklet menu button, the website bar and Android Back.

## Routes in code

The manifest declares the origins and the contexts. The routes and screens are the router's options, kept in `src/routes.ts`:

```ts
import type { RouterRoute } from "hacklet/sdk/router";

export const ROUTES: RouterRoute[] = [
  { id: "home", pattern: "/", screen: "feed", context: "primary" },
  { id: "item", pattern: "/item", query: ["id"], screen: "item" },
  { id: "submit", pattern: "/submit", screen: "post", requiresAccount: true },
  { id: "settings", pattern: "/settings", website: true },
];

export const OVERLAY_SCREENS = ["search", "saved"];

export function signInUrl(url: string) {
  const { pathname, search } = new URL(url);
  return `/login?goto=${encodeURIComponent(pathname.slice(1) + search)}`;
}
```

```tsx
void mount(<App />, {
  router: { routes: ROUTES, screens: OVERLAY_SCREENS, decide, account: { signedIn: { reader: "account" }, signInUrl } },
});
```

Routes match in order: the first route whose `pattern` and `query` keys match a URL renders its `screen`. A URL without a route shows the website.

| Route field | Meaning |
| --- | --- |
| `id`, `pattern`, `query` | The route's name, its path pattern, and the query keys that must be present |
| `screen` | The screen it renders; defaults to `id` |
| `context` | The context a URL with this route opens in from a tab root or an overlay screen ([one history per context](#one-history-per-context)) |
| `ready` | A `value()` read whose truthy value says the page is ready; without it, a bound page is ready. A screen that shows a feed needs none: the feed store's status says when its records are there |
| `requiresAccount` | A signed-out account shows the website's sign-in instead of the screen |
| `website: true` | The route is known but always shows the website |
| `onError` | Read only by the router's default presentation rule, which `decide` replaces. Leave it unset |
| `navigation` | `"inPage"` makes `navigate({ url })` to this route ask for in-page routing, as `sameDocument: true` does ([opening a screen](#opening-a-screen)). `"load"` (the default) loads it. `RouterOptions.navigation` sets it for every route that sets none; `sameDocument` on the call wins over both |

`account.signedIn` is a `value()` read whose value names the account while signed in, such as the user name, `false` while signed out, and `null` while the page does not say. A read without a match counts as `null`, so a read that can see a signed-out page returns `false` there. The router compares account values by their JSON, and any other value counts as another account: return a value that stays the same while the same person is signed in. A plain `true` works but cannot tell two accounts apart. A page that shows nothing about the account keeps the account already known. `account.signInUrl` turns a URL that needs the account into the site's sign-in URL, or returns `null`.

When the account changes (signed in, signed out, or another person), no copy of an earlier account's pages may show:

- Every context forgets the copies its watches kept for Back.
- The other contexts settle their pending inputs as `unknown` with `CONTEXT_REPLACED`.
- Contexts whose website is not shown clear their data and reload. The context whose website is shown keeps its page and reads it again.

### Route patterns

Routes match only `https:` URLs on the manifest's origins; any other URL shows the website. A `pattern` starts with `/` and is at most 256 characters. Its segments are:

| Segment | Matches |
| --- | --- |
| A literal, such as `news` or `item.php` | That exact path segment, case-sensitive. Letters, digits and `_ . ~ @ -` |
| `:name` | Any one non-empty segment. Its decoded value becomes `params.name`. The name starts with a letter and has letters, digits and `_` |
| A trailing `*` | The rest of the path, in `params.rest` (`/user/*` matches `/user/ada/posts` with `rest` `ada/posts`). The bare prefix matches too, with an empty `rest` |

- `/` matches only the site root.
- A trailing slash in the URL is ignored: `/news/` matches `/news`. An empty segment in the middle, as in `/news//2`, matches no literal or `:name` segment.
- Path segments are percent-decoded before matching.
- `query` lists keys that must be present in the URL. Their values become params under the same names, and other query keys are ignored. A route cannot select by a query value; read the value in the screen.
- A pattern outside this syntax, such as `/item?id` or `/:id-:slug`, never matches, and nothing reports it. Check that each route's screen appears on its page.
- There is no exclusion syntax. Put a narrower route before a broader one (`/user/settings` before `/user/:name`). `createRouter` warns in the console about a route that an earlier route always matches first.

## Route every landing URL

A route covers the URL the site actually shows, not the URL the applet asked for. Sites redirect: `/home` to `/` or the reverse, a locale prefix such as `/en/`, a trailing slash, an `m.` host, an added query such as `?tab=`, or a signed-out landing page in place of the feed. When the landing URL has no route, the person sees the website where a screen should be.

- For each core journey, open its start URL on the device signed in and signed out, follow the site's redirects, and note the URL each page settles on (the route status's `url`, or the website bar's host and title).
- Give every URL the applet customizes a route, with patterns for the variants.
- Record the pages that show the website on purpose, such as sign-in and settings, in the [route inventory](#route-inventory), so any other website page in a journey reads as a defect.

## When the website shows

The website shows for three reasons, and no others:

1. **Signed out.** The page needs an account the person is not signed in to, so the website shows its own sign-in until a page reports an account again.
2. **The person asked.** They chose View website in the Hacklet menu, or a control such as "Open on the website", and the website shows until Done ([pins](#pins)).
3. **On purpose.** The URL has no route, or its route is marked `website: true`, such as the site's settings when the applet does not customize them.

A slow page, a failed page or an empty page never shows the website. The screen shows its own loading, error and empty states ([screen states](native-feel.md#screen-states)), and no timer decides anything. A page whose feed never publishes ends in the screen's error state.

Write the rule as the router's `decide` in `src/data/presentation.ts`. `hacklet applet create` scaffolds it:

```ts
import type { RouterOptions } from "hacklet/sdk/router";

export const decide: NonNullable<RouterOptions["decide"]> = (context, route) => {
  if (context.pin !== "none") return "website";
  if (context.url === null) return "custom";
  if (route === null || route.website) return "website";
  return context.page.status === "auth" ? "website" : "custom";
};
```

- `context.pin` is `"user"` while the person asked for the website, `"auth"` while the router sent them to sign in, and `"none"` otherwise.
- `route` is the route the URL matches, or `null`.
- `context.page.status` is `loading`, `ready`, `error`, `auth` or `unsupported`.
- Pass it with `createRouter(hacklet, { routes: ROUTES, decide })`, or in `mount`'s `router` options. Always pass `decide`: the router's default rule also shows the website for a route with `onError: "website"` once its page misses its deadline.
- The router calls `hacklet.website.show` and `hacklet.website.hide` as `decide` says. Screens never call them: `useRouter().presentation(contextId)` reports the choice, and `useRevealed()` names the context whose website is shown.

What the person sees on each side:

| The context shows | The person sees |
| --- | --- |
| `custom` | The route's screen, drawn from the data layer, with its own loading, stale, empty and error states. The website stays hidden and runs as a [covered page](page-modules.md#how-a-covered-page-runs) |
| `website` | The website under the website bar with Done, below the floating menu button. A page that needs an account shows the site's own sign-in. The page module's block rule is lifted, so the page loads the images, media and fonts it had skipped |

Overlay screens always render over the active context, whatever it shows, and the website is revealed only while no overlay is open.

## Opening a screen

How a screen is opened decides what the person sees while the next page loads.

- `navigate({ url })` with the default `push` mode shows the destination route's screen at once, as a pending entry with status `loading`. The screen draws its cached copy or its skeleton until the page's data arrives ([loaders and skeletons](native-feel.md#loaders-and-skeletons)).
- `navigate({ url, mode: "replace" })` does the same in place, as a new screen at the same history index.
- When the page has not arrived after `limits.documentReadyMs`, counted while the context is shown, the status becomes `error` with code `NOT_READY` and the message "The page did not arrive". `reload()`, the screen's Retry, tries that navigation again. Back while the entry is pending or failed returns to the screen it left.
- A click on the website's own link (`context.click(..., { navigates: true })`) starts no pending entry. The previous screen stays until the new page binds, which reads as a dead tap. Open details, profiles and other destinations with `navigate({ url })` from the URL the record carries.
- Seed the destination from the list's record. A detail opened from a list draws what the list already holds at once, as its header, while the page loads the rest: from the data layer's entity table, or with `useEntity(kind, key)` as the `seed` of `useScreenData` ([entities](services-and-data.md#entities)). `status === "loading"` alone is never a reason for a full skeleton.
- A tap never waits on the hidden page. Call `navigate` in the tap handler itself, with nothing awaited before it: no read, no command, no check of the website.

```ts
const { navigate } = useRouterActions();

navigate({ url: "https://example.com/item?id=42" });              // a page in the active context
navigate({ url: "/newest", mode: "replace" });                     // relative to the current page, replacing it
navigate({ url: "https://example.com/account", context: "me" });  // a page in another context
navigate({ url: "/album/42", sameDocument: true });                // routed inside the page when the site allows
navigate({ screen: "saved", mode: "root" });                       // an overlay screen
```

| Target | What happens |
| --- | --- |
| `{ url, context?, mode?, sameDocument?, linkHint?, skipGuard? }` | Loads the URL in a context and makes that context active. `mode` is `push` (default) or `replace`. Relative URLs resolve against the active context's page. Closes the overlay screens. With `push`, when the page shows a link to the URL and the website handles that link in the page, the page moves without a reload, so state such as playing audio stays |
| `{ screen, params?, mode?, skipGuard? }` | Opens an overlay screen named in the router's `screens`. `push` (default) adds it, `replace` swaps the top one, `root` makes it the only one |

- Use `{ url }` for every link that came from the website, so the routes decide where it goes.
- Navigating to the URL a context already shows switches to that context instead of adding an entry, and does not reload it; use `reload()`.
- Hacklet refuses a navigation it cannot make, such as a URL outside the declared origins, and the router logs the refusal to the console. A direct `context.navigate`, `back`, `forward` or `reload` rejects with a `HackletError` instead; catch it where the screen shows the failure.

### Same-document navigation

Use same-document navigation where the site supports it: it keeps the page's scripts and state and skips a full load. Turn it on per route with `navigation: "inPage"`, or per call with `sameDocument: true`. It applies where `limits.inPageNavigation` is true and the URL is on the context page's origin.

- When the page has no link to the URL to click, or with `replace`, Hacklet changes the page's history entry to the URL in place (`history.pushState`, or `replaceState` for `replace`) and sends the page a `popstate` event, as Back or Forward would.
- When no element of the page is added or removed and the title stays the same within one second, the website did not route, and the URL loads over that entry. History holds one entry for it either way.
- A URL on another origin, or with the same path and query as the current page, always loads. The router's own moves, such as returning a tab to its start page and Done, always load.
- A page reached in-page that fails, or is still loading at its deadline, is reloaded once, with a new deadline, before the screen shows the error.
- It suits only a single-page website whose router reads the URL on `popstate`. Leave it off for a site that renders each page on the server: there every navigation falls back, one second late.
- Turn it on for a route only after trying it on the device: an open, and Back from it, each commit in the same document, and the screen shows the right content.

`linkHint` tells Hacklet whether the current page shows a link to the URL, so it can skip looking for one. Pass `"absent"` for a URL the applet built itself, and `"present"` for a row's link read from the page. Omit it when unknown.

## One history per context

Every route screen is a history entry of its context. Opening an item pushes the item's URL in the context, and Back goes back in the context's history, so the applet and the website share one history and the person moves between them without losing their place. There is no separate screen stack for route screens.

- `navigate({ url })` without `context` uses the active context, so a link followed from a page stays in that page's history.
- A route's `context` applies only from a tab root (the active context on its start page) and from an overlay screen. A profile link on the Home tab's feed opens in the Home history, while the same link from Search opens in the route's context.
- Each context is a whole live page with its own memory. Declare a context only for a page the person reaches from a tab or a frequent journey. A page used rarely is a navigation inside an existing context.

## Lazy contexts

Use one context by default. Every other context is a second website in memory, and a second site load at launch that competes with the first screen. Declare each additional context `"start": "lazy"` in the manifest:

```json
"contexts": [
  { "id": "primary", "startUrl": "https://example.com/" },
  { "id": "me", "startUrl": "https://example.com/account", "start": "lazy" }
]
```

- Hacklet starts the context on screen first, and other non-lazy contexts one at a time a few seconds apart. A navigation or call that names a context starts it at once.
- A lazy context starts the first time the applet uses it: a navigation to it, a `select`, a hold or a page call that names it. Until then it costs nothing. The first context cannot be lazy.
- Where `limits.discard` is true, Hacklet releases a started lazy context that had no page call, hold or load for 60 seconds, and starts it again on its next use. Its watches keep their last data, stale, meanwhile. The SDK has no call that releases a context: hold it (`context.hold()`) while it must stay, and otherwise let Hacklet release it.
- A lazy context also serves writes whose target no open page shows: send it to the target's own page, run the command there, and leave it hidden ([writes](interactions.md#writes)).
- Keep the count low. There is no limit, but every started context is a live WebView, and the websites' WebViews share one renderer process: a heavy site holds about 200 MB there and about 100 MB more in the app, and a resting context keeps that memory, only its work stops. Up to 3 applets stay live at once, each with its started contexts. On a phone with 4 GB, a few heavy sites are enough for Android to trim memory or kill the renderer, and a killed renderer stops the applet until the person taps Reload. So declare a context only for a website or session the app really needs at the same time as the others, make every one after the first lazy, and justify more than 3 in the applet's decisions. Where one site's pages can share a session, navigate one context instead of adding another. `hacklet applet check` warns above 3.
- Choose a `startUrl` the website does not redirect: open it on the device and use the URL the page settles on. A redirect loads the site twice before the first screen. Keep route patterns for both addresses.

## Tabs and overlay screens

Bottom tabs belong to the UI. A tab is either a context or an overlay screen:

```tsx
const choose = () => tab.context ? select(tab.id) : navigate({ screen: tab.id, mode: "root" });
```

- `select(contextId)` switches to that context and closes the overlay screens. The context keeps its history, so each website tab returns where the person left it. Reselecting the current tab off its start page goes to the start page, as a new entry; on the start page it scrolls `ScrollMemory` to the top.
- Overlay screens are applet-only screens, such as search, saved, settings or a save sheet, that render above the active context. They have no page of their own. They read the data layer's feed stores (a feed store names its context), the store or a service, and a context's state with `status(contextId)`. Open a screen tab with `mode: "root"`.
- Mark a tab current from `active`, or from `state.overlay[0]` when an overlay is open.
- Content tabs, filters and sort controls belong inside the screen. When they correspond to website URLs, navigate to that URL with `mode: "replace"`.

## Reading the router in screens

`useRouter()` re-renders on every router change, route statuses included, so keep it in the shell that picks the screen. A screen reads only what it shows:

| Hook | Re-renders when |
| --- | --- |
| `useRouterActions()` | Never: `navigate`, `back`, `select`, `reload`, `viewWebsite`, `done` and `setLeaveGuard`, with `status()` and `presentation()` read at call time |
| `useScreen()` | The screen or its params change |
| `useRevealed()` | The website is shown or covered |
| `useTransition()` | A new screen change starts |

`router.transition` describes the latest change as `{ seq, kind, from, to }`. `kind` is `push` or `pop` for deeper or back, in a context's history or in the overlay; `replace` for a screen swapped in place; `select` for a tab switch; and `reveal` or `cover` when the website shows or the applet returns. The [screen stack](native-feel.md#the-screen-stack) animates from it, and does not animate `reveal` or `cover`.

## Pins

The person can look at the website for any page: the Hacklet menu's View website item, or a screen control that calls `viewWebsite()`.

- The router pins the context to the website and shows it under the website bar. Viewing the website closes the overlay screens above that context; a screen with a leave guard asks first.
- Done on the bar, or `done()`, unpins it and shows the applet screen again, and so does Back while the page has a route. When the website page has no route, Done goes back one entry, or to the context's start page when there is none.
- The router also pins a context when a route that `requiresAccount` reads signed out, and opens `account.signInUrl` there. The pin clears when a ready page with an account arrives.
- If the person leaves that sign-in with Done or Back, the router goes back past the page that needed the account; when that page was the start page, it selects the primary context. When the first context's own start page needs the account, Done leaves the applet, so the person is never held on the sign-in.
- Open the website only on an explicit action: View website, a control whose label or cue says it opens the website, or a sign-in prompt. Never open it to cover a loading or failed screen.

The shell's menu offers Open Hacklet, Reload applet, View website, Service connections and Applet info. Do not rebuild these in the UI. Reload applet recreates the UI and its contexts at their start pages.

## Back

Test the actual entry history. A redirect to login can leave a protected URL directly underneath it. Provide a signed-out destination for Done and let Back leave at the root. Replaying the protected URL would reopen login. Keep authentication itself on the website.

Android Back reaches the UI through `hacklet.onBack(handler)`. The newest handler runs first, and returning `true` means it handled Back; when none does, Android Back leaves the applet. The router registers one and handles Back in this order, and `useRouter().back()` follows the same order:

1. A leave guard asks for confirmation.
2. The top overlay screen closes.
3. A sign-in the router opened is left ([pins](#pins)).
4. The active context goes back one entry in its history. The previous entry shows its last copy at once, marked `stale`, with its scroll position.
5. On a context's first entry, when it shows a page other than its start page that Hacklet restored after the applet was closed, Back returns the context to its start page, replacing the entry. A page opened by a link from outside the applet is not restored: Back from it leaves.
6. Otherwise Android Back leaves the applet: its window moves behind the screen it was opened from, and reopening it from Recents within a short while shows the same screen. `back()` never leaves the applet: on a context's first entry it returns the context to its start page when it shows another page, and does nothing on the start page itself.

- Answer Back within 300 ms: keep Back handlers synchronous.
- A screen that draws its own layer, such as an image viewer, registers a handler with `hacklet.onBack` that closes it and returns `true`.
- Set a guard with `setLeaveGuard(message)` while a draft is unsaved, and replace the default `confirm()` with `onConfirmLeave` when the product has its own dialog. Navigating, selecting a tab and opening an overlay screen ask the guard first, and any navigation clears it.
- `navigate({ ..., skipGuard: true })` does not ask. Use it for a tap that goes ahead while a guard only intercepts Back, and set the guard again when the screen shows once more.
- Menus, sheets and dialogs drawn inside a screen are not history entries. Render them as overlay screens, or set a leave guard while they are open and close them from `onConfirmLeave`. A menu item that navigates clears that guard first.

## External origins

A context can browse any web page. A link to an origin the manifest does not declare loads in the same context and shows as the website, under the website bar; the page module does not run there. Done or Back returns to the previous entry.

- Links with other schemes (`mailto:`, `tel:`, `intent:`, app links) open in Android only when the person taps them on the revealed website. A hidden context launches nothing without a `handoff` grant ([grants](interactions.md#user-actions-and-grants)).
- The website's own Share button (`navigator.share` with a title, text or link) opens Android's share sheet on declared origins while the website is revealed and the person just tapped it. A hidden page cannot share, and files are not shared.
- From the applet UI, share with `hacklet.share` and open another app with `hacklet.links.openExternal` ([website features](interactions.md#website-features)).

A tapped link that opens a new window (`target="_blank"`) on the revealed website goes where its address belongs:

| The link's site | Where it opens |
| --- | --- |
| One of this applet's origins | The same context, as a new entry. The routes decide what shows |
| A site another installed applet uses | That applet, with its own screen for the page. Several such applets ask the person to choose |
| Any other site | A website sheet over the revealed website, in the same sign-in. Back goes back inside the sheet, then closes it |

A window that a script opens from a tap, such as a sign-in with another account provider, opens as the sheet so the page keeps `window.opener`. A hidden context opens a window only with a `window` grant; that window shows as a sheet over the applet under the website bar, and closing it returns to the applet. Any other window from a hidden context, and any window without a tap, is refused: a page module never relies on `window.open` or on clicking a `target="_blank"` link, and navigates to the link's URL instead.

## Links from other apps

A link the person shares with Hacklet, or types in Open a link on the Home screen, asks first. The chooser lists Open in *applet* for each applet whose manifest declares the link's origin, then Create a new applet.

- An applet opened this way starts again with the link loaded in the context whose start page is on that origin, or in the first context, and the UI hears `showContext` for it.
- The router decides what shows: a route renders its screen, any other page shows the website. Hacklet does not pin the website for a shared link.
- The link has a fresh history, so Back from its first entry leaves the applet and, for a link shared from another app, returns to that app.
- Hacklet opens only `https` links: an `http` link from another app or Open a link is refused with a message, and a website page cannot load `http`. Manifest origins and start URLs are `https`.

## The switch to the website

When a context starts showing the website, the shell reveals that context's page under the website bar; when it returns to the applet, the shell covers it again. No screen code runs for the switch. Design for it:

- When the website is shown, the router shows it first and then tells the UI, so the screen changes under the website unseen. When the applet returns, the router tells the UI first, so the screen renders before the website hides.
- While the website or a window it opened covers the applet, Hacklet does not draw the applet's UI. While the UI is quiet its document is hidden: `visibilityState` is `"hidden"`, animations and `requestAnimationFrame` pause, and timers run at most about once a second.
- Do not read `visibilityState` to learn whether the applet is covered. `useRevealed()` returns the id of the context whose website is shown, or `null` while the applet is.
- End a script animation that is running when the website is revealed with `finish()`, as the screen stack does.
- A link to a page the applet does not customize opens the website in the same session and history. Back goes to the previous entry, which shows the applet screen again if it has a route.
- A signed-out person who opens a page that needs an account sees the site's sign-in, and after signing in the applet screen returns on its own ([pins](#pins)).

## Route inventory

Record every route in `.specs/current.md` by its id in `src/routes.ts`:

- an example URL, its screen and its context;
- its `ready` read, or the feed that says it is ready;
- its loading, empty, sign-in and error behavior;
- how the person gets back;
- its verification status.

List the pages that show the website on purpose beside the routes. A route in the table is not evidence that the page renders; verify it on the device ([verification](verification.md)).
