# Performance

This guide is the authority on speed. An applet replaces the official app, so it must open, answer taps and scroll as fast as that app on the same phone, and cost nothing while the person is not touching it. Build for the budgets below from the first screen, measure them with the debug log, and fix a regression before adding features.

## Budgets

Every row is checkable on a device. "Must" fails the change; "Goal" is the target to report against.

| Measure | Must | Goal | How to read it |
| --- | --- | --- | --- |
| Tap to its pressed state | within one frame | | Screen recording, frame by frame |
| Tap, Back or tab to the destination's first frame | `screen.shown` `ms` at most 100 | at most 50 | [Debug log](#the-debug-log) |
| Longest frame during a tap or Back | `screen.shown` `longMs` at most 100 | at most 50 | Debug log |
| A response's records painted, from the end of the response | median at most 0.3 s | at most 0.2 s | 60 fps recording plus the log |
| Cached rows visible on a cold open | no later than the official app | earlier | 60 fps recording of both apps |
| Frames while scrolling | no `scroll.frames` with `over50` > 0 on a fling | `over33` = 0 | Debug log, `dumpsys gfxinfo framestats` |
| Long frames within 500 ms after a route change or Back | none | none | `frame.long` in the debug log |
| The website visible where a screen exists, in 20 cold opens | never | never | Recording |
| Idle cost: CPU with the applet open and untouched for 30 s | no more than the official app | close to zero | `bench.mjs --scenario idle` |
| UI JavaScript / page script, gzip | under 350 KiB / 100 KiB (`check` warns above) | | `npm run check` |

## Architecture for speed

Speed comes from the shape of the applet, not from tuning at the end. Each rule below names what it prevents.

### Start from kept data

