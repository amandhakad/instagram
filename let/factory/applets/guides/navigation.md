# Navigation

An applet has one to three contexts. Each context is a live website session with one history, the website's own. The screen the user sees is the active context's current page rendered by the applet, or the website itself when the applet does not customize that page (see [presentation](presentation.md)). Overlay screens show applet data above the active context. The shell owns the floating Genesis menu button, the website bar and Android Back.

## Routes live in code

The manifest declares the origins and the contexts. The routes and screens are the router's options, kept in `src/routes.ts`:

```ts
import type { RouterRoute } from "@nirvanacp/sdk/router";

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

Routes match in order: the first route whose `pattern` and `query` keys match a URL renders its `screen` (the route id by default). A URL without a route shows the website.

| Route field | Meaning |
| --- | --- |
| `id`, `pattern`, `query` | The route's name, its path pattern, and the query keys that must be present |
| `screen` | The screen it renders; defaults to `id` |
| `context` | The context a URL with this route opens in from a tab root or an overlay screen |
| `ready` | A `value()` read whose truthy value says the page is ready; without it, a bound page is ready. A screen that shows a feed needs none: the feed store's status says when its records are there |
| `requiresAccount` | A signed-out account shows the website's sign-in instead of the screen |
| `website: true` | The route is known but always shows the website |
| `onError` | `"applet"` (the default) keeps the screen up on error and past the loading deadline, where it shows its own error state. `"website"` shows the website then. `RouterOptions.onError` sets it for every route that sets none |
| `navigation` | `"inPage"` makes `navigate({ url })` to this route ask for in-page routing, as `sameDocument: true` does, where `limits.inPageNavigation` is true and the URL is on the context page's origin. `"load"` (the default) loads it. `RouterOptions.navigation` sets it for every route that sets none; `sameDocument` on the call, `true` or `false`, wins over both |

`account.signedIn` is a `value()` read whose value names the account while signed in, such as the user name, `false` while signed out, and `null` while the page does not say. A read without a match counts as `null`, so a read that can see a signed-out page should return `false` there. The router compares account values by their JSON value, and any other value counts as another account. Return a value that stays the same while the same person is signed in; a plain `true` works but cannot tell two accounts apart. A page that shows nothing about the account keeps the account already known. `account.signInUrl` turns a URL that needs the account into the site's sign-in URL, or returns `null`.

When the account changes (signed in, signed out, or another person), no copy of an earlier account's pages may show. Every context forgets the copies its watches kept for Back. The other contexts settle their pending inputs as `unknown` with `CONTEXT_REPLACED`. Those whose website is not shown also clear their data and reload; the context whose website is shown keeps its page and reads it again. `decide` replaces the presentation rules ([presentation](presentation.md#the-rule)).

### Route patterns

Routes match only `https:` URLs on the manifest's origins; any other URL shows the website. A `pattern` starts with `/` and is at most 256 characters. Its segments are:

| Segment | Matches |
| --- | --- |
| A literal, such as `news` or `item.php` | That exact path segment, case-sensitive. Letters, digits and `_ . ~ @ -`. |
| `:name` | Any one non-empty segment. Its decoded value becomes `params.name`. The name starts with a letter and has letters, digits and `_`. |
| A trailing `*` | The rest of the path, in `params.rest` (`/user/*` matches `/user/ada/posts` with `rest` `ada/posts`). The bare prefix matches too, with an empty `rest`. |

- `/` matches only the site root.
- A trailing slash in the URL is ignored: `/news/` matches `/news`. An empty segment in the middle, as in `/news//2`, matches no literal or `:name` segment.
- Path segments are percent-decoded before matching.
- `query` lists keys that must be present in the URL. Their values become params under the same names, and other query keys are ignored. A route cannot select by a query value; read the value in the screen.
- A pattern outside this syntax, such as `/item?id` or `/:id-:slug`, never matches, and nothing reports it. Check that each route's screen appears on its page.

There is no exclusion syntax: the first route that matches wins, so put a narrower route before a broader one (`/user/settings` before `/user/:name`). `createRouter` warns in the console about a route that an earlier route always matches first, because no URL can reach it.


### Route every landing URL

A route covers the URL the site actually shows, not the URL the applet asked for. Sites redirect: `/home` to `/` or the reverse, a locale prefix such as `/en/`, a trailing slash, an `m.` host, an added query such as `?tab=`, or a signed-out landing page in place of the feed. When the landing URL has no route, the user sees the website where a screen should be.

For each core journey, open its start URL on the device signed in and signed out, follow the site's redirects, and note the URL each page settles on (the route status's `url`, or the website bar's host and title). Give every URL the applet customizes a route, with patterns for the variants. Record the pages that show the website on purpose, such as sign-in and settings, in the current spec's route table, so any other website page in a journey reads as a defect.
## One history per context

Every route screen is a history entry of its context. Opening an item pushes the item's URL in the context, and Back goes back in the context's history, so the applet and the website share one history and the user can move between them without losing their place. There is no separate screen stack for route screens.

```ts
const { navigate } = useRouter();

navigate({ url: "https://example.com/item?id=42" });                 // a page in the active context
navigate({ url: "/newest", mode: "replace" });                        // relative to the current page, replacing it
navigate({ url: "https://example.com/account", context: "me" });     // a page in another context
navigate({ url: "/album/42", sameDocument: true });                   // routed inside the page when the site allows
navigate({ screen: "saved", mode: "root" });                          // an overlay screen
```

| Target | What happens |
| --- | --- |
| `{ url, context?, mode?, sameDocument?, linkHint? }` | Loads the URL in a context and makes that context active. A push or a replace to another page with an applet screen shows that screen at once, `loading`, until the page arrives; a replace mounts it as a new screen in place of the current one. With `push`, when the page shows a link to the URL and the website handles that link in the page, as a single-page website does, the page moves without a reload, so state such as playing audio stays. With `sameDocument: true`, a URL the page has no link to is first offered to the website's own router (see below). Otherwise the URL loads as a new page. The routes decide what shows: a route renders its screen, anything else shows the website. Relative URLs resolve against the active context's page. `mode` is `push` (default) or `replace`. It closes the overlay screens. |
| `{ screen, params?, mode? }` | Opens an overlay screen named in the router's `screens`. `push` (default) adds it, `replace` swaps the top one, `root` makes it the only one. |

`sameDocument: true` is for a single-page website whose router follows the browser's Back and Forward. When the page has no link to the URL to click, or with `replace`, Genesis changes the page's history entry to the URL in place (`history.pushState`, or `replaceState` for `replace`) and sends the page a `popstate` event, as a Back or Forward would. When no element of the page is added or removed and the title stays the same within one second, the website did not route, and the URL loads over that entry, so history holds one entry for it either way and Back stays where it was. A URL on another origin, or with the same path and query as the current page, always loads. Leave it off for a website that renders each page on the server: there the route always falls back, one second late. It also suits only a website whose `popstate` handler reads the URL; one that, say, only closes a dialog on `popstate` shows the old content under the new URL. It applies only to the applet's own navigation; a tap on the revealed website behaves as in a browser.

`linkHint` tells Genesis whether the current page shows a link to the URL, so it can skip looking for one. Pass `"absent"` when the applet knows the page has no such link, such as a URL it built itself, and the navigation goes straight to `sameDocument` or a load; `"present"` when it knows the page has one, such as a row's link read from the page. Omit it when unknown, and Genesis looks as before. An older Genesis ignores it.

A website can seem to answer without routing, when its page changes for another reason. The router covers that: a page it opened in-page that then fails, or is still not ready when its readiness deadline passes, is reloaded once, with a new deadline, before the screen shows the error or the page counts as late. A page that is only slow to bring its data is not reloaded before the deadline. The router's own moves, such as returning a tab to its start page and Done, always load. Turn `navigation: "inPage"` on per route after the routes were tried on the device: an open, and Back from it, each commit in the same document, and the screen shows the right content.

Use `{ url }` for every link that came from the website, so the routes decide where it goes. Navigating to the URL a context already shows switches to that context instead of adding an entry. Navigating to the same URL does not reload it; use `reload()`.

## Which context a URL opens in

`navigate({ url })` without `context` uses the active context, so a link followed from a page stays in that page's history. A route's `context` applies only from a tab root (the active context on its start page) and from an overlay screen. That way a profile link on the Home tab's feed opens in the Home history, while the same link from Search opens in the route's context.

Genesis refuses a navigation it cannot make, such as a URL outside the declared origins. The router logs the refusal to the console. A direct `context.navigate`, `back`, `forward` or `reload` rejects with a `GenesisError` instead, so catch it where the screen should show the failure.

## Contexts start one after another

Genesis starts the context on screen first and the others one at a time a few seconds apart, so the first screen does not wait for pages the user has not opened. A navigation or call that names a context starts it at once. A context that is not on screen rests until the applet uses it (see [how a covered page runs](page-control.md#how-a-covered-page-runs)).

- Each context is a whole live page with its own memory. Declare a context only for a page the user reaches from a tab or a frequent journey. A page used rarely is a navigation inside an existing context.
- A context's page module stays on while the applet watches one of its feeds, so its tapped responses keep reaching the screen.

## Lazy contexts

Use one context by default. Every other context is a second website in memory, and a second site load at launch that competes with the first screen. Declare each additional context `"start": "lazy"` in the manifest:

```json
"contexts": [
  { "id": "primary", "startUrl": "https://example.com/" },
  { "id": "me", "startUrl": "https://example.com/account", "start": "lazy" }
]
```

A lazy context starts the first time the applet uses it: a navigation to it, a `select`, a hold or a page call that names it. Until then it costs nothing. The first context cannot be lazy.

Where `limits.discard` is true, Genesis releases a started lazy context that had no page call, hold or load for 60 seconds, and starts it again on its next use; its watches keep their last data, stale, meanwhile. The SDK has no call that releases a context, so do not design for one: hold the context (`context.hold()`) while it must stay, and otherwise let Genesis release it.

A lazy context also serves writes whose target no open page shows: send it to the target's own page, run the command there, and leave it hidden. The person never sees it ([interactions](interactions.md#writes)).
- Choose a `startUrl` the website does not redirect: open it on the device, note the URL the page settles on, and use that one. A redirect loads the site twice before the first screen. Keep route patterns for both addresses.

## Tabs and overlay screens

Bottom tabs belong to the UI. A tab is either a context or an overlay screen:

```tsx
const choose = () => tab.context ? select(tab.id) : navigate({ screen: tab.id, mode: "root" });
```

- `select(contextId)` switches to that context and closes the overlay screens. The context keeps its history, so each website tab returns where the user left it. Reselecting the current tab off its start page goes to the start page (as a new entry); on the start page it scrolls `ScrollMemory` to the top.
- Overlay screens are applet-only screens (search, saved, settings, a save sheet) that render above the active context. They have no page of their own; read their data from the data layer's feed stores (a feed store names its context), the store or a service, and a context's state with `useRouter().status(contextId)`. Open a screen tab with `mode: "root"`.
- Mark a tab current from `active`, or from `state.overlay[0]` when an overlay is open.

Content tabs, filters and sort controls belong inside the screen. When they correspond to website URLs, navigate to that URL with `mode: "replace"`.

## Reading the router in screens

`useRouter()` re-renders on every router change, route statuses included, so keep it in the shell that picks the screen. A screen reads only what it shows:

| Hook | Re-renders when |
| --- | --- |
| `useRouterActions()` | Never: `navigate`, `back`, `select`, `reload`, `viewWebsite`, `done`, `setLeaveGuard`, with `status()` and `presentation()` read at call time |
| `useScreen()` | The screen or its params change |
| `useRevealed()` | The website is shown or covered |
| `useTransition()` | A new screen change starts |

`router.transition` describes the latest change as `{ seq, kind, from, to }`. `kind` is `push` or `pop` for deeper or back, in a context's history (by `screen.index`) or in the overlay; `replace` for a screen swapped in place; `select` for a tab switch; and `reveal` or `cover` when the website shows or the applet returns. The [`ScreenStack`](motion.md#the-screen-stack) animates from it; an applet that draws its own motion reads it instead of comparing screen keys.

A screen opened from a list reads the record the list already holds until its own feed delivers; `status === "loading"` alone is never a reason for a full skeleton.

## Pins: View website and Done

The user can look at the website for any page: the Genesis menu's View website item, or a screen control that calls `viewWebsite()`. The router pins the context to the website and shows it under the website bar. Viewing the website closes any overlay screens above that context; a screen with a leave guard asks first, and Done returns to the context's route screen, not the overlay. Done on the bar (or `done()`) unpins it and shows the applet screen again, and so does Back while the page has a route: the page's history behind it belongs to the applet's screens. When the website page has no route, Done goes back one entry, or to the context's start page when there is none.

The router also pins a context when a route that `requiresAccount` reads signed out, and opens the `account.signInUrl` there. The pin clears when a ready page with an account arrives. If the user leaves that sign-in with Done or Back, the router goes back past the page that needed the account; when that page was the start page, it selects the primary context instead. When Done changes nothing because the first context's own start page needs the account, Done leaves the applet, so the user is never held on the sign-in.

Open the website only on an explicit action: View website, a control whose label or cue says it opens the website, or a sign-in prompt. Never open it to cover a loading or failed screen; the router does that itself after the deadline.

## Back

Android Back reaches the UI through `genesis.onBack(handler)`. The newest handler runs first, and returning `true` means it handled Back; when none does, Android Back leaves the applet. The router registers one and handles Back in this order, and `useRouter().back()` follows the same order:

1. A leave guard asks for confirmation.
2. The top overlay screen closes.
3. A sign-in that the router opened is left, as described above.
4. The active context goes back one entry in its history. The previous entry shows its last copy at once, marked `stale`, with its scroll position.
5. On a context's first entry, when it shows a page other than its start page that Genesis restored from the saved state after the applet was closed, Android Back returns the context to its start page, replacing the entry; the restored page has no history behind it, and Back should lead to where the person came from in the app. A page opened by a link from outside the applet is not restored: Back from it leaves.
6. Otherwise Android Back leaves the applet, as Back leaves any Android app: its window moves behind the screen it was opened from, and reopening it from Recents within a short while shows the same screen. `back()` never leaves the applet: on a context's first entry it returns the context to its start page when it shows another page, such as one restored or opened by a link, and does nothing on the start page itself.

The UI must answer Back within 300 ms, so keep Back handlers synchronous. A screen that draws its own layer, such as an image viewer, can register a handler with `genesis.onBack` that closes it and returns `true`. Navigating, selecting a tab and opening an overlay screen ask the leave guard first, and any navigation clears it. `navigate({ ..., skipGuard: true })` does not ask: use it for a tap that should go ahead while a guard only intercepts Back, such as a guard whose `onConfirmLeave` clears a selection; set the guard again when the screen shows once more and still needs it. Set a guard with `setLeaveGuard(message)` while a draft is unsaved; replace the default `confirm()` with `onConfirmLeave` when the product has its own dialog.

Menus, sheets and dialogs drawn inside a screen are not history entries. Close them before Back leaves the screen: render them as overlay screens, or set a leave guard while they are open and close them from `onConfirmLeave`. A menu item that navigates clears that guard first, so the confirmation does not intercept it.

## External origins

A context can browse any web page. A link to an origin the manifest does not declare loads in the same context and shows as the website, under the website bar; the page module does not run there. Done or Back returns to the previous entry. Links with other schemes (`mailto:`, `tel:`, `intent:`, app links) open in Android only when the user taps them on the revealed website; a hidden context launches nothing without a `handoff` grant. The website's own Share button (`navigator.share` with a title, text or link) opens Android's share sheet on declared origins while the website is revealed and the user just tapped it; a hidden page cannot share, and files are not shared. From the applet UI, share with `genesis.share` and open another app with `genesis.links.openExternal`, as [website features](website-features.md) shows.

## Links that open a new window

A tapped link that opens a new window (`target="_blank"`) on the revealed website goes where its address belongs:

| The link's site | Where it opens |
| --- | --- |
| One of this applet's origins | The same context, as a new entry. The routes decide what shows. |
| A site another installed applet uses | That applet, with its own screen for the page. Several such applets ask the user to choose. |
| Any other site | A website sheet over the revealed website, in the same sign-in. Back goes back inside the sheet, then closes it. |

A window that a script opens from a tap, such as a sign-in with another account provider, opens as the sheet so the page keeps `window.opener`. A hidden context opens a window only with a `window` grant (see [One-time grants](interactions.md#one-time-grants)); that window shows as a sheet over the applet under the website bar, and closing it returns to the applet. Any other window from a hidden context, and any window without a tap, is refused, so a page module must not rely on `window.open` or on clicking a `target="_blank"` link; navigate to the link's URL instead.

## Links from other apps

A link the user shares with Genesis, or types in Open a link on the Home screen, asks first. The chooser lists Open in *applet* for each applet whose manifest declares the link's origin, then Create a new applet. An applet opened this way starts again with the link loaded in the context whose start page is on that origin, or in the first context, and the UI hears `showContext` for it. The router then decides what shows: a route renders its screen, any other page shows the website. Genesis does not pin the website for a shared link. The link has a fresh history, so Back from its first entry leaves the applet and, for a link shared from another app, returns to that app. Genesis opens only `https` links: an `http` link from another app or Open a link is refused with a message, and a website page cannot load `http`. Manifest origins and start URLs are `https`.

## The Genesis menu

The shell's menu offers Open Genesis, Reload applet, View website, Service connections and Applet info. Do not rebuild these in the UI. Open Genesis shows the Genesis app and leaves the applet where it is. Reload applet recreates the UI and its contexts at their start pages.

## Route inventory

Record every route in `.specs/current.md` by its id in `src/routes.ts`: an example URL, its screen and context, its `ready` read, its loading, empty, sign-in and error behavior, how the user gets back, and its verification status. A route in the table is not evidence that the page renders; verify it on the device.
