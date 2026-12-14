# Verification

Check the change you made, on the journeys it affects, and report exactly what the evidence shows. Do not create or modify test files unless the user asks for test coverage.

## Kinds of evidence

| Evidence | Proves | Does not prove |
| --- | --- | --- |
| `npm run check` | The applet matches the installed SDK and tools, the manifest is valid, the code type-checks, the data layer imports no UI framework, and the page module loads | That any feed publishes, any watch reads correctly or any screen renders |
| `npm run build` | The bundle builds | That the device accepts or runs it |
| `hacklet applet publish --verify` | The committed `published/` build equals a rebuild with the installed tools and SDK | That the build works on a device |
| `dev install` receipt | The device accepted this revision as current | That screens work |
| Device walkthrough with the real website | The journeys you walked, with the account you used | Journeys you did not walk, other accounts |
| Screenshot | What one frame looked like | Interactions, other states, accessibility |
| Synthetic data or component preview | The component's rendering of that data | Reads, accounts, services, navigation |

Label each piece of evidence by its kind. Never present a synthetic or partial check as acceptance.

There is no fixture runner for page modules: the live website on a device is the only evidence that tap patterns, normalizers, readers and commands work. The normalizers in `src/page` are plain functions, so a unit test can feed them a saved response when the user asks for test coverage. The data layer runs in Node too: `hacklet/sdk/data` imports no DOM or UI framework. A document normalizer needs a DOM library such as `linkedom` in the test.

## Static checks

Run after every change:

```sh
npm run check
npm run build
```

`check` first compares `applet.json`'s schema version with the one the installed `hacklet` reads. A difference fails with `APPLET_INCOMPATIBLE`, names both numbers and says which side to update: `applet.json` when the applet is older, `hacklet` when it is newer. Update that side and run `check` again. It then validates the manifest and `build`, type-checks the code (the `build.check` command, or `tsc --noEmit`), imports the page module in Node and bundles it. Importing runs your code, so check only applets you trust. Read its warnings: an async reader fails on the device. `check` and `build` also warn when the page script is over 100 KiB gzip, the UI's JavaScript is over 350 KiB gzip or `applet.json` declares more than 3 contexts; a warning does not fail, but fix it before a release.

For the backend, run its own syntax or type check. Review the diff for requests the applet issues to the site itself (it must issue none), tap patterns broader than the site's own data endpoints, feeds without a `max`, records that carry more than the screen shows, selectors that depend on visual class names, missing states and secrets.

Before merging a release to `main`, run `npx hacklet applet publish . --verify` and `npx hacklet applet release . --dry-run` ([publishing](publishing.md)). A mismatch lists the differing fields; run `publish` again and commit.

## Device walkthrough

Use a device that only your task drives. When several agents work at the same time, each one uses its own emulator, and every device command names that device's serial. Never use a physical phone unless the user asked for it in the current task: when a check seems to need one, ask first, and until the user agrees, use an emulator or report the check as blocked. The Hacklet runtime's `AGENTS.md` gives the full device rules.