- Open the first screen's feeds, and the feeds of screens the person opens often, with `persist: true` in both the module's `feed()` and the data layer's `feedStore`, so a cold start draws the last copy before the website loads ([services and data](services-and-data.md#website-state-is-kept-by-hacklet)).
- Report the first frame with `cachedOrAfter(store)` from the scaffold's `src/data/index.ts`: the renderer calls `hacklet.ready()` once the persisted copy is drawn or 150 ms have passed. Calling `ready()` earlier flashes a skeleton before the cached rows; waiting longer delays the first frame.
- Show kept data at once as `stale` on Back and on return to the applet; never put a skeleton over content the person has seen ([native feel](native-feel.md#stale-data-and-errors)).
- Open a detail with what the list already knows, so its first frame is drawn content, not a skeleton ([navigation](navigation.md#opening-a-screen)).

### Read the site's own data

- Tap the site's own responses with `page.net.tap`, then embedded JSON, then the DOM, in that order ([page modules](page-modules.md#choosing-a-source)). A response is parsed once; a DOM read runs again on every mutation.
- Normalizers keep only the fields the screens draw. Every feed has a `max` that fits its screen, and no record carries more than its row shows.
- Publish only when the records changed. Do not republish an unchanged list from an observer or a timer.
- Observe the list's container, never `document.body` with `subtree`, and read at most once per 100 ms ([page modules](page-modules.md#documents-as-a-source)).
- Share one scheduler between all stores, so a burst of publishes renders once per frame ([services and data](services-and-data.md#the-data-layer)).

### Keep the hidden page cheap

The hidden page renders and runs scripts on the same phone. Every image it decodes and every timer it runs slows the applet's own frames.

- Block images, fonts and media the screens do not need with `page.net.block` ([page modules](page-modules.md#blocking-resources)). Do not block media the site fetches again after a failure: the retries cost more than the download. Pause hidden autoplay instead.
- Use one context. Declare every other context `"start": "lazy"`, so it starts only when first used ([navigation](navigation.md#lazy-contexts)).
- Never keep a page busy to keep it warm: no polling with `read`, no timers that call the page, no watches that nothing on screen reads. Records arrive through feeds.
- Hold a page (`useHold`) only while it does work alone, such as playing media, and release the hold the moment that work ends ([page modules](page-modules.md#how-a-covered-page-runs)).
- Keep open watches at or below `hacklet.limits.watchesMax − 5`; the router and the shell open their own.

### Render narrowly

- Read stores through the data layer and subscribe each component to the smallest value it draws: `useRouterActions()` for a component that only navigates, `useEntity` or a per-record selector for a row, never the whole router state or the whole list in a row.
- Key rows by the feed's keys and wrap them in `memo`. A record keeps its identity while unchanged, so one changed record renders one row.
- Split React contexts by how often they change; a context value that changes on every publish re-renders every consumer.
- Create formatters (`Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.RelativeTimeFormat`) once per module, never inside a row.
- Never await a page command before `navigate`, and never compute a heavy derived list in a tap handler. Work over about 50 ms, such as sorting hundreds of records, runs in slices with `await scheduler.yield()` (or `setTimeout(0)` where it is missing) between them.
- Use `ScreenStack`: it keeps recent screens mounted and frozen, so Back returns without a render ([native feel](native-feel.md#the-screen-stack)).
- Ship one bundle. The UI builds as a single IIFE, so `React.lazy` and dynamic `import()` give no code splitting; keep dependencies small instead ([rules](rules.md#requirements)).

### Lists and images

- Render a list over 50 rows with `VirtualList` from `hacklet/sdk/react`: `keys` from the feed, an `estimateHeight` close to the real row height, a stable `renderItem` (`useCallback`), and an `id` so Back restores the measured heights and scroll position. Use `recycle` only for rows without state of their own.
- Give rows of a short list `content-visibility: auto` with `contain-intrinsic-size` set to the row height.
- Every `<img>` has `width` and `height` (or an `aspect-ratio`), `loading="lazy"` below the first screen, `decoding="async"`, and a source no larger than twice its displayed size. Pick the smallest size the site's image URLs offer.
- Reserve space for everything that loads, so nothing below moves when rows or images arrive.

### Loading more

Load more is one bounded step per call ([interactions](interactions.md#loading-more)). The trigger is applet code over `useLoadMore`:

- Observe a sentinel near the list's end with an `IntersectionObserver` whose `root` is the screen's scroll container, not the viewport.
- Use a `rootMargin` of about one screen height, and about 4000 px for a site whose next page is slow, so the next page arrives before the person reaches the end.
- Start loading only after the person has scrolled, not when a short first page already shows the sentinel.
- Pass `after` (the last row's key) so a call that ended `retry` at the end of the list is not repeated until the list changes; after two loads that add nothing, stop until the person scrolls again.

## Measuring

- Measure on a device only your task drives, under the device rules of the instructions you follow. An emulator's absolute times differ from a phone's: use it for before-and-after comparisons, and report absolute budgets only from a phone the user offered.
- Measure the build the person runs: `npm run build` without `--debug`, installed with `dev install`.
- Take at least 10 runs per measure, report the median and the worst, and use the same method before and after a change.
- A cold open is: swipe the app from Recents, wait 30 s, tap its icon. Compare with the official app on the same phone, never clearing its data and never tapping a control that acts on the account. Scroll with `adb shell input swipe`.
- Record the screen at 60 fps and step through the frames for pressed states, flashes and first rows (`ffmpeg -i run.mp4 -vf fps=60 frames/%04d.png`).
- Memory comes from `adb shell dumpsys meminfo` (summed PSS of the app's processes), scrolling from `adb shell dumpsys gfxinfo <package> framestats` over scripted flings.
- In a Hacklet runtime checkout, `node android/tools/bench.mjs --device <serial> --applet <id> --scenario idle|cold|journey --seconds <n>` measures CPU, memory and the time to first data. Run it before and after any change that could affect speed.

## The debug log

Turn the applet's debug log on in Hacklet's Applet info (Troubleshooting, Debug log), walk the journeys, then read it from the developer build:

```sh
adb -s <serial> exec-out run-as hacklet.nirvana.computer.dev cat files/logs/<applet-id>/log-0.jsonl
```

Use `run-as hacklet.nirvana.computer` on a debug build of Hacklet. Each line is one event. With the log off, nothing is recorded and nothing costs time.

| Event | Fields | Read it for |
| --- | --- | --- |
| `screen.shown` | `screen`, `context`, `route`, `from`, `ms`, `longMs`, `phase` | Time from a visit's start (a tap, Back or the website) to its screen's second frame, and the longest frame in between. A slow `ms` with a small `longMs` waited on something, such as an awaited command; a large `longMs` is rendering the applet blocked. |
| `screen.fresh` | the same, and `shownAs` | Time to the first `fresh` or `empty` phase read from the page itself |
| `frame.long` | `ms`, `blockingMs`, `renderMs`, `layoutMs`, `forcedLayoutMs`, `scripts`, `invoker`, `fn` | Frames over 50 ms that blocked input; not logged while the website is shown |
| `scroll.frames` | `frames`, `over16`, `over33`, `over50`, `maxMs` | One line per scroll gesture |
| `watch.first` | `context`, `watch`, `ms` | Time from opening a watch to its first value |
| `input` | `context`, `op`, `ms`, `outcome`, `code`, `tries` | Each input's duration and outcome |
| `service.result` | `ms` and the outcome (status or error code) | Each service request |
| `page.timing` | `responseEnd`, `domContentLoaded`, `load`, `resources`, `longTaskMs` | The website page's own load, 20 s after its agent starts |
| `feed.publish` | `emits`, `ms` | Time the page module spent publishing |
| `feed.trim`, `feed.parts` | record counts | A feed passed its `max` or size limit, or was sent in parts |
| `net.drop` | `bytes`, `max` | A tapped body over 4 MiB was refused; one the engine refused leaves no line |
| `error`, `rejection` | message and source | Uncaught errors in the UI or a page |
| `app.*` | the applet's own fields | Events the applet writes with `hacklet.debug(event, data)` |

## Common regressions

| Symptom | Cause | Fix |
| --- | --- | --- |
| A skeleton flashes before cached rows on a cold start | `hacklet.ready()` ran before the persisted copy was drawn, or the feed is not persisted | `persist` on both sides and `cachedOrAfter` |
| `screen.shown` over 100 ms with a small `longMs` | The tap handler awaited a command or a read before `navigate` | `navigate` first; run the command after |
| `screen.shown` with a large `longMs` | The destination renders a long list or computes in render | `VirtualList`, memo rows, move the computation into a `derived` store |
| A detail opens as a skeleton although the list showed it | The destination reads only its own feed | Seed it from the list's record ([navigation](navigation.md#opening-a-screen)) |
| Every row re-renders on each publish | Rows read the whole list, keys are indexes, or a context value changes every publish | Per-row subscriptions, feed keys, split contexts |
| `scroll.frames` with `over50` on long lists | No virtualization, unsized images or a formatter created per row | `VirtualList`, sized images, module-level formatters |
| Load more fires in a loop or never | The sentinel's `root` is the viewport, or it fires before any scroll | Root on the scroll container; wait for a scroll; pass `after` |
| The phone warms up while idle | A page polled by a timer, an unreleased `useHold`, a `subtree` observer on `body`, or hidden autoplay | Feeds instead of polling; release holds; narrow observers; pause autoplay |
| `frame.long` right after a route change | Covered screens re-render, or the new screen mounts all its rows | `ScreenStack` (covered screens are frozen), `VirtualList` |
| High `feed.publish` `ms` or repeated `feed.trim` | Whole-document reads on every mutation, records with unused fields, `max` too small for paging | Tap responses, trim fields, raise `max` |
| A tapped feed stays `loading` | The pattern misses the request, the engine sent it from a worker, or the body is over 4 MiB | Check the census; see [page modules](page-modules.md#responses-as-a-source) |
| Memory grows as the person browses | Too many eager contexts, unbounded `max`, or keyed feeds per item kept open | Lazy contexts, bounded feeds, close watches the screen no longer shows |
| `check` warns about bundle size | A large dependency | Replace it, or drop the feature's dependency only with the user's consent ([rules](rules.md#requirements)) |
