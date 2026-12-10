# Native feel

The person using an applet should not be able to tell where the app ends and the website begins, except when they asked to see the website. They judge it at each moment: when it opens, when they tap, when a screen changes, when something is slow or fails. One website flash, one tap that shows nothing or one screen that jumps makes a correct applet feel like a web page.

This guide is the authority on what the person sees. The [UI kit](ui-kit.md) holds the code to copy; [performance](performance.md) owns every speed budget and measurement; [navigation](navigation.md) owns when the website shows and how a screen opens; [interactions](interactions.md) owns what a write or command means. Read this guide before writing any UI. The [polish skill](../skills/genesis-polish-applet/SKILL.md) audits an applet against it.

## The bar

1. **The website never flashes.** A routed page shows its applet screen from the first frame. The website shows only for the reasons in [navigation](navigation.md#when-the-website-shows); a slow, failed or empty page ends in the screen's own loading, error or empty state.
2. **It is as fast as the official app**, within the [budgets](performance.md#budgets).
3. **Every tap answers in the next frame** with a pressed state, and shows its destination before the hidden page answers ([opening a screen](navigation.md#opening-a-screen)). Every action ends in an outcome the person can see.
4. **Every change has a direction.** Forward pushes, Back pops, tabs fade through, sheets rise. Nothing waits for an animation.
5. **The screen tells the truth.** Loading, empty, stale, error, signed out and unknown look different. Nothing shows a value the site has not sent, and nothing claims a success the site did not confirm.
6. **Nothing is lost.** Back restores the previous screen at once with its scroll position. Drafts, filters and selections survive Back, reloads, the website and the keyboard.
7. **It looks like the product's mobile app**, in light and dark, at 200% text and the narrowest width.
8. **It works for everyone.** Screen readers, reduced motion, 48 dp touch targets and the system Back gesture all work.

## Order of work

1. **Foundation first.** Copy the [UI kit](ui-kit.md) into `src/` before the first screen: theme tokens and base styles, the screen stack wiring, toasts and progress, skeletons and state components, pull to refresh. Set its tokens to the product's look. Replace a kit part only with one that keeps its behavior. Screens written before the foundation stay without motion, toasts and progress.
2. **Map the coverage.** Route every URL each core journey lands on ([navigation](navigation.md#route-every-landing-url)) and record the pages that show the website on purpose ([route inventory](navigation.md#route-inventory)).
3. **Build each screen with all of its [states](#screen-states)** before moving to the next screen.
4. **Wire every control to its [feedback](#controls-and-feedback).**
5. **Check [motion](#motion) and Back** on the device.
6. **Audit on a device** with the [polish skill](../skills/genesis-polish-applet/SKILL.md), and record the [acceptance](#acceptance) list in the current spec ([records](applet-records.md)).

The UI rules below are defaults ([rules](rules.md#defaults)). A user may ask for a spinner instead of a skeleton, less motion or another look for the website cue; the accessible status, honest states, feedback after each action, and the website opening only on explicit intent stay.

## Design

### Choose the reference

- Build each screen like the source product's native mobile app, translated to Android conventions. Where the app is unavailable or a detail is uncertain, inspect the mobile website. Record the reference and the user's corrections in the current spec.
- Connected screens and new features share one set of tokens and one density.
- "Build an app for X" does not authorize a generic card dashboard, oversized buttons or an unrelated theme. Matching a reference adds no features, ads or account actions the user did not ask for, and copies no other product's features.
- Write semantic markup from the records the feed stores hold. The reference is a design input: never copy its DOM or stylesheets, and never render its HTML.

### The shell

- The shell draws the Genesis menu button over every screen and over the website: a 48 dp target in the top-end corner, 8 dp from the top and 6 dp from the edge. Its menu holds reload, View website, service connections, applet info and the shell's other entries. An applet cannot hide it.
- Keep every screen's first row clear of that corner: the kit's `.menu-corner` float or `--menu-corner` padding.
- Never draw a menu of your own, a back arrow, the applet's name in a bar, or the website's header, footer or sidebar.
- When a context shows the website, the shell puts a website bar above it, at least 64 dp tall, with the page title, the host and Done. The applet's UI never draws or restyles this bar, and screens shown next to the website do not imitate it.
- Use one bottom tab bar for the product's main sections. A tab selects its context (`select`) or opens an overlay screen (`navigate({ screen, mode: "root" })`) ([tabs](navigation.md#tabs-and-overlay-screens)). Show the bar on tab roots only. Keep content tabs, filters and contextual actions inside the screen.
- Reselecting the shown tab returns it to its start page; on the start page, `ScrollMemory` scrolls it smoothly to the top.
- Set `shell.accent` in `applet.json` to the brand color (`#rrggbb`) and `shell.icon` to a square PNG under `assets/` ([manifest](sdk-reference.md#manifest-appletjson)). Without an icon the shell draws the applet name's first letter on the accent.

### Tokens

Define the tokens in `src/theme.css` ([UI kit theme](ui-kit.md#theme)) and use them in every rule, including features the website lacks:

| Group | Tokens |
| --- | --- |
| Color | `--canvas`, `--surface`, `--ink`, `--ink-2`, `--ink-3`, `--line`, `--accent`, `--on-accent`, `--danger`, `--press`, `--skeleton`, `--shimmer`, `--toast`, `--on-toast`, `--shadow`; each with a dark value |
| Layout | `--edge`, `--radius`, `--menu-corner`; row density, avatar and icon sizes, media ratios |
| Motion | `--ease-out` (entrances), `--ease-in` (exits), `--ease-spring` (small pops), `--dur-short` 150 ms, `--dur-medium` 250 ms, `--dur-long` 350 ms |
| Controls | icon family and weight, button shapes, inputs, tab indicator, pressed, focus and disabled states |

- Set the canvas and text colors explicitly on `html` and `body`. Follow the system theme unless the product has its own setting, which sets `data-theme` on `html`.
- Use the system font stack unless a permitted font asset exists.
- Panels (sheets, menus, dialogs) are opaque. Keep density compact and readable.
- The SDK's stack styles read `--canvas` for screens, `--surface` for sheets and `--scrim` for the backdrop when the theme sets them.

## Screen states

Each routed screen draws every state below, checked in this order ([UI kit wiring](ui-kit.md#wiring)). A screen reads a feed store with `useStore` (a `FeedSnapshot` status), or its watches with `useScreenData` (a `ScreenPhase`).

| State | Feed status · screen phase | What shows | Never |
| --- | --- | --- | --- |
| Signed out | route `auth` · `auth` | The site's sign-in, chosen by the router ([navigation](navigation.md#when-the-website-shows)) | A screen that pretends to be signed in |
| Error, nothing to show | `error` · `error` without data | The message, a Retry that calls `reload()` and View website (`viewWebsite()`) with the [website cue](#controls-and-feedback) | A blank screen, a skeleton forever, a raw error code |
| Confirmed empty | `ready` with no items · `empty` | A short message and the next useful action | "No results" from a page still loading or stale |
| Nothing known | `loading` · `loading` | The destination's [skeleton](#loaders-and-skeletons) | A spinner in the middle, another screen's skeleton, fallback text |
| Seeded | · `seed` | What the tapped row knew, with placeholders for the rest | A skeleton over what is known |
| Content | `ready` · `fresh` | The records, faded in once if a skeleton showed | A value the site did not send |
| Refreshing | `stale` · `stale`, or `fresh` with `refreshing` | The content, the delayed progress bar, `aria-busy` on the scroller | A skeleton over content the person was reading |
| Refresh failed | `stale` with `error` · route `error` with kept data | The content and an inline "Couldn't refresh. Showing the last copy." | Dropping the content |

- **A destination shows at once.** Opening a detail, profile or other destination shows its screen, and its skeleton or seed, on the tap's next frame, while the page loads ([opening a screen](navigation.md#opening-a-screen)). A detail opened from a list draws the tapped record on its first frame, from `useEntity` or the screen's `seed`.
- **Unknown is not empty.** A field the site has not sent yet is missing, not empty. Never show "No results", "0", "(no subject)" or any fallback text from an incomplete record. Keep the skeleton, or the field's placeholder, until the feed is `ready`; only then may a still-missing field take its fallback.
- **Nothing flickers.** Data arriving never remounts what shows: rows keep the feed's keys, and a seeded screen keeps its nodes and layout when the real record replaces the seed. A re-render never restarts an animation: start it from a class added once, not from a `key` or inline style that changes.
- A feed's error affects only what that feed shows: keep the rest of the screen and say which part could not be read.

## Loaders and skeletons

Choose the loader from what the screen already shows. Never show two loaders for the same work.

| The screen shows | Loader |
| --- | --- |
| Nothing for this page yet | The destination-shaped skeleton |
| Content, while it reloads or is stale | The content, a thin indeterminate progress bar under the header, `aria-busy` on the scroller |
| Content, while a command on it runs | The same progress bar, and that command's controls disabled |
| A list loading more at its end | A spinner inside the Load more control, which stays disabled |
| A control's own work (Save, Send, Retry) | The control's ongoing label ("Saving…"), disabled |

- **250 ms before a loader shows; once shown, it stays at least 500 ms.** A fast load shows no loader at all, and a loader never blinks on and off. This holds for skeletons, progress bars and spinners.
- **Kept data shows at once.** A persisted feed's last copy replays at start as `stale`; draw it without a fade and without a skeleton first ([start from kept data](performance.md#start-from-kept-data)). Show a skeleton only when the feed is `loading` and nothing is kept.
- **A skeleton is shaped like its destination's content.** One skeleton per destination: a list, a grid, a detail, a profile and a search results page each get their own, with the real row height, media ratio, header and tabs. A search screen whose results are a grid gets a grid skeleton. Keep known headings, tabs and the Close or Cancel control live.
- **A skeleton is neutral:** `--skeleton` grays in light and dark, never the accent.
- **A skeleton's shimmer animates `transform` or `opacity`, never `background-position`.** Paint and animate it from one class: the kit's `.sk` paints the shape and runs the shimmer pseudo-element; shape classes (`.sk-line`, `.sk-avatar`) set size and radius only. A more specific rule that sets `background` or `animation` on a shape stops the shimmer, and a still skeleton looks frozen ([UI kit states](ui-kit.md#states)).
- **Never cover with a skeleton** content during a refresh, an error, a sign-in prompt, an empty result or a draft.
- When content replaces a skeleton, fade it in once (about 240 ms, the kit's `.reveal`). Cached content does not fade.
- **A spinner is centred in the area it stands for**: in the Load more control, in the button, in the indicator disc. It turns around its own centre: centre the glyph in its view box and give the turning element a square box.

## Stale data and errors

Genesis keeps the last copy of each watch per history entry and, for persisted feeds, across starts ([website state](services-and-data.md#website-state-is-kept-by-genesis)). On Back or a reload the screen shows that copy at once as `stale` and updates in place when the page publishes.

- Render stale content normally, with the delayed progress bar and `aria-busy`. Feed stores keep their items while the next page loads, so a reload never blanks the list.
- Controls on stale content stay enabled: opening a row only navigates, and a write targets its record, which the page proves first ([writes](interactions.md#writes)).
- When the reload fails, keep the content and show the inline "Couldn't refresh" message.
- An error with nothing to show names the site and the reason (`LoadError` in the [UI kit](ui-kit.md#states)): "did not answer in time" for `NOT_READY` or `DEADLINE`, the error's message otherwise.

## Motion

Motion explains a change: where a screen came from, which control acted, what happened. Do not add motion that explains nothing, such as a bounce on every row.

- **Motion never blocks.** The new screen is live from its first frame. Taps, records and Back never wait for an animation.
- **Choose motion from where the screens sit**, never from which button was tapped, so Android Back, the website's own links and `navigate` animate alike. `router.transition` (`useTransition()`) carries the change's `kind`.
- **Durations stay between 150 and 350 ms**, from the tokens. Entrances use `--ease-out` and run a little longer than exits, which use `--ease-in`. Use `--ease-spring` only for small elements.
- Animate only `transform` and `opacity` on screens, pressed states, shimmer and toasts. Never animate `height` on a long list, except the one row that is leaving.
- Mirror horizontal motion under right-to-left layouts (the stack does).
- Animate a control the person touched, such as a like, at once from the optimistic overlay, before the site answers.
- Genesis does not animate the switch between the applet and the website ([the switch](navigation.md#the-switch-to-the-website)).

| `kind` | Change | Motion |
| --- | --- | --- |
| `push` | A new history entry or a deeper overlay screen | The new screen slides in 32 px from the end edge while fading in; the old one shifts toward the start and fades |
| `pop` | Back to a lower index, or an overlay screen closing | The reverse of push |
| `select`, `replace` | Another context or tab root (`mode: "root"`), or another screen in place | Fade through: the old screen fades out quickly, the new one fades in from 98% scale |
| `reveal`, `cover` | The website shown over the applet, or the applet back over it | None |
| `none` | The first screen, or the same screen with new params | None; a filter or sort crossfades its content only |

## The screen stack

Render the router's screens with `ScreenStack` from `@nirvanacp/sdk/react`. A hand-written transition that copies the outgoing screen costs the tap its first frames. Give it a component per screen id and a `ScreenPresentation` (`page`, `sheet`, `drawer`, `modal`, `viewer`) for the screens that are not pages; the [UI kit wiring](ui-kit.md#wiring) shows the shell.

```tsx
import { ScreenStack, type CurrentScreen, type StackChange, type StackMotion } from "@nirvanacp/sdk/react";

const SCREENS = { feed: Feed, saved: Saved, item: Item, compose: Compose, menu: Menu, photo: Photo };
const TAB_ROOTS = new Set(["feed", "saved"]);
const presentationOf = (screen: CurrentScreen) =>
  screen.id === "photo" ? "viewer" : screen.id === "menu" ? "drawer" : screen.id === "compose" ? "sheet" : "page";
// Tabs that are pages of one context: the router reports push or pop, but the change fades through.
const motionOf = ({ from, to }: StackChange): StackMotion | undefined =>
  from && TAB_ROOTS.has(from.id) && TAB_ROOTS.has(to.id) ? "fade" : undefined;

<ScreenStack screens={SCREENS} presentations={presentationOf} motion={motionOf} />
```

- `presentations` is a record or a function of the screen, read once when the screen first shows. `motion` gets a `StackChange` (`{ kind, from, to }`) between two pages and returns a `StackMotion` (`push`, `pop`, `fade`, `none`) or undefined for the default. Sheets, drawers, modals and viewers keep their own motion.
- **Screens under the front one stay mounted:** up to 3 per context (the overlay screens count as one) and 6 in all. Back returns to a kept screen with its state and scroll position; an older one renders fresh.
- **Covered screens are frozen.** The SDK hooks inside them (`useStore`, `useWatch`, `useRecord`, `useEntity`, `useScreenData`, `useContextState` and the router hooks) hold their updates until the screen is in front again. A covered screen is `inert` and hidden with `visibility: hidden` and `content-visibility: hidden`. `useScreenActive()` tells a screen whether it is in front, for its own timers or video.
- **A screen under a sheet, drawer, modal or viewer stays in view and inert.**
- **A leaving screen never draws the route it is leaving for:** a screen renders the router's state only while it is the router's front screen.
- Changes within 90 ms of each other play as one. While the website is revealed or the document is hidden, the stack finishes its motion at once.
- The stack fills its nearest positioned ancestor: give the element around it `position: relative` and a height. Each screen is a flex column on `--canvas`, so a screen's scroller takes `flex: 1; min-height: 0`.
- The stack's styles are injected once, first in the document, inside `:where()`, so any applet rule overrides them. Style through `nv-stack` and `nv-screen` (or `className` and `screenClassName`), and sheets through `nv-sheet-host`, `nv-sheet`, `nv-sheet-backdrop` and `nv-sheet-grip`.
- With `ScreenStack`, leave the router's `viewTransitions` option off. A small applet without React may pass `viewTransitions: true` for a short cross-fade, skipped under reduced motion.
- Read the router through the narrow hooks ([reading the router](navigation.md#reading-the-router-in-screens)).

## Sheets, drawers and modals

A screen presented as `sheet`, `drawer` or `modal` renders inside a `SheetHost`: a panel over a backdrop, a modal dialog (`role="dialog"`, `aria-modal`). The screen component renders only the panel's content.

| Presentation | Opens | Closes |
| --- | --- | --- |
| `sheet` (compose, a form, a picker) | Rises from the bottom edge over a fading backdrop | Sinks; one sheet replacing another swaps the panel while the backdrop stays |
| `drawer` (navigation) | Slides in from the start edge over the dimmed screen | Slides back out |
| `modal` | Scales in from 94% at the centre | Scales out and fades |

- **Back closes the open menu, sheet or dialog before it leaves the screen.** A backdrop tap, Escape and Android Back close a routed sheet through `router.back()`. Build dialogs as overlay screens, or guard them with `setLeaveGuard` or `genesis.onBack`, so Android Back reaches them ([Back](navigation.md#back)).
- A sheet follows a drag on its grip, a drawer a horizontal drag across it. The panel closes past a quarter of its size or on a fast flick, springs back otherwise, and closes from wherever the drag left it. While dragged it carries `nv-dragging`; past the quarter, `data-armed`, so a style can mark the moment, such as `.nv-sheet[data-armed] { opacity: .9 }`.
- Focus moves into the panel when it opens and returns to the element that had it when it closes.
- A sheet that is not a routed screen, such as a confirmation inside one screen, renders `<SheetHost onClose={…}>` itself; it rises when it mounts, and its owner unmounts it to close it.
- **Keyboard-safe:** a sheet or dialog scrolls its body and keeps Close, Cancel and the confirming action reachable with the keyboard open and on short screens. Footers do not clip; drafts and warnings survive. Keep a warning beside the control it warns about.
- Popovers and menus grow from the corner nearest their trigger (`transform-origin`), from 90% scale and transparent, in about 180 ms, and close at once on a choice, an outside tap or Back.

## Viewers

A `viewer` screen (a photo, a video) fills the stack over the screen under it and grows from the element the person tapped.

- Mark the element it opens from with `data-viewer-source` and the element that shows it with `data-viewer-target`. With matching names (`data-viewer-source="photo-42"`, `data-viewer-target="photo-42"`) it grows from that element; with an empty `data-viewer-source`, from the marked element tapped within the last 2 seconds.
- Closing shrinks it back into the source while the source is still in the screen under it, and fades otherwise.

## Controls and feedback

- **A tap shows its pressed state within one frame, through `transform` or `opacity` only**, never `background`, `box-shadow` or size. Rows and list buttons fade in a `var(--press)` state layer on a pseudo-element; buttons, chips and pills scale to about 0.97, icon buttons to 0.92, floating buttons to 0.94. The kit's base styles remove the web tap highlight, the double-tap zoom delay (`touch-action: manipulation`) and text selection on controls ([UI kit theme](ui-kit.md#theme)).
- **The whole row opens its item.** A list row is one tappable target with one pressed state. Controls inside it (vote, save, menu) call `event.stopPropagation()` so their tap does not also open the item, and keep their own 48 dp target.
- **Toggles** (like, vote, follow, save) switch at once, everywhere the record shows, from the data layer's optimistic overlay, and settle by the site's response ([writes](interactions.md#writes)). Play one small `--ease-spring` pop when they turn on; none when they turn off.
- **Badges and counts** pop when their value changes (key the element by the count). **Segmented controls** slide a thumb. **The selected tab's** indicator grows behind its icon; the tab bar slides up with a section root.
- **Busy controls stay busy at least 800 ms** from the tap, disabled meanwhile, so a fast failure is still seen and a second tap never sends a second write. Give up the busy state after about 4 seconds without an answer and let the screen's own state speak. `useBusy` and `RetryButton` in the [UI kit](ui-kit.md#feedback) do this.
- **The website only on intent.** A control that shows the website (`viewWebsite()`, or a link to a page without a route) carries the external-arrow cue, visible before activation, with the accessible name "opens website" (`WebsiteCue` in the [UI kit](ui-kit.md#states)). An explicit label such as "View on website" keeps its wording.

Every action ends in a visible outcome, chosen from its result ([evidence and outcomes](interactions.md#evidence-and-outcomes)):

| Situation | Feedback |
| --- | --- |
| A toggle | The new state at once; a failure rolls it back with a toast that says why |
| A command on the open screen (archive, delete, move) | Its toolbar disabled, the progress bar, then a toast with the result; close the screen when the page goes away |
| A row removed by swipe or command | The row slides out and its height collapses; on failure it slides back and a toast says why |
| Completing an item | The checkmark pops, the title dims, a pause of about 380 ms, then the item leaves and a toast offers Undo |
| A removal, a dismissal, a bulk change | A toast with Undo that restores exactly what was removed, through the same path as the change |
| A result that is not known (`unknown`, `retry`) | A toast that says the result is uncertain, with a way to check or try again; never a success |

**Toasts** ([UI kit feedback](ui-kit.md#feedback)) slide up above the tab bar, stay about 4 seconds (longer with Undo), and slide down when they leave. One at a time; a new one replaces the old. A floating action button moves up while a toast shows. Undo and View are real buttons with 48 dp targets, and the region is `role="status"`.

## Pull to refresh

Where the product has pull to refresh, add it to the scrolling list (`usePullToRefresh` and `PullIndicator` in the [UI kit](ui-kit.md#pull-to-refresh)), and keep a labeled Refresh control too, at the end of the list or in the empty state.

1. Only with the scroller at the top, follow a downward touch at half the finger's distance, up to about 112 px, with a round indicator that turns with the pull.
2. Past about 72 px, mark it armed (accent color). Releasing before that springs it back.
3. On release when armed, call `reload()` (or `reload(contextId)`) and keep the indicator spinning at its rest position until the page has started loading and finished, or 10 seconds pass. Show the progress bar meanwhile.
4. **The indicator keeps its angle when it hands over from pulling to spinning:** the spin starts from the angle the pull reached (the kit's `--turn`), never from zero.

- Keep the current query and filter. Wait for the real result and allow failure.
- Never handle the pull on inputs, horizontal scrollers, nested scrollers, media or dialogs, and never during a swipe on a row.

## Gestures

- Follow the finger exactly while dragging: turn transitions off with a dragging class, set the transform from the touch, and turn them back on for the settle.
- Decide the direction after a few pixels. A mostly vertical move scrolls and cancels a horizontal gesture.
- Show the threshold: the action icon under a row grows, a sheet carries `data-armed`, the pull indicator takes the accent.
- Release past the threshold finishes the motion with `--ease-out`; release before it springs back.
- Every gesture has a visible control that does the same thing, for screen readers and switch access.

## Accessibility

- Buttons and links are real `button` and `a` elements, or carry the matching role and keyboard behavior.
- Icon controls have an accessible name that includes their state ("Saved", "Upvote, voted").
- Focus is visible (`:focus-visible`). Opening a sheet moves focus into it; closing returns it to the opener.
- Body text contrast is at least 4.5:1 in both themes. Text scales with the system font size, and layouts survive 200% text.
- Standalone controls have at least 48 × 48 dp of touch area. Inline links inside text may stay inline.
- Loaders carry `role="status"` or `role="progressbar"` with a label; a loading scroller carries `aria-busy`; errors carry `role="alert"`.

## Reduced motion

- Under `prefers-reduced-motion: reduce`, `ScreenStack` replaces every screen, sheet and viewer motion with a 120 ms opacity change, and a `SheetHost` rendered outside the stack appears at once. Both read the setting per change, so changing it applies without a restart.
- Shimmer and spinners stop; the skeleton and a full, half-opaque progress bar stay. The completion pause is zero. Pressed states may keep their color change. Every state change still shows.
- Set durations to zero rather than `animation: none`, so an animation with `forwards` or `both` still lands on its end state, and cover `*, *::before, *::after`: a loader drawn on a pseudo-element, such as a progress bar's `::before`, keeps running under a rule that names only `*` ([UI kit theme](ui-kit.md#theme)).

## Content and layout

- **Reserve space for everything that loads:** `width` and `height` or `aspect-ratio` on images and media, fixed avatar sizes, skeleton rows of the real row height. Nothing below moves when content arrives ([lists and images](performance.md#lists-and-images)).
- Images fade in when they load and fall back to a neutral shape or initials when they fail.
- Show counts in the product's format (1.2K) and dates as the product does (relative for recent ones). An unknown count stays hidden, never 0.
- Show active states (liked, voted, followed, saved) from the site's data, or from the optimistic overlay while a write is pending.
- Truncate long titles and names with an ellipsis or a line clamp. Check long words, long names and right-to-left text.
- Lists key rows by the feed's keys and load more at the end with a spinner inside the control ([loading more](interactions.md#loading-more)); render them narrowly ([render narrowly](performance.md#render-narrowly)).
- Inputs set `inputmode`, `enterkeyhint`, `autocapitalize` and `autocomplete` for what they hold. A composer focuses its field when it opens.
- Both themes, 200% text, long text and the narrowest width stay readable.

### Composers and attachments

- Picked photos, videos and files show in the composer as thumbnails from each file's `previewUrl` (`useFilePicker`), each with a Remove button, plus the count and the site's limit ([website features](interactions.md#website-features)).
- Disable Add at the site's limit. Picked files stay until posted, removed or the screen closes. Never store file ids.

## Common mistakes

| Symptom | Cause | Fix |
| --- | --- | --- |
| The website flashes over a screen | A landing URL has no route, or the router's default table decided | [Route every landing URL](navigation.md#route-every-landing-url); pass the applet's `decide` |
| Opening a detail flashes the previous screen | The screen clicked the site's link | `navigate({ url })` with the record's URL ([opening a screen](navigation.md#opening-a-screen)) |
| A skeleton flashes before cached rows | The first frame was reported before the kept copy came | [Start from kept data](performance.md#start-from-kept-data) |
| Rows jump or blank while the next page loads | Rows keyed by index, or a store emptied on navigation | Key rows by the feed's keys; feed stores keep their items |
| The skeleton looks frozen | A shape rule outranked the shimmer, or no shimmer | Paint and animate from `.sk` only; check it moves on the device |
| The skeleton is a list but the results are a grid | One skeleton reused for another destination | One skeleton per destination shape |
| "(no subject)" or "0 comments" flashes before the content | A fallback rendered from an incomplete record | Keep the placeholder until the feed is `ready` |
| A loader blinks for a frame | No show delay or minimum hold | 250 ms before showing, 500 ms held |
| Retry or Save shows nothing when tapped | The work failed faster than a frame | Busy at least 800 ms from the tap |
| Tapping a row's vote also opens the item | The inner control let the tap reach the row | `event.stopPropagation()` in the inner control |
| The pull indicator jumps when it starts spinning | The spin started from 0° | Start the spin from the pull's angle |
| A spinner wobbles or sits off-centre | The glyph is off-centre in its view box, or the box is not square | Centre the glyph; square turning box, centred in its area |
| A spinner keeps turning with Remove animations on | The reduced-motion rule missed `::before` and `::after` | Cover `*, *::before, *::after` |
| A covered screen's timer or video keeps running | It ignored whether the screen is in front | Gate it on `useScreenActive()` |

## Acceptance

Copy this list into the current spec's Native feel section and mark each item verified on a device, failed, or not applicable, with the evidence ([records](applet-records.md), [verification](verification.md)). Measure speed against the [budgets](performance.md#budgets).

- [ ] Cold start signed in and signed out: no website flash and no skeleton flash; kept rows show at once.
- [ ] Every speed measure in [performance](performance.md#budgets) meets its budget.
- [ ] Every core journey's landing URLs are routed, or recorded as website pages on purpose.
- [ ] Every routed screen has its own destination-shaped, shimmering skeleton, an error with Retry and View website, a confirmed empty state, a stale state and a refresh-failed message.
- [ ] No screen shows "No results", "0" or a fallback text before its feed is `ready`.
- [ ] Loaders wait 250 ms before showing and stay at least 500 ms; spinners are centred in their area.
- [ ] The shimmer moves on the device, animates only `transform` or `opacity`, and is painted from one class.
- [ ] Opening a detail shows its screen at once, with the tapped record on its first frame.
- [ ] Every control shows a pressed state in the next frame, through `transform` or `opacity`.
- [ ] A whole list row opens its item; its inner controls do not.
- [ ] Busy controls stay busy at least 800 ms; every action ends in a visible outcome; removals offer Undo; `unknown` is never shown as success.
- [ ] Back closes overlays first, restores the previous screen at once with its scroll position, and the system gesture works.
- [ ] Screen changes push, pop, fade through, rise and grow as [motion](#motion) describes; no leaving screen stays after rapid Back.
- [ ] Pull to refresh follows, arms, spins from its pulled angle and clears when the page is ready; a labeled Refresh control exists where the product has refresh.
- [ ] Sheets keep Close, Cancel and the confirming action reachable with the keyboard open.
- [ ] Controls that show the website carry the cue; the website appears nowhere else in the journeys.
- [ ] Light and dark, 200% text, the narrowest width and Remove animations checked on the changed screens.