Install on the Hacklet developer build ([getting started](getting-started.md#install-the-hacklet-developer-build)). Device commands then take `--application hacklet.nirvana.computer.dev`, or read it from `HACKLET_APPLICATION_ID`; a debug build made from Hacklet source is `hacklet.nirvana.computer`, the default.

1. Install with `dev install . --device <serial> --application hacklet.nirvana.computer.dev` and confirm the receipt names the new revision with status `current`. `dev status <applet-id> --device <serial>` shows the installed revision, its status and, for an incompatible applet, the direction and mismatches.
2. Open the applet from the Hacklet launcher.
3. For each affected journey: open the screen, watch its loading state, wait for content, perform the action, see the outcome, press Back, and confirm the previous entry returns at once with its scroll position.
4. Check loading, empty, sign-in and failure where safe. If signed out, the user controls sign-in. Verify Done and Back. Use isolated sample rows for additional rendering checks, restore the normal bundle and record its revision. Keep authenticated coverage marked blocked.
   The developer build can also take a laptop browser's sign-in with `dev cookies` (see [getting started](getting-started.md)); it carries the warnings listed there.
5. Walk the presentation scenarios below on the changed routes.
6. For links: share a link from another app and confirm the chooser, the screen it opens and that Back returns to that app. Tap a `target="_blank"` link on the revealed website for each case of links that open a new window in [navigation](navigation.md) the applet can reach.
7. For each website feature in the current spec's Website features table, from the applet with the website hidden: pick photos and attach them in the composer, a `confirm` dialog (Hacklet's own dialog over the applet, titled with the site's origin), fullscreen video, saving a file, sharing, opening another app, a sign-in window and location, as the applet offers them. Tap once and see the picker, sheet or prompt; cancel it and see the applet unchanged. Confirm the website never shows for these.
8. Leave the app and return; reload it from the Hacklet menu.
9. Check light and dark, large text and a narrow width on the changed screens.
10. For stored data: write it, leave, reopen, and confirm it reads back. For services: confirm the record on the server through the app, not by editing the database.

Do not post, comment, message, follow, vote, purchase or change account settings during checks unless the user asked for that action; writes are verified as [Writes](#writes) describes. Opening a form proves the form opens. To check attachments without posting, attach a file, confirm the site's own thumbnail appears on the hidden page (a read, or Chrome's remote inspector), then discard the draft on the site. Use disposable records only where the user allows, and remove only those.

## Presentation scenarios

| Scenario | Expected |
| --- | --- |
| Open a routed page | The skeleton, then the screen; no website flash |
| Back to a previous entry | The last copy at once, marked stale, then the fresh page |
| A page that needs an account, signed out | The site's sign-in under the website bar; after signing in, the applet screen |
| Done or Back from that sign-in | The page before the one that needed the account, or the primary tab; Done leaves the applet when the start page itself needs the account |
| Switch to a second signed-in account, and back | Each account's own pages and data; nothing carries over from the other account |
| A link to a page without a route, then Done | The website, then the previous entry |
| A link to another origin | The website in the same context; Back returns |
| View website from the menu, then Done | The same page as the website, then the screen again |
| A page whose feed never publishes | The skeleton, then the screen's error state; never the website |
| Reload fails over a stale copy | The copy with an inline error, kept after the deadline |
| Reselect the current tab, off and on its start page | The start page; then scroll to top |
| An action whose evidence does not appear | The `unknown` message, not a success |
| Forward, then Back with the system gesture | A push, then a pop over the stale copy; no copy stays on screen and Back answers at once |
| Switch tabs; open and close a sheet or the drawer | Fade through; the sheet rises and sinks over the kept screen; the drawer slides from the start edge |
| A slow load, then a reload of the loaded screen | The skeleton fades in and shimmers, the content fades in once; on reload the content stays with a progress bar |
| Pull to refresh, a toggle, completing or removing an item | The indicator follows and spins until ready; the toggle changes at once; a toast offers Undo |
| Reduced motion on (Remove animations) | Screens swap at once, loaders stay still, every state change still shows |

## Native feel scenarios

These check the [native feel](native-feel.md) bar. Fast flashes last one or two frames and are missed by eye and by screenshots: record the screen during each scenario and step through the recording frame by frame (for example, extract frames with `ffmpeg -i run.mp4 -vf fps=30 frames/%04d.png`). Use only the device this task drives, under the device rules of the instructions you follow.

| Scenario | Expected |
| --- | --- |
| Cold start, signed in | The start screen's kept data (with `persist`) or its skeleton from the first frame, then the content; no website frame |
| Cold start, signed out | The site's sign-in at once, not a skeleton that waits out the deadline; Done leaves or returns as [navigation](navigation.md#the-switch-to-the-website) says |
| Follow each core journey's links and redirects | Every page shows an applet screen, or is listed in the current spec as a website page on purpose |
| Open a detail, profile or result | The destination's own screen and skeleton in the next frame; not the previous screen, and not the website |
| Retry or a command with the network off | The control shows its ongoing state for at least 800 ms, then an error or toast |
| Back five times quickly from a deep screen | Each Back answers; no copy stays on screen and the final screen is live |
| A slow network (throttled or a weak signal) | Skeletons shimmer, progress bars appear after 250 ms, nothing reads as empty while loading |
| Reduced motion on | No spinner, shimmer or progress animation runs, including pseudo-element ones |
| Dark theme, 200% text, the narrowest width | Every changed screen and its skeleton stay readable, with nothing clipped or overlapping |
| Idle for 30 s on the main screen | Idle cost within the [budget](performance.md#budgets); scrolling stays smooth afterwards |
| A change the website makes on its own, such as a new message or a count | It appears on the applet screen within 2 s |
| Play media, then browse the applet for a minute | It keeps playing, and the applet's player state follows each track |
| Leave the applet for a minute, then return; and go Back to a screen seen before | The last data shows at once as stale, with no skeleton, then updates in place |

## Writes

A write acts on the person's account, so it is verified at three levels, each with its own device and account. Never tap a like, follow, post or any other action control to check a write, except at the level that allows it.

| Level | What it proves | Device and account |
| --- | --- | --- |
| V-locate | A dry run identifies one actionable target and its state without acting | Authorized device and account |
| V-live | A specifically authorized write and its authorized undo each have matched evidence | Dedicated test account under explicit user authorization |
| V-user | The person taps the action once and its undo once on their own device while you only read the debug log | The person's own device and account, only when they offer it; use it when V-live is blocked |

Run V-locate for several targets per action, from a debug control in the applet or the inspector, never by tapping the action. Then check, at V-live or V-user:

- The new state shows within a frame, everywhere the target shows.
- The state settles by the site's own response; with the network off it rolls back with a message, and an outcome the site did not confirm shows as unknown, not as success.
- A second tap before the first write starts replaces it; a write never runs twice.
- A target the page cannot prove, such as a control that is missing or another account's, makes the command fail closed, with nothing clicked.

When neither V-live nor V-user is possible, report the writes as "not exercised on a live account" with the V-locate evidence.

## Performance

Measure the [budgets](performance.md#budgets) as [performance](performance.md#measuring) describes, before and after any change that could affect speed, and report the median and the worst run.

Then inspect every changed screen in light and dark, read-only. A screen is broken when any of these shows:

- clipped or overlapping text;
- an image or avatar missing where the official app shows one;
- a control under the Hacklet menu corner, or a tap target under 48 dp;
- a skeleton that stays over 5 s with data present;
- a count or time that differs from the official app;
- a theme color not applied;
- a control that does nothing;
- a layout jump when rows arrive;
- the website visible where a screen exists.

## Diagnosing

Start from the evidence: what the screen shows, the route's status and error code from the router, the watch's status and error, the input or command result, the install receipt, the service response. Find the component that owns the failure (page module, route table, screen, store, service, website or platform) before changing code.

| Symptom | Usually |
| --- | --- |
| The screen shows its error state with `NOT_READY` after 15 seconds | The page never bound, or the route's `ready` reader never returned a truthy value for this page |
| The website appears at once on a routed URL | The page is `auth`, or the route is marked `website: true` |
| `NOT_FOUND` from a watch, read or command | The reader or command name is missing from the page module |
| A feed stays `loading` | The tap pattern does not match the site's request, the engine sent it from a service worker or worker, or the body is over 4 MiB, which may leave no line in the debug log; see [page modules](page-modules.md#website-engines) |
| `feed.trim` or `feed.parts` in the debug log | The feed passed its record cap or the publish size; lower `max`, or carry fewer fields per record |
| `INVALID_ARGUMENT` from a feed watch | A keyed feed read without a key, or a key passed to a feed that is not keyed |
| `PAGE_TOO_LARGE` | A value read's snapshot passed the size limit; read fewer fields |
| A typed value is not read | The reader needs `fields: true`, the field is protected, or the site sets the value from script |
| `TARGET_NOT_FOUND` | The target left the page before the command ran |
| `unknown` with `DEADLINE` | `until` never held; check the evidence against the page |
| `PROTECTED_FIELD` | The input targets a password, one-time code or card field; show the website so the user types it |
| `USER_ACTION_REQUIRED` | A user action or `allow` ran more than 3 seconds after the tap, after another user action, or outside a tap handler; call it first in the handler |
| `FILE_UNAVAILABLE` | The picked file was released, expired after 30 minutes or the applet closed; pick it again, and never store file ids |
| `RATE_LIMITED` | The applet sent more than `limits.inputBurst` inputs at once to one context; find the loop or automatic writes |
| A tapped download, window, fullscreen or location request does nothing | The hidden page had no grant: call `allow` first in the tap handler, then a trusted click, as [interactions](interactions.md#user-actions-and-grants) shows; the grant ends after 5 seconds or a navigation |
| The landing page shows as the website | The site redirected to a URL with no route; route every landing URL ([navigation](navigation.md#route-every-landing-url)) |
| A signed-out start shows a skeleton for 15 seconds | The account reader returns `null` on that signed-out page; return `false` from it ([page modules](page-modules.md#when-a-value-reader-is-still-right)) |
| Opening a detail shows the previous screen or the website first | The screen clicked the site's link instead of `navigate({ url })` ([navigation](navigation.md#opening-a-screen)) |
| A skeleton does not shimmer | Another rule overrides the shimmer's `background` or `animation`; paint and animate from one class ([native feel](native-feel.md#loaders-and-skeletons)) |
| "(no subject)", "0" or "No results" flashes before content | A fallback rendered from an incomplete record; keep the skeleton until the feed is `ready` |
| A skeleton flashes before cached rows on a cold start | The UI reported its first frame before the persisted copy arrived; wait up to 150 ms for it ([performance](performance.md#start-from-kept-data)) |
| The website shows on a slow page | The router used its default rule; pass the applet's `decide` ([navigation](navigation.md#when-the-website-shows)) |
| A tap shows nothing | No pressed state, or the work failed faster than a frame; add a pressed state and a minimum busy time ([native feel](native-feel.md#controls-and-feedback)) |
| A tap shows its screen late | The screen swap costs long frames, or the handler awaits a command; `ScreenStack`, and nothing awaited before `navigate` ([performance](performance.md#common-regressions)) |
| A detail opens as a skeleton although the list showed it | The destination reads only its own feed; seed it from the list's record ([navigation](navigation.md#opening-a-screen)) |
| `PROTOCOL_MISMATCH`, `APPLET_INCOMPATIBLE`, "Needs update" | The applet was built for other contract numbers; rebuild with a current `hacklet` |

For timing and errors, turn on the applet's debug log and read it as [the debug log](performance.md#the-debug-log) describes. Look for `error` and `rejection` lines, `frame.long` during taps and slow `watch.first` values.

To look at the page itself, open the context's page on the developer build or a debug build of Hacklet in Chrome's remote inspector (`chrome://inspect`), or in desktop Firefox's `about:debugging` when the applet runs on GeckoView. Verify a journey on the engine the user chose; a page module change that reads differently on the other engine is a bug in the module (see [Website engines](page-modules.md#website-engines)). Fix the owner, then rerun the journey that failed and the journeys next to it.

When the platform is at fault, write down the capability or contract that is missing and a sanitized reproduction; do not work around host internals.

## Measuring a change

Separate cold launch, warm navigation, steady scrolling and idle. Use the same device, screen, content where possible, build mode, gesture direction and pace. Record applet revision, sampling window, sample size and data source. For cumulative counters subtract both starts from their respective ends, then divide janky frames by total frames. Discard counter resets. A short feed may not scroll enough to compare. Record repeated runs and variation before claiming an improvement.

A frame counter cannot prove tap latency, first paint or correct content. Report missing evidence explicitly. Compare the visible row before and after prepends, appends, account switches, rebinding and Back. Use a local sequence number or a synthetic row instead of recording private text.

## Reporting

For each requirement in the current spec, report one of: implemented, verified (with the evidence kind), failed, blocked (with the reason and what would unblock it) or deferred by the user. Record the result in the change record and the current spec. A missing account, device or service blocks the affected acceptance; it does not shrink the app. Do not call the app complete while a core journey is unmet.

## Recovery and gesture checks

Exercise a recycled row during contact, diagonal pull, second pointer, cancelled swipe, Back and a keyboard click. Simulate lost acknowledgements, a dropped final update, a switch away and back, a failed draft deletion and an ambiguous write. Verify zero repeated effects. Measure presented frames separately from app process counters.
