# Motion and feedback

The shell does not animate anything inside the applet. The SDK's `ScreenStack` animates screen changes from the router's transition record; loaders and the feedback after a tap are the UI's job. Build them into every new applet from the start, with the same care as the layout: a screen that changes without direction, a tap that shows nothing, or a list that jumps when it loads makes a correct applet feel broken.

Read this with [presentation](presentation.md) for which state to show, [design](design.md) for tokens, and [interactions](interactions.md) for action outcomes. The sections below are defaults (see [default-motion-and-feedback](defaults.md)); a user's own motion choices override them.

## Principles

- **Motion explains a change.** It shows where a screen came from, which control did something and what happened. Do not add motion that explains nothing, such as a bounce on every row.
- **Motion never blocks.** The new screen is live from its first frame. Taps, records, Back and the 300 ms Back deadline never wait for an animation. The leaving screen animates out beside the live one and is never in the way.
- **Every tap answers within about 100 ms.** It shows a pressed state at once. A change the page will confirm shows the requested state at once (see [optimistic display](interactions.md)). Work that takes longer shows progress.
- **Reduced motion gets the same information without the movement.** Under `prefers-reduced-motion: reduce`, swap at once, keep state changes and progress, and drop slides, scales, shimmer and spins.

## Tokens

The motion tokens live in `src/theme.css` next to the color and layout tokens, in the [UI kit](ui-kit.md#theme): `--ease-out` for entrances, `--ease-in` for exits, `--ease-spring` for small pops, and `--dur-short` (150 ms), `--dur-medium` (250 ms) and `--dur-long` (350 ms). Use them in every rule. The kit's reduced-motion rule covers `*, *::before, *::after`, because a loader drawn on a pseudo-element, such as a progress bar's `::before`, keeps running under a rule that names only `*`.

Keep durations between 150 and 350 ms. Entrances use `--ease-out` and run a little longer than exits, which use `--ease-in`, so the outgoing screen is gone before the new one settles. Use `--ease-spring` only for small elements.

## Screen transitions

Choose the motion from where the two screens sit, never from which button was tapped, so Android Back, the website's own links and `navigate` all animate the same way. The router does this: every screen change gets a transition record, `router.transition` (`useTransition()` in React), whose `kind` says how the screen moved.

| `kind` | Change | Motion |
| --- | --- | --- |
| `push` | A new history entry or a deeper overlay screen | The new screen slides in from the end edge about 32 px while fading in; the old one shifts toward the start and fades out |
| `pop` | Back to a lower index, or an overlay screen closing | The reverse of push, with the leaving screen above |
| `select` | One context or tab root to another, or `navigate` with `mode: "root"` | Fade through: the old screen fades out quickly, the new one fades in from 98% scale |
| `replace` | The same position with another screen | Fade through |
| `reveal`, `cover` | The website shown over the applet, or the applet back over it | None: the shell shows the change |
| `none` | The first screen, or the same screen with new params | None |

How the screen is presented changes the motion further:

| Presentation | Motion |
| --- | --- |
| A drawer or navigation page | Slides in from the start edge over the dimmed screen, and slides back out |
| A sheet-like screen (compose, a form, a picker) | Rises from the bottom edge over a fading backdrop. The screen under it stays mounted and in view. Closing sinks it, and one sheet replacing another swaps the panel while the backdrop stays |
| A modal | Scales in from 94% at the center over a fading backdrop |
| A viewer (a photo, a video) | Grows from the tapped thumbnail and shrinks back into it on close |
| The same screen with new content (a filter, a sort) | Crossfade the content only, keyed by the filter |

Under right-to-left layouts, mirror the horizontal directions.

An applet with a `ScreenStack` leaves the router's `viewTransitions` option off, because the stack already runs these motions. A small applet without React can pass `viewTransitions: true` to get a short cross-fade on every screen change; the router skips it under reduced motion.

### The screen stack

`ScreenStack` from `@nirvanacp/sdk/react` renders the router's screens, each in its own element, and animates the real elements with the Web Animations API. Use the stack. A hand-written transition that copies the outgoing screen costs the tap its first frames. Give it a component per screen id, and a presentation for the screens that are not plain pages:

```tsx
import { ScreenStack } from "@nirvanacp/sdk/react";

const SCREENS = { feed: Feed, item: Item, compose: Compose, menu: Menu, photo: Photo };
const PRESENTATIONS = { compose: "sheet", menu: "drawer", photo: "viewer" } as const;

<ScreenStack screens={SCREENS} presentations={PRESENTATIONS} />
```

`presentations` may also be a function of the screen, for a screen whose presentation depends on its params or route; it is read once, when the screen first shows. The `motion` prop picks the motion of a change between two pages from a `StackChange` (`{ kind, from, to }`), returning a `StackMotion` (`push`, `pop`, `fade` or `none`) or undefined for the router's default. Use it for tabs that are pages of one context, where the router reports a push or a pop but the change is a tab switch and fades through:

```tsx
import { ScreenStack, type CurrentScreen, type StackChange, type StackMotion } from "@nirvanacp/sdk/react";

const TAB_ROOTS = new Set(["feed", "saved", "profile"]);
const presentationOf = (screen: CurrentScreen) => screen.id === "photo" ? "viewer" : screen.params.as === "sheet" ? "sheet" : "page";
const motionOf = ({ from, to }: StackChange): StackMotion | undefined =>
  from && TAB_ROOTS.has(from.id) && TAB_ROOTS.has(to.id) ? "fade" : undefined;

<ScreenStack screens={SCREENS} presentations={presentationOf} motion={motionOf} />
```

Sheets, drawers, modals and viewers keep their own motion whatever `motion` returns.

- **Screens under the front one stay mounted.** Back returns to a screen as it was, with its state and scroll position. The stack keeps up to 3 screens per context (the overlay screens count as one) and 6 in all; older ones unmount and render fresh when they return.
- **Covered screens are frozen.** The SDK's page and router hooks inside them (`useWatch`, `useRecord`, `useContextState` and the router hooks) hold their updates until the screen is in front again. `useStore` does not, so a covered screen that reads a feed store still re-renders when the store changes; keep its rows memoized so that costs little. The screen is hidden with `visibility: hidden` and `content-visibility: hidden`, so it costs no layout or paint. `useScreenActive()` tells a screen whether it is in front, for work of its own such as a timer or a video.
- **A screen under a sheet, drawer, modal or viewer stays in view and inert.**
- **A leaving screen keeps its own route.** A screen renders the router's state only while it is the router's front screen, so the screen that slides or fades out never draws the route it is leaving for.
- **Motion never holds a screen back.** The new screen is live from its first frame. Changes within 90 ms of each other play as one, so a key change followed by a page change does not animate twice. While the website is revealed, or the document is hidden, the stack finishes its motion at once.
- **The stack fills its nearest positioned ancestor.** Give `#root` (or the shell element around the stack) `position: relative` and a height. Each screen is a flex column with the theme's `--canvas` background, so a screen's own scroller takes `flex: 1; min-height: 0`.

The stack's layout rules are added once as the first style of the document, wrapped in `:where()`, so any rule of the applet overrides them. Style the stack and screens through the `nv-stack` and `nv-screen` classes, or `className` and `screenClassName`, and the sheet through `nv-sheet`, `nv-sheet-backdrop` and `nv-sheet-grip`; the backdrop reads `--scrim` and the sheet `--surface` when the theme sets them.

Read the router in a screen through the narrow hooks: `useScreen()` is the screen the component belongs to, also while it is covered or leaving; `useRouterActions()` gives `navigate`, `back` and the other actions without subscribing to anything; `useTransition()` and `useRevealed()` subscribe to one value each. `useRouter()` still works and re-renders on every router change.

### Sheets, drawers and modals

A screen presented as `sheet`, `drawer` or `modal` renders inside a `SheetHost`: a panel over a backdrop, labelled as a modal dialog. The screen component renders only the panel's content.

- A tap on the backdrop, Escape and Android Back close it through `router.back()`.
- A sheet follows a drag on its grip, and a drawer a horizontal drag across it: the panel moves with the finger, closes past about a quarter of its size or on a fast flick, and springs back otherwise. The closing motion starts from wherever the drag left it. While dragged the panel carries the class `nv-dragging`, and past the closing quarter the attribute `data-armed`, so a style can mark the moment a release would close it, such as `.nv-sheet[data-armed] { opacity: .9 }`.
- Focus moves into the panel when it opens and returns to the element that had it when it closes.

A sheet that is not a routed screen, such as a confirmation inside one screen, can render `<SheetHost onClose={…}>` itself; it rises when it mounts, and its owner unmounts it to close it.

### Viewers grow from their source

Mark the element a viewer opens from with `data-viewer-source`, and the element the viewer shows it in with `data-viewer-target`. With matching names (`data-viewer-source="photo-42"` and `data-viewer-target="photo-42"`) the viewer grows from that element; with an empty `data-viewer-source`, it grows from the marked element the person tapped last. Closing shrinks it back into the source while the source is still in the screen under it, and fades otherwise.

## Controls

- **Pressed state.** Rows and list buttons get a state layer on `:active`: a pseudo-element filled with `var(--press)` whose opacity goes to 1. Press feedback animates only `transform` and `opacity`, never `background`, `box-shadow` or size, so the compositor runs it without a repaint. Buttons, chips and pills scale to about 0.97, icon buttons to about 0.92, floating buttons to about 0.94, with `--dur-short` and `--ease-out`.
- **Popovers and menus** grow from the corner nearest their trigger (`transform-origin`), from 90% scale and transparent, in about 180 ms. They close at once on choice, outside tap or Back.
- **Tabs.** The selected tab's indicator pill grows behind its icon. The tab bar slides up when it appears with a section root and is absent on pushed screens. Reselecting the current tab scrolls to the top smoothly.
- **Badges and counts** pop with `--ease-spring` when their value changes: key the badge element by its count so the animation replays.
- **Segmented controls** slide a thumb under the selected segment instead of jumping.
- **Toggles** (like, vote, follow, save) switch at once from the data layer's optimistic overlay and play one small pop when they turn on. Do not animate them turning off.

## Feedback after an action

Every action ends in a visible outcome. Use the [input outcomes](interactions.md) to choose it:

| Situation | Feedback |
| --- | --- |
| A toggle (like, vote, save) | The requested state at once from the optimistic overlay; the site's response settles it, and a failure rolls it back with a toast ([interactions](interactions.md#writes)) |
| A command on the open screen (archive, delete, move) | Disable that toolbar while it runs, show the progress bar, then a toast with the result. Close the screen when the page goes away on its own |
| A row removed by swipe or command | The row follows the finger, its action icon grows once releasing will fire, then the row slides out and its height collapses. On `failed`, the row slides back and a toast says why |
| Completing an item | The checkmark pops and the title dims or strikes through, a short pause (about 380 ms), then the item leaves and a toast offers Undo |
| A dismissal, a delete in the applet's own data, a bulk change | A toast with Undo that restores exactly what was removed |
| `unknown` | A toast that says the result is uncertain, with a way to check the website. Never a success |

**Toasts** slide up above the tab bar, stay about 4 seconds (longer when they hold Undo), and slide down when they leave: keep them mounted for their exit. One toast at a time; a new one replaces the old. A floating action button moves up while a toast shows, so the toast never covers it. Undo and View are real buttons with 48 dp targets, and the toast region is `role="status"`.

Reverse an Undo through the same path as the original change, so the store and the page agree.

**Minimum busy time.** Work that fails fast, such as a Retry with no network or a service call that is refused at once, can end before a frame shows the busy state, so the tap looks ignored. Keep a control in its ongoing state for at least 800 ms from the tap, and disabled meanwhile, then show the outcome. When no answer comes, give up the busy state after about 4 seconds and let the screen's own state (stale, error) speak. `useBusy` in the [UI kit](ui-kit.md#feedback) does both.

## Loaders

Choose the loader from what the screen already shows:

| The screen shows | Loader |
| --- | --- |
| Nothing for this page yet | A destination-shaped skeleton that fades in after about 120 ms and shimmers (see [design](design.md#skeletons)) |
| Content, while it reloads or goes stale | The content, with a thin indeterminate progress bar under the header that appears only after about 250 ms. Keep `aria-busy` on the scroll container |
| Content, while a command on it runs | The same progress bar, and that command's controls disabled |
| A list loading more at its end | A small spinner inside the Load more control, which stays disabled |
| A control's own work (Save, Send, Retry) | The control's label changes to the ongoing form ("Saving…") and it is disabled |

When content replaces a skeleton, fade it in once (about 240 ms). Do not fade in content that was already cached: a stale copy shows at once.

The delays matter: a fast load shows no loader at all, and a slow one shows it before the user wonders. Never show two loaders for the same work, and never put a spinner in the middle of a screen that has a skeleton.

A spinner turns around the centre of its ring: centre the glyph in its view box and give the turning element a square box. Skeletons animate only `transform` or `opacity`, never a `background` on each bar ([design](design.md#skeletons)).

### Pull to refresh

On a scrolling list whose product has pull to refresh:

1. Only when the scroller is at the top, follow a downward touch with half the finger's distance, up to a maximum (about 112 px). Show a round indicator that follows, turning with the pull.
2. Past a trigger distance (about 72 px), mark it armed (accent color). Releasing before then springs it back.
3. On release when armed, call `reload()` (or `reload(contextId)`) and keep the indicator spinning at a rest position until the page has started loading and finished again, with a time limit of about 10 seconds. The spin continues from the angle the pull reached. Show the progress bar while it runs.
4. Keep a labeled Refresh control too (at the end of the list, or in the empty state) for people who do not pull.

Do not handle the pull on inputs, horizontal scrollers or nested scrollers, and never let it fire during a swipe on a row.

## Gestures

- Follow the finger exactly while dragging: turn off transitions with a `dragging` class, set the transform from the touch, and turn them back on for the settle.
- Decide the direction after a few pixels. A mostly vertical move scrolls and cancels the gesture.
- Show the threshold: the action icon under a row grows, a sheet handle darkens, a pull indicator changes color.
- Release past the threshold animates the rest of the way with `--ease-out`; release before it springs back.
- Every gesture has a visible control that does the same thing, for screen readers and switch access.

## Reduced motion

With reduced motion, `ScreenStack` replaces every screen, sheet and viewer motion with a 120 ms opacity change, shimmer and spinners stop (the skeleton and a full, half-opaque progress bar stay), and the completion pause is zero. Pressed states may keep their color change. Read the setting per change, so changing it applies without a restart.

Set durations to zero rather than removing animations, so an animation that sets the final state still lands on it, and cover `::before` and `::after` as the kit's theme does. Check on the device with Settings > Accessibility > Remove animations: nothing turns, slides or shimmers, and every state change still shows.

## Checking motion

On the device, in light and dark:

- Open a detail and go Back with the system Back gesture: push, then pop, with the list's scroll position kept. Tap Back quickly several times: no leaving screen stays on screen and nothing waits.
- Switch tabs: fade through, with no slide. Open and close the drawer and each sheet; drag a sheet closed.
- Load a screen on a slow page: the skeleton fades in and shimmers, then the content fades in once. Reload a loaded screen: content stays and the progress bar appears.
- Pull to refresh: the indicator follows, arms, spins, and clears when the page is ready.
- Toggle a star or vote: it changes at once and settles on the page's state. Complete an item and use Undo. Dismiss something and use Undo.
- Turn on Remove animations in Android's accessibility settings, reopen the applet, and repeat the screen changes: everything swaps at once and stays usable.
- Use the WebView inspector's Performance panel or a screen recording if motion stutters. Animate only `transform` and `opacity` on screens, and never animate `height` on long lists except the one row that is leaving.
