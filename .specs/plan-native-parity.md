# Plan: native parity for the Instagram applet

- **Problem ID:** `instagram-native-parity`
- **Problem:** Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
- **Spirit animal:** 🦚 Peacock

Status: plan only. No code has changed. Written 2026-12-18 against applet `0.4.0`, branch `feat/native-parity`, HEAD `620004bc5a59d52b85a63ad9afcf240614150e86`, `hacklet` dependency `0.0.3` (kit 0.0.3, protocol 3, manifest schema 6).

Where this file sits: `guides/applet-records.md` puts plans inside the current spec and names no separate plan file. This plan is too long for `current.md`, so it is its own file. Step 0 adds one line to `current.md` that points here. `current.md` still carries an older identity line; leave it.

Codes used below: `D1`–`D38`, `P1`–`P19`, `S1`–`S6` come from the code inventory, `N1`–`N37` from the phone audit. Both research documents and their screenshots are local only and must never be committed. Guide references are files under `hacklet/factory/applets/guides/` in this repository, written as `guide.md § Section`.

---

## 1. Goal, non-goals and constraints

**Goal.** A person who uses the official Instagram Android app should be able to use this applet without noticing a loss in the common journeys: open, read Home, watch stories and reels, like, comment, share, message, look at profiles, post a photo and change accounts. Every tap gets feedback in the next frame, Back closes one layer, tabs keep their place, lists do not end early, and no journey drops to the raw website without the person choosing it.

**Non-goals.**

- Camera, story and reel creation, video editing, live, calls and voice messages. They need the camera, the microphone or editors the website keeps (`interactions.md § What stays on the website`).
- Passwords, one-time codes, payment data, CAPTCHAs and security challenges. They always stay on the website.
- Privacy, security and account settings, deleting anything the account owns, and editing the profile natively.
- Push notifications while the applet is closed, and alerts for an account that is not the active one (section 8).
- Showing the last Home feed from disk on a cold start (section 3.2 explains why the rules forbid it).

**Constraints.**

1. Build on the existing applet. Keep every feature, including the Spotify and YouTube Music integration, and all stored documents.
2. Applet code only. Nothing in sections 2 to 7 needs a change in the Hacklet SDK, the Android shell or the Rust host. Every such idea is in section 8.
3. Do not change the `hacklet` dependency version (`0.0.3`) or the applet version (`0.4.0`). Do not edit `AGENTS.md` files, kit files under `hacklet/`, or shared skills.
4. Do not add or change test files. Existing tests must keep passing. Where a step could break a test it says so; if a test fails for that reason, stop and report to the developer.
5. Kit rules that shape the design: the applet never sends its own requests; a tap never waits on the hidden page; every write belongs to a user decision; page modules never read cookies or browser storage; website state is never copied into applet storage; personalised feeds stay in memory.
6. Device: the developer's physical phone, serial given in the task brief (written `$SERIAL` here; never write it into a record). App: **Moksha Dev**, `computer.nirvana.moksha.dev`. Never touch `computer.nirvana.moksha`. In-place applet updates are approved. Uninstalling, clearing data and signing out are not.
7. Real writes allowed for verification on the signed-in account: create a post, like, comment, share, chat. Not allowed: deleting the account, changing credentials, privacy or security settings. Follow and unfollow are not on the allowed list, so they are verified by dry run only.
8. Commits: `<type>/(<area>): short message`, one per step, author from the repository's Git config, with the co-author trailer of the harness that wrote the change. Keep commits local.

**Research findings this plan does not follow** (also reported to the coordinator):

- The inventory's fix for P1, "persist what the rules allow", cannot include Home, the story tray, the inbox or notifications. The kit rule and the applet's own decision of 2026-12-14 forbid it. `persisted()` in `src/data/index.ts` marks Home "For you" as eligible, which contradicts that decision, and no store passes `persist` today. A test pins `persisted()`, so this plan leaves it alone and never wires Home to it.
- D12, D18, D35 and D24 (at start) were not reproduced on the phone. They get no step. Step 4 covers D24's error path.
- D21 and P7 said a chat tap looks dead. The audit measured the chat screen at 28–45 ms. The remaining gap is the first data (2.1 s), which step 16 covers.
- D14 (English-only labels) is not fixed here. Checking it needs the account language changed, which is outside the allowed actions. It stays a known limit in `current.md`.
- Haptics: the SDK has no haptic or vibration call. It appears only in section 8.
- N1: the applet can detect a page that never answers and offer Retry. It cannot restart a hung renderer process. That part is in section 8.

---

## 2. Target experience

### 2.1 Screen map

Tab bar, in the official order: **Home | Reels | Messages | Search | Profile**. Pushed screens cover the tab bar except where noted.

| Official screen | Finished applet | Hidden page it needs | Notes |
| --- | --- | --- | --- |
| Home (For you, Following, Favorites) | Applet screen, tab root | `primary` at `/`, `/?variant=following`, `/?variant=favorites` | Variant change replaces the entry; Back from a variant returns to For you |
| Story tray and story viewer | Applet overlay `story`, grows from the avatar | `primary` | "Your story" ring opens the viewer when a story exists; adding a story opens the website with a cue |
| Reels tab | Applet overlay `reels` over route `/reels/` | `primary` at `/reels/` | Writes act on that page (step 2) |
| Reel from feed, grid or Explore | Same pager, route `/reel/<code>/` | context that opened it | |
| Messages inbox | Applet screen, tab root | `direct` | Title is the account name with a chevron (switcher) |
| Chat thread | Applet screen | `direct` | Text send native; media, voice and calls open the website with a cue |
| New message | Applet screen (step 16) | `direct`, the site's own new-message dialog | Falls back to the website with correct Back if the dialog cannot be driven |
| Message requests | Applet screen, list and open (step 16) | `direct` at `/direct/requests/` | Accept, delete and block open the website with a cue |
| Search and Explore | Applet screen, tab root | `explore` | Recent searches come from the website's own list when it shows one |
| Keyword, tag, audio pages | Applet screens | `explore` or `primary` | |
| Profile (own and others) | Applet screen; own profile is a tab root | `primary` | Username opens the account switcher on the own profile |
| Followers, following | Applet screens with full paging | `primary` | |
| Post, comments | Applet screen and sheet (67 % height) | context that opened it | |
| Notifications | Applet screen | `primary` at `/notifications/` | |
| Share | Applet sheet: Android share, copy link, "Send in Instagram" | none for share and copy | Sending to a person opens the website with a cue |
| "⋯" on a post, reel or profile | Applet sheet | none to open | Report, delete, edit, archive, About this account open the website with a cue |
| Create post (one photo) | Applet composer overlay (step 18) | `primary`, the site's own create dialog | Several photos, video, story and reel creation open the website with a cue |
| Account switcher | Applet sheet (steps 19, 20) | `primary`, the site's own switch dialog | Sign-in is typed on the website |
| Settings | Applet screen: notifications, music, reels options, account list, "Instagram settings in website" | none | Privacy, security and log-out stay on the website |
| Edit profile, close friends, archive, saved collections, highlights | Website, opened by a labelled control with `WebsiteCue` | | Forms with protected fields or rarely used. Back and Done must return to the applet screen (step 3) |
| Camera, story and reel creation, live, calls, voice | Website | | Not possible in applet code |
| Login, challenges, two-factor | Website | | Never automated |

### 2.2 Interaction rules

These hold on every screen. Each step's phone journey checks the ones it touches.

1. **Tabs keep state.** Leaving a tab and returning shows the same items at the same scroll position, at once, with no skeleton. Tab change has no animation.
2. **Tapping the current tab again.** Off its root: return to the root. On its root and scrolled: scroll to the top. On its root at the top: refresh, with the old content in place until the new arrives.
3. **Back closes one layer**, in this order: keyboard, sheet or menu, viewer, pushed screen, tab root other than Home to Home, Home scrolled or on a variant to For you at the top, then leave the applet.
4. **Sheets** rise from the bottom in 250 ms, close by drag past a quarter of their height, by Back or by a tap on the scrim. Comments, share, "⋯", the account switcher and the reel options are sheets (`native-feel.md § Sheets, drawers and modals`).
5. **Press feedback** appears in the next frame through `transform` or `opacity`, before any data call (`native-feel.md § Controls and feedback`).
6. **Kept content before skeletons.** A screen seen earlier in the session shows its kept copy at once, with no fade. A skeleton appears only when nothing is kept, has the final geometry, shows after 250 ms and stays at least 500 ms (`native-feel.md § Loaders and skeletons`).
7. **Destination opens with what is known.** A post, profile, chat or reel opened from a row shows that row's avatar, name and picture at once and fills in the rest.
8. **Optimistic writes with recovery.** A like, save, follow, comment like, comment or message shows its result in the next frame. A confirmed failure reverts it and shows one toast with **Retry**. An unconfirmed result keeps the new state, marks it quietly, and offers "Check on Instagram". Nothing is sent twice without a new tap.
9. **Errors are local.** A failed load shows an error state with **Retry** and **View website**, never an endless skeleton and never a silent switch to the website.
10. **Pull to refresh** on Home, Reels (at the first reel), profiles, inbox, notifications and Explore. A second pull during a refresh joins the running one and shows the same indicator.
11. **Lists continue.** The next page starts two to three screens before the end. A footer spinner shows only if the person reaches the end first. A confirmed end shows an end note.
12. **Gestures** have one owner each, lock direction and have a visible control that does the same: double tap to like, swipe down to close a viewer, horizontal swipe between stories and carousel slides, vertical paging in Reels, long press on the Profile tab for the account switcher (the username control does the same), long press on a story to pause.
13. **The website shows only by choice.** A control that opens the website carries the cue. Back or Done from the website lands on the applet screen that opened it.
14. **Account safety.** Everything on screen belongs to the active account. After a change, nothing of the previous account shows, and nothing queued for it is sent.

---

## 3. Architecture changes

### 3.1 Data layer

Keep the existing layout: the page module in `src/page*` and `src/adapter`, stores in `src/data`, screens in `src/screens` and feature folders. Changes:

- **One account scope.** New `src/data/account.ts` owns `owner` (lower-cased username or `null`), `epoch`, and a `scoped(reset)` registry. Every module-level map or store that holds account data registers a reset function. An account change runs all of them once. Today `src/data/index.ts` resets its own stores, but the Reels maps (`places`, `taken`, `commentsAdded`, `kept`, `writes`, `audios`), comment likes and drafts are missed (D16, P18).
- **One write pipeline** (3.4).
- **Row-level subscriptions.** Lists pass keys to rows, and each row reads its record with `useStore` over a `derived` store or the entity store, so a publish re-renders only changed rows (P10, P11; `performance.md § Render narrowly`).

### 3.2 Caching and cold start (P1)

What the rules allow, precisely:

| Data | Disk allowed? | Why |
| --- | --- | --- |
| Home, Following, Favorites, story tray, inbox, threads, notifications, saved, own private grid | No | `services-and-data.md § Feed stores`: "Keep private or personalized feeds in memory." Decision of 2026-12-14: the applet cannot prove the owner at cold start |
| Any website record copied into document storage to start faster | No | `services-and-data.md § Website state is kept by Hacklet`: never as a cache for faster starts |
| Public profile headers and public grids, public posts | Yes, through `feed({ persist: true })` and `feedStore(..., { persist: true })`, 7 days, 4 MiB for the applet | "Records safe to expose before any account check" |
| Applet-owned data: settings, notification marks, reels and music preferences, the list of accounts used here, drafts | Yes, in document storage, keyed per owner where they belong to an account | It is the applet's own data |
| UI state: active tab, open route, scroll offsets | Yes, through `hacklet.save({ router, app })` | Not website content |

Consequence: on a cold start the applet cannot show yesterday's Home. The applet-only plan therefore attacks the two measured delays instead:

1. **Shell first (1085 ms median today).** Paint the real chrome before anything else: header, tab bar with the last active tab from `hacklet.saved`, and skeletons with final geometry. Split the bundle so the first paint loads only the shell and Home; Reels, stories, comments, music, settings and the composer load on idle or first use. Call `hacklet.ready()` after the first layout of the shell.
2. **First data sooner (3215 ms median today).** The page module already reads the embedded timeline JSON in `seed(doc)`. Publish it as early as the document allows, parse each answer once (P9), open only Home's watches before first data, and start the lazy contexts only when their tab is first selected.
3. **Avoid cold starts.** Lower memory (3.8) so Android keeps the applet, and stop reloading on every resume (step 9), so most opens are warm and show kept content at once.
4. **Persist only public records** (profile headers and grids proven public), through a new `replayable(key)` helper that is stricter than `persisted()`. It never returns true for Home, stories, inbox, notifications, saved or a private account. This helps reopening a profile after a cold start, not the Home start.

Full parity on cold start needs S1 (section 8, item 1).

### 3.3 Hidden pages and contexts (P2, P4, P5, N3)

Keep the three Instagram contexts (`primary`, `explore`, `direct`) and the two lazy music contexts. Do not add a sixth: each heavy context costs about 200 MB, the phone has 3.7 GB and the applet already reaches about 1.07 GB after ten minutes.

Rules that stop writes and navigation fighting over `primary`:

1. **A write never navigates when its target is on the current page.** In the Reels tab the hidden page is at `/reels/` and holds the reel; the command aligns the page to that reel (`reels.go`) and clicks its control there. Only a target that the current page cannot show uses a navigation, and then the write is *held* until the page is ready, with the optimistic state on screen (3.4).
2. **Tab roots on `primary` are history entries, not new pages.** Home is entry 0. Reels and the own profile are pushed from it. The Home tab returns with `back(steps)` to entry 0, which shows its kept copy and scroll at once (`navigation.md § Back`, item 4). Tapping another `primary` tab from a tab root replaces that root. No tab tap ever pushes a second Home (D22, D23).
3. **Returning never replaces a list the person is reading.** When the hidden page reloads behind a kept copy, new first-page records are held back and offered through the "New posts" pill, unless the copy is older than 10 minutes or the person asked for a refresh (D13, N8).
4. **Pagination and writes share the page in order.** One operation at a time per context; a write goes before a waiting load-more; load-more never runs while a write for that context is in flight.
5. **Resume does not reload** (step 9). `hacklet.onResume` refreshes only Home, only when the copy is older than 5 minutes, never during a write, and through the same refresh operation that pull to refresh uses.

A dedicated lazy `reels` context would give Reels its own page and remove rule 2's reload of `/reels/` on return. It costs memory. It is an open question (section 9), default no.

### 3.4 Write queue and failure feedback

`src/data/actions.ts` stays the only owner of writes. Changes:

- **One serial queue per context** (`primary`, `explore`, `direct`) instead of one global queue, so a stuck like cannot delay a message (P6).
- **Hold, do not fail.** If the session or page is not ready, the job waits up to 15 s for readiness and then runs (D1). An open website dialog is first dismissed when it is a known harmless one, otherwise the job reports `failed` with the reason "Instagram is asking something" and a **View website** action (D2).
- **Reels, comment likes and story likes use the same queue and overlay.** Remove the separate `writes` map in `src/reels/data.ts`; the heart on the same post agrees everywhere (D6, D8).
- **Outcomes map to visible feedback** (`interactions.md § Outcomes`, `native-feel.md § Controls and feedback`):
  - `confirm`: nothing more.
  - `reject` or refusal: revert, one toast "Couldn't like. Retry". Retry is a new tap and a new job.
  - `unknown`: keep the new state, show a small "not confirmed" mark on that control and a one-line row in a "Needs checking" list reachable from the toast. Replace today's full-width review banner (D5). `result.checked` is set only after the person opens the item on the website.
  - Command refused by `allowCommand`: toast "Couldn't confirm your account. Reload", action `reload(context)`. Never silent (N2).
- **Messages and comments** append a local row at once with a sending state, keep the input enabled and the keyboard open, and keep the draft per thread or post and per owner until confirmed (D20, P16). No reload after a posted comment.
- Dry run (`localStorage["instagram.dryRun"]`) keeps working for every command; verification uses it for V-locate.

### 3.5 Pagination

- Use `useLoadMore(command, { after, isDone, deadlineMs })`, one bounded step per call, never scroll to the end (`interactions.md § Loading more`, `performance.md § Loading more`).
- Start the next page when the person is within three screens of the end, only while the screen is in front and after the first scroll. Start page two of Home once Home is idle.
- Fit more in the limits (150 records, 200,000 bytes per feed, 48,000 per record): slim each published record to the fields a screen reads, and compute the byte size incrementally instead of `JSON.stringify` in a loop (P9). Today Home stops near 60 posts at 183 KB; the target is 150.
- At the cap, trim from the head, keep `complete: false`, and keep the reader's position. Scrolling back above the window shows a "Back to top" control that refreshes. This is the honest limit: the feed is long, not endless.
- Add bounded load-more steps for comments, followers and following, notifications, inbox and Explore (D11, N11). Each needs the scroll container located on the phone first.
- A failed step shows "Couldn't load more. Try again" below the list, never over content, and a retry shows progress (N9).

### 3.6 Windowing

- Rows and tiles get `content-visibility: auto` with `contain-intrinsic-size` equal to their final size, so off-screen items cost no layout or paint. Use a real windowed list (render a slice by scroll position, fixed row height) only for chat, inbox, comments and people lists, where rows have known heights (P15).
- Grid tiles are fixed 3:4 with a 2 px gap, as in the official app. The viewer renders the current slide and one neighbour on each side.
- Reels keeps three slots (previous, current, next) and loads the next video only after the current one can play through (P12).

### 3.7 Media loading

- Every image has width and height or an aspect box, `decoding="async"`, and `loading="lazy"` outside the first screen. The first screen's images load eagerly.
- A failed image shows a neutral tile with a retry on tap, and asks the store to resync that record once, because Instagram's image links expire (D26, D33).
- Feed videos play muted in place when at least 60 % visible, one at a time, and stop when covered. The viewer continues from the same slide and time (N12, N13).
- The hidden page keeps autoplay quiet through the existing `src/page/quiet.ts`. Media blocking stays off because the site retries without end (S5).

### 3.8 Idle processor and memory

Measured: about 1.2 cores busy on an idle Home, 2.8 with a reel playing. Causes found in code, all against `page-modules.md`:

- `src/page/start.ts` observes `document.body` with `subtree`. Replace with observers on each list container, attached in `page.onDocument`, through `readBatch` (`page-modules.md § Documents as a source`).
- Value readers (`ready.*`, `account`, `query`, `title`) declare no `root`, so any DOM change re-reads them. Give each a `root` (`page-modules.md § When a value reader is still right`).
- DOM polling at 400 ms and 2 s. Remove where a tap or an observer serves; otherwise slow to the covered-page pace (`page-modules.md § How a covered page runs`).
- UI loops: the Reels frame loop and the story progress loop run while paused or covered (P11, P17). Run them only while playing and in front.

Memory: start lazy contexts on first use, let Hacklet release them after 60 s idle, close stores of screens that left the stack, bound every map, release picked files, and keep three reel videos at most. Target and protocol are in section 7.

---

## 4. Multi-account design

### 4.1 What applet code can and cannot do

All contexts of one origin share one cookie store. The applet therefore cannot hold two Instagram sessions at once. The applet-only design gives a native switcher that drives Instagram's own "Switch accounts" and "Add account" flow on the hidden page. Switching costs one page load. Simultaneous sessions, instant switching and alerts for inactive accounts need platform work (section 8, items 2 and 4).

### 4.2 Identity source (D38)

Remove the `ds_user_id` cookie read in `src/page/start.ts`. Sources, all compliant:

- **Username:** the bottom navigation's profile link (existing `accountOf`), and on Direct pages, which have no bottom navigation, the account's own name in the `h2` inside `[role=navigation]` (step 1).
- **Numeric id:** from the site's own answers that `page.net.tap` already receives, or the embedded JSON that `seed(doc)` already reads, accepted only when the record's username equals the DOM username. Unknown until proven; code that uses it must work without it.
- The router's `account.signedIn` reader keeps returning the username, `false` only on a page proven signed out, and `null` when unknown.

### 4.3 Storage keys and migration

Owner key: the lower-cased username. `services-and-data.md § Document storage` prefers a website id over a display name; the username is the profile's route id and the key `actions` already uses, and the numeric id is not always known. Store the numeric id inside the document when known, and when a known id appears under a new username, move that owner's documents to the new key.

| Today | After | Scope |
| --- | --- | --- |
| `settings/app` | `settings/acct.<owner>` | Per account (notification switch) |
| `notify/marks` | `notify/acct.<owner>` | Per account |
| `reels/prefs` | unchanged | Device |
| `music/prefs` | unchanged | Device; the music sessions do not belong to an Instagram account |
| none | `accounts/index`: `{ v: 1, owners: [{ key, id?, lastUsedMs }] }` | Device; the accounts used in this applet. No avatar, no name beyond the username, no credentials |
| none | `drafts/acct.<owner>` | Per account; message and comment drafts (text the person typed here) |

Migration, run once when the first owner is verified after the update: if `accounts/index` is absent, create it with that owner, copy `settings/app` and `notify/marks` into the owner's keys with `expectedRevision: null`, and leave the old documents in place, no longer read. Use revision checks on every write and versioned shapes (`{ v: 1, ... }`). `settingsOf` and `DEFAULT_SETTINGS` in `src/settings.ts` keep their signatures because `test/alerts.test.mjs` imports them; only the key passed to storage changes.

Confirm the allowed characters of a storage key in `sdk-reference.md § Storage and services` before choosing the separator; usernames contain dots and underscores.

### 4.4 Switcher

- **Entry points:** the username with a chevron on the own profile; the inbox title; a long press on the Profile tab. Settings lists the same accounts.
- **Sheet rows:** the active account with a check mark, the other accounts from `accounts/index`, reconciled with the list in Instagram's own switch dialog once the hidden page has shown it, then "Add Instagram account". The sheet opens at once from known data.
- **Switch:** one tap runs one command on `primary` that opens the site's switch control and clicks the row for that username. The sheet shows the row busy for at least 800 ms. When the account reader reports the new owner, the scope resets and Home loads. If Instagram asks for a password or a challenge, the website is shown with the cue "Finish on Instagram"; the applet reads and types nothing there.
- **Add account:** one tap opens the site's own "log into another account" dialog and shows the website. The person signs in there. Back or Done without signing in returns to the sheet's screen with the old account intact.
- Whether Instagram can switch back without the password depends on the person choosing "Save login info" on the website. The applet says so in the sheet's footnote only if a switch lands on a password form.
- Check `hacklet.limits.userActions` before relying on tap-bound calls, and fall back to "Switch accounts in website".

### 4.5 Writes, caches and notifications on a switch

- Before the switch command runs, the queue gets up to 2 s to drain while the row shows "Finishing…". Jobs still open settle `unknown` for the old owner and are never replayed. The "Needs checking" list is kept in memory per owner and shows only under that owner.
- On the owner change: run every registered reset (3.1); `forget({ keepInputs: false, retireSource: true })` on the three Instagram contexts; `hacklet.forgetCached()` for those contexts; `hacklet.entities.clear()`; clear `hacklet.save` router state for those contexts; navigate each to its start page with `mode: "replace"`; bump `epoch`. The music contexts are left alone.
- Persisted public records (3.2) carry no owner and may stay.
- Notifications are posted only for the active account, with marks read from that owner's document. With two or more known accounts, the title starts with the account's username. Alert watchers stop before the switch and start after the new owner is verified, so the first read under the new account sets the baseline and posts nothing.

### 4.6 Verification that needs the developer

Step 20 is a pause point: the developer signs a second account in on the website inside Moksha Dev. Until then the site's switch dialog with two accounts cannot be inspected, so its selectors are unknown. Steps before 20 are verified with one account.

---

## 5. Implementation steps

### Conventions for every step

- **Before starting:** confirm the checkout path, branch `feat/native-parity`, HEAD and a clean tree. Read `AGENTS.md`, `hacklet/AGENTS.md`, `hacklet/factory/applets/AGENTS.md`, and the guides the step cites. Follow the `hacklet-customize-applet` skill; steps marked *polish* also follow `hacklet-polish-applet`.
- **Website inspection:** where a step says "inspect", read the live page on the phone with the kit's inspection tools before writing selectors, prefer roles, `href`s and structure over English text, and add the result to the hooks table in `current.md`.
- **Checks (all must pass):** `npm run typecheck`, `npm test`, `npm run check`, `npm run build`. `npm run check` already warns about five contexts; no new warning is acceptable. Do not edit tests.
- **Install for the phone journey:** `npx hacklet applet dev install . --device $SERIAL --application computer.nirvana.moksha.dev`. Confirm the installed revision in Applet info. Turn the applet's debug log on from the menu.
- **Phone journey:** run by a verification agent following the `hacklet-verify-applet` skill. Each journey states the expected result. Evidence is the debug log (`adb -s $SERIAL exec-out run-as computer.nirvana.moksha.dev cat files/logs/instagram/log-0.jsonl`), `dumpsys` output and descriptions. Screenshots show a real account: keep them out of the repository.
- **Records:** one `.changelog/YYYY-MM-DD-HHMMSS-<short>.md` with four bullets (goal, changes, decisions, verification), 100 to 200 words; decisions appended to `.specs/decisions.md` in its current dated form; `current.md` updated where the step changes routes, interactions, the website features table, hooks or verification status. Report each requirement as implemented, verified (with evidence kind), failed, blocked or deferred (`verification.md § Reporting`).
- **Write levels** (`verification.md § Writes`): V-locate is a dry run, V-live is a real write with matched evidence and an undo where one exists.

### Step 0. Record the plan and the baseline

- **Purpose:** make later comparisons like for like. Closes nothing.
- **Files:** `.specs/current.md` (one line linking this plan; the baseline table from section 7.1 under verification).
- **Approach:** no code. Run the four checks and record the results and the bundle sizes.
- **Risks:** none.
- **Phone:** none.
- **Commit:** `docs/(specs): add the native parity plan and baseline`.

### Step 1. Chat send works (N2)

- **Purpose:** `sendMessage` is refused on every chat page because `accountEvidence` finds no bottom navigation there.
- **Files:** `src/adapter/read.ts` (`accountOf`), `src/page.ts` (`sameAccount`, `allowCommand`), `src/screens/messages.tsx` (show the refusal).
- **Approach:**
  1. Inspect a `/direct/t/<id>/` page: confirm the inbox column stays in the DOM inside `[role=navigation]` with the account's own name in an `h2`, and that no other `h2` there can hold another person's name.
  2. Extend `accountOf(doc)`: when the bottom navigation is absent and the path starts with `/direct/`, return that name lower-cased. Return `null` when zero or several candidates match. It must fail closed.
  3. `allowCommand` stays as it is: `sendMessage` runs only when the live evidence equals the `account` argument, or in a dry run.
  4. When a send is refused or fails, show the reason in the thread (inline row under the composer with Retry) and keep the typed text in the input.
- **SDK:** `allowCommand`, command `guard` (`page-modules.md § What check enforces`, `interactions.md § The page module command`); outcomes (`interactions.md § Outcomes`).
- **Risks:** the `h2` may be localised or change. A wrong match would let a write run under the wrong name; it is still bound to the page's own session, and the equality check keeps it closed when unsure. `test/act.test.mjs` imports `sendMessage`: keep its signature.
- **Phone:** open a chat the developer named for testing. Dry run: send reports `would-send`. Real: send "test 1"; the message appears in the thread within 1.5 s and on the website (V-live). Send three in a row. Refusal path: system settings may not be changed, so no offline test; instead call the command once with a wrong `account` argument from a temporary probe (removed before the commit) and expect the inline error with the typed text kept.
- **Records:** changelog; `current.md` hooks row for Direct identity; verification status.
- **Commit:** `fix/(direct): verify the account on chat pages so messages send`.

### Step 2. Reel writes act on the page in front (N3, P5 part)

- **Purpose:** the first like on a reel loads `/reel/<code>/`, waits up to 12 s and reverts.
- **Files:** `src/reels/session.ts` (`ensureReel`), `src/reels/data.ts` (`writeReel`), `src/page/reels.ts`, `src/page/act.ts`, `src/page.ts`.
- **Approach:**
  1. Inspect `/reels/`: how each reel's container, code, like, save and follow controls appear, and how `reels.go` aligns the page.
  2. In the page module, let `act` accept a reel code and resolve the control inside that reel's container on the current page. If the reel is in the DOM but not aligned, return steps that align it first, then click, with `until` on the control's pressed state.
  3. `ensureReel` becomes "is the target on this page?". Yes: no navigation. No (a reel opened from a feed or grid whose page is elsewhere): navigate as today, but the write waits for readiness up to 15 s and keeps the heart filled; it reverts only on a confirmed failure.
  4. Keep the existing `writes` map for now; step 7 removes it.
- **SDK:** command steps with `until` and `guard` (`interactions.md § Commands`, `§ Evidence and outcomes`).
- **Risks:** the hidden reels page may have moved past the reel the person sees; alignment must be bounded (one `reels.go`, then fail to the slow path). Signatures of `act`, `locate`, `reveal` are pinned by `test/act.test.mjs`: add optional arguments only.
- **Phone:** cold start, Reels tab, like the first reel at once: heart fills in the next frame, stays, `input` outcome `observed` within 1.2 s; unlike. Repeat on reels 2, 5 and 12, and on a reel opened from the Home feed. 10 likes, 10 confirmed (V-live, each undone). Save and unsave once. Follow by dry run only.
- **Records:** changelog; hooks; verification status.
- **Commit:** `fix/(reels): like, save and follow on the reels page without loading another`.

### Step 3. Back always lands on an applet screen (N4, N5, N6, N10 Back part, N37)

- **Purpose:** Back from the website's new message, requests and edit profile pages leaves the raw website; Back from a feed reel leaves a black host; Back on the Following list, the inbox and Search leaves the applet.
- **Files:** `src/reels/hosts.tsx`, `src/app.tsx`, `src/main.tsx`, `src/data/presentation.ts`, `src/routes.ts`.
- **Approach:**
  1. Diagnose N4 first from the debug log: record the context's pin, route and history index when the website is opened from each of the three controls and after Back. The likely cause is a pin left as `user` or a same-document dialog URL with no entry to pop.
  2. Open those pages through one helper, `openWebsite(url, returnTo)`: navigate to the `website: true` route (no pin), remember `returnTo`. Register `hacklet.onBack` and `hacklet.website.on("done")` handlers that, while the website is shown from this helper, cover it and return to `returnTo` with `back()` or a `replace` navigation, synchronously.
  3. Hosts never rest black. In `ReelsHost`, `ReelHost` and `AudioHost`: when the host is in front and its overlay is not open, either reopen the overlay (arrived by forward navigation) or leave (arrived by Back). When `stepsBack` is false, navigate with `mode: "replace"` to the context's start page. Add a one-frame guard so a host can never be the visible screen for more than a frame without an overlay.
  4. Tab-root Back: in the shell's Back handler, after overlays, a root of Reels, Messages, Search or Profile selects Home; Home on a variant replaces to For you; Home at For you leaves. Register it with `hacklet.onBack` so it runs before the router's default.
  5. N37: remove or correct the five website routes the router reports as unreachable, after reading why. Do not change the ids or `requiresAccount` flags that `test/routes.test.mjs` checks.
- **SDK:** `hacklet.onBack`, `router.back`, `router.done`, `hacklet.website.on` (`navigation.md § Back`, `§ Pins`, `§ The switch to the website`).
- **Risks:** the router already orders Back; a second handler can double-handle. Return `true` only when the handler acted. `test/routes.test.mjs` may assert the website list: if it fails, stop and report.
- **Phone:** for each of Messages "+", Requests, Edit profile, View website from Reels: open, Back → the applet screen that opened it, no website, no black screen; again with Done. Feed reel → Back → Home at the same scroll. Following → Back → For you. Reels, Messages, Search, Profile roots → Back → Home; Back again leaves. Repeat each three times.
- **Records:** changelog; `current.md` route and Back inventory; remove the known black-host issue.
- **Commit:** `fix/(navigation): return to the applet screen on Back from websites and reels`.

### Step 4. Loads that never answer end in Retry (N1 applet part, D3, D4, D24, D25)

- **Purpose:** a hung or failed page leaves a skeleton forever; some screens treat an error as empty.
- **Files:** `src/components/ui.tsx` (error state), `src/motion/loader.tsx`, `src/data/index.ts` (new `watchdog`), `src/screens/*.tsx`, `src/comments/sheet.tsx`, `src/reels/pager.tsx`.
- **Approach:**
  1. One `ScreenState` component implements the table in `native-feel.md § Screen states`: signed out, error, confirmed empty, loading, seeded, content, refreshing, refresh failed. Every screen maps its feed snapshot through one function `stateOf(snapshot, routeStatus)`; delete per-screen fall-throughs (comments "No comments yet" on error, profile grid skeleton on error, Reels ignoring status).
  2. Watchdog per context: if the route status stays `loading` and no feed of the front screen publishes for 12 s after a navigation or reload, mark the screen `error` with code `stalled`. Retry calls `router.reload()` once; a second stall offers **View website** and says the page is not answering.
  3. Error state actions: **Retry** (primary) and **View website**. Remove "Open on Instagram" as the only action.
- **SDK:** `FeedSnapshot.status`, `RouteStatus`, `router.reload` (`sdk-reference.md § hacklet/sdk/data`, `§ hacklet/sdk/router`); `native-feel.md § Stale data and errors`.
- **Risks:** a slow network could trip the watchdog early; 12 s is below `documentReadyMs` (15 s) on purpose, and Retry is harmless. A truly hung renderer will not recover by reload: say so in the state and leave the restart to the platform (section 8).
- **Phone:** offline cannot be set (system setting). Use the debug hook to force each feed into `error` and `stalled` on Home, profile grid, comments, Reels and post: each shows the error state with Retry, and Retry restores content. Normal journeys show no error state.
- **Records:** changelog; `current.md` screen-state inventory.
- **Commit:** `fix/(states): show Retry when a page fails or stops answering`.

### Step 5. Instrumentation

- **Purpose:** expose the events in section 7.4 so every later step is measured the same way.
- **Files:** new `src/data/metrics.ts`; call sites in `src/main.tsx`, `src/app.tsx`, `src/data/actions.ts`, `src/components/more.tsx`, `src/reels/pager.tsx`.
- **Approach:** thin wrapper over `hacklet.debug(ev, d)`; only names, counts, durations and codes, never text, usernames or URLs with ids. Add a debug-only hook (enabled by a `localStorage` flag, like dry run) to force feed states for step 4's journey.
- **SDK:** `hacklet.debug` (`sdk-reference.md § hacklet/sdk`, `performance.md § The debug log`).
- **Risks:** logging in hot paths; `debug` does nothing while the log is off, and the wrapper must not build objects when off.
- **Phone:** run the cold, idle and journey protocols of section 7.3 once; the log holds every `app.*` event of 7.4. Record the numbers as the instrumented baseline.
- **Records:** changelog; `current.md` measurement section.
- **Commit:** `feat/(metrics): log boot, data, write and paging timings`.

### Step 6. Account scope: compliant identity, per-account storage, full reset (D38, D16, P18)

- **Purpose:** remove the cookie read; make every store, map and stored document belong to a verified owner. Foundation for steps 19 and 20, verifiable with one account.
- **Files:** `src/page/start.ts` (`userIdOf`, session), `src/adapter/read.ts`, new `src/data/account.ts`, `src/data/index.ts`, `src/reels/session.ts`, `src/reels/data.ts`, `src/comments/sheet.tsx`, `src/settings.ts`, `src/alerts/put.ts`, `src/alerts/watch.ts`.
- **Approach:** sections 3.1, 4.2, 4.3 and 4.5. Delete `userIdOf`'s cookie read and derive the id as described. Register resets for every map listed in 3.1. Move settings and marks to per-owner keys with the one-time migration. Stored reads wait for a verified owner and use defaults until then; nothing is written under an unknown owner.
- **SDK:** `Storage.commit` with checks (`services-and-data.md § Document storage`, `§ Account changes`); `ContextHandle.forget`, `hacklet.forgetCached`, `hacklet.entities.clear` (`sdk-reference.md § Contexts`).
- **Risks:** losing the notification switch or marks in migration: copy, never move, and verify before the first write. Code that needed `meId` (own-post checks) must degrade when it is unknown. `test/alerts.test.mjs` and `test/put.test.mjs` pin `settingsOf`, `DEFAULT_SETTINGS` and `putDocument`.
- **Phone:** note the notification switch state and a reels preference before installing. After the update: both unchanged; `accounts/index` exists with one owner (read through a debug event that logs counts only); own-post controls still appear; no `document.cookie` in the built page script (`grep` the build). Background and resume: no reset.
- **Records:** changelog; decision "per-account keys use the lower-cased username; device-wide documents listed"; `current.md` data authority and storage table.
- **Commit:** `feat/(account): scope stores and stored documents to the verified account`.

### Step 7. One write pipeline with visible outcomes (D1, D2, D5, D6, D7, D8, P6, P16)

- **Purpose:** section 3.4.
- **Files:** `src/data/actions.ts`, `src/reels/data.ts`, `src/comments/sheet.tsx`, `src/components/post.tsx`, `src/components/people.tsx`, `src/screens/profile.tsx`, `src/app.tsx` (banner → toast and list), `src/components/ui.tsx` (toast host).
- **Approach:**
  1. Per-context queues; hold-until-ready; priorities of 3.3 rule 4.
  2. Move Reels and comment-like writes onto `actions.write`; delete the Reels `writes` map; one overlay keyed by owner and entity.
  3. Toast host: one toast at a time, about 4 s, action Retry or Check (`native-feel.md § Controls and feedback`). "Needs checking" list as a sheet.
  4. Follow: show "Requested" for private accounts from the page's evidence; confirm unfollow in a small sheet everywhere, not only in Reels; announce failures visibly.
  5. Comment post: keep the local row, no context reload; reconcile when the feed publishes the real row.
- **SDK:** `hacklet.actions.perform(owner, key, desired, stillCurrent, run, judge)` (`interactions.md § The write queue`, `§ Outcomes`, `§ User-paced writes`); overlays (`services-and-data.md § Overlays`).
- **Risks:** largest refactor in the plan; do it in the order above and run the checks after each part. `test/act.test.mjs` and `test/lists.test.mjs` pin page-side helpers only.
- **Phone:** like on Home then open the same post from the profile and as a reel: same state in all three. Like within 1 s of resume: sent after readiness, not failed. Like, unlike, save, unsave on feed and reel (V-live). Comment like and unlike with an outcome shown within 2 s (V-live). Post a comment on the developer's own post: row appears at once, no list flash (V-live). Forced `unknown` through the debug hook: state kept, mark shown, toast, list entry. Follow, unfollow: dry run.
- **Records:** changelog; decision replacing the review banner; `current.md` interaction inventory and write table.
- **Commit:** `feat/(writes): one queue per page with retry and check feedback`.

### Step 8. Cheap hidden pages and idle processor (P8, P9, P11, P17, part of P12)

- **Purpose:** section 3.8.
- **Files:** `src/page/start.ts`, `src/page.ts`, `src/adapter/read.ts`, `src/page/normalize.ts`, `src/page/reels.ts`, `src/reels/pager.tsx`, `src/stories/viewer.tsx`.
- **Approach:** container-scoped observers through `page.onDocument` and `readBatch`; `root` on every value reader; parse each answer once and share the result between normalisers; incremental byte counting; index DOM nodes once per pass and read rectangles together; stop frame loops when paused or covered. Never republish an unchanged list.
- **SDK:** `page-modules.md § Documents as a source`, `§ When a value reader is still right`, `§ How a covered page runs`, `§ Publishing`.
- **Risks:** a container that Instagram re-creates loses its observer; re-attach in `onDocument` and on the container's removal, with one slow fallback poll. Missed updates show as stale counts: compare Home, inbox and a chat against the website after the change. Tests pin `quietVideos`, `stepTo`, list helpers and normalisers.
- **Phone:** idle protocol (7.3): Home idle 30 s, target ≤ 15 % of one core summed over the applet's processes; reel playing ≤ 150 %. Live checks: a new message appears in an open chat; a like count changes after a like; stories advance.
- **Records:** changelog; `current.md` page module notes; measurements.
- **Commit:** `fix/(page): observe list containers only and stop idle loops`.

### Step 9. Resume and refresh policy (P2, N8, N15, N35, D13)

- **Purpose:** stop the reload on every resume; make refresh one shared, visible operation.
- **Files:** `src/app.tsx` (`onResume`, tab re-tap), `src/ui/pull.tsx`, `src/data/index.ts`, `src/page/lists.ts` (use, do not change the tested helpers), `src/screens/home.tsx`, `src/stories/viewer.tsx`.
- **Approach:** one `refresh(scope)` operation per screen that pull to refresh, tab re-tap and stale resume all call; calls while it runs join it. Resume refreshes Home only when its copy is older than 5 minutes and no write is in flight. A refresh keeps the old list in place; new records enter at the top only when the person is at the top, otherwise through the "New posts" pill, placed below the header (D28). Closing a story never triggers the refresh-failed banner, and watched rings update from the viewer's own state.
- **SDK:** `native-feel.md § Pull to refresh`, `§ Stale data and errors`; `ui-kit.md § Pull to refresh`; `Watch.resync` (`sdk-reference.md § Contexts`).
- **Risks:** stale Home after long absences if the age rule is wrong; log `app.refresh` with reason and age.
- **Phone:** scroll Home, background 10 s, resume: same position, no reload (`page.timing` absent). Background 6 min, resume at top: refreshes with content in place. Re-tap Home scrolled: scrolls to top with posts in place, no blank cards. Pull twice quickly: one refresh, indicator stays. Close a story: no error banner, ring turns grey.
- **Records:** changelog; decision "refresh ages: 5 min resume, 10 min kept list"; `current.md`.
- **Commit:** `fix/(refresh): refresh by age through one shared operation`.

### Step 10. Cold start and skeleton geometry (P1 applet part, P19, N7, N18)

- **Purpose:** section 3.2.
- **Files:** `src/main.tsx`, `src/app.tsx`, `src/motion/skeletons.tsx`, `src/theme.css`, `src/data/index.ts` (`replayable`), `src/page.ts` (feed `persist` for public profile feeds), build entry points for lazy chunks, `applet.json` only if a context needs `lazy` (no new context).
- **Approach:**
  1. Log `app.boot` phases first and find where the 1085 ms goes. Move work after `hacklet.ready()`.
  2. Dynamic `import()` for Reels, stories, comments, music, settings, composer; preload them on idle after Home has data. Confirm the kit's build supports chunks; if not, keep one bundle and defer module initialisation instead.
  3. Open only Home's watches before first data; start `explore` and `direct` on first selection. Stay under 27 open watches.
  4. Publish the embedded seed as soon as the document is parsed.
  5. Skeletons with final geometry for every screen: grids span the full width at 3:4, the profile header has avatar, counts and buttons, Following has the feed skeleton (N7, N18).
  6. Restore the last tab and route from `hacklet.saved`; save through `hacklet.save`.
  7. Persist public profile headers and grids through `replayable`; never the feeds in the "No" rows of 3.2.
- **SDK:** `hacklet.ready`, `hacklet.saved`, `hacklet.save` (`sdk-reference.md § hacklet/sdk`); `feed({ persist })`, `feedStore(..., { persist })` (`services-and-data.md § Feed stores`); `performance.md § Start from kept data`, `§ Budgets`.
- **Risks:** `persisted()` and its test stay untouched; `replayable` is new and narrower. Lazy chunks can delay the first open of Reels: preload on idle and measure. Do not exceed the 4 MiB persistence limit: persist at most the 20 most recent public profiles.
- **Phone:** cold protocol, 10 runs: shell median ≤ 800 ms, first post median ≤ 2.5 s, worst ≤ 3.5 s. If the boot phases show the remainder is before the applet's script runs, record that as the platform floor. Every screen's skeleton matches its content's geometry. Open a public profile, cold start, open it again: header and grid at once, marked stale, then fresh.
- **Records:** changelog; decision "what may be replayed from disk"; `current.md` data authority.
- **Commit:** `feat/(start): paint the shell first and load Home data earlier`.

### Step 11. Tabs keep their state (P4, D22, D23)

- **Purpose:** section 3.3 rules 2 and 3, and interaction rules 1 and 2.
- **Files:** `src/app.tsx` (`Tabs`), `src/reels/pager.tsx` (Back from Reels), `src/reels/session.ts` (`places`), `src/screens/home.tsx`, `src/screens/profile.tsx`.
- **Approach:**
  1. Track `primary`'s tab roots: index of Home (0) and of the current Reels or Profile root.
  2. Tab handlers: Home → `context.back(steps)` to index 0; Reels or Profile from Home → push; from another root → replace; from deeper → `back` to the root, then replace. Search and Messages keep `select`.
  3. Mark the tab pressed and current at once; the screen follows the router.
  4. Reels re-entry: show the kept list at the kept place from `places`; append the reloaded list after the current reel.
  5. The own profile opens from the session's known name and avatar immediately.
- **SDK:** `ContextHandle.back(steps)`, `router.select`, `router.navigate` modes, `ScrollMemory` (`navigation.md § Tabs and overlay screens`, `§ One history per context`; `native-feel.md § The screen stack`).
- **Risks:** `historyEntriesMax` is 16 and the screen stack keeps three screens per context; a deep stack can drop Home's kept copy, in which case Home reloads from the seed. `test/routes.test.mjs` pins `primaryTabOf`; do not change its mapping. If Reels re-entry still stalls or reorders, record it for the open question on a dedicated context.
- **Phone:** scroll Home 20 posts → Profile → Home: same post on screen, no skeleton, `app.tab` kept=true, under 100 ms. Home → Reels (advance 5) → Home → Reels: same reel. Cycle all five tabs twice. Re-tap rules of 2.2 item 2 on each tab. Deep: Home → post → profile → Reels tab → Home: Home position kept.
- **Records:** changelog; `current.md` tabs and Back inventory.
- **Commit:** `feat/(tabs): return to kept tab screens instead of loading new ones`.

### Step 12. Home and grids: long lists that scroll smoothly (D10, P10, P13, P15, N17)

- **Purpose:** sections 3.5 to 3.7 for Home, profile grids and Explore.
- **Files:** `src/shared/feeds.ts` (caps), `src/page/start.ts`, `src/page/normalize.ts`, `src/page/lists.ts`, `src/adapter/pages.ts` (`loadMore`), `src/components/more.tsx`, `src/components/grid.tsx`, `src/components/post.tsx`, `src/screens/home.tsx`, `src/screens/explore.tsx`, `src/theme.css`.
- **Approach:** slim records and raise Home to 150 within the byte limit; head trim with kept position; early trigger and idle prefetch of page two; row-level subscriptions and one stable render function; `content-visibility` rows; fixed-size tiles and images with dimensions.
- **SDK:** `useLoadMore` (`interactions.md § Loading more`); `FEED_RECORDS_MAX`, `FEED_PUBLISH_BYTES_MAX` (`page-modules.md § Limits`, `§ Large lists`); `performance.md § Lists and images`.
- **Risks:** `test/lists.test.mjs` pins `joined`, `settle`, `trimmed`, `wayOf`, and `test/normalize.test.mjs` pins normalisers and keys: add fields or helpers, do not change their results. Slimming a record must not drop a field a screen reads; search every consumer first.
- **Phone:** scroll Home steadily to 150 posts: no spinner seen at normal pace, no "Try again", `app.more` median ≤ 1.2 s. Scroll protocol on Home, Explore and a large profile grid: `scroll.frames` with `over50` = 0, targets of 7.2. No empty tiles after a fast fling settles.
- **Records:** changelog; `current.md` feed table (caps); measurements.
- **Commit:** `feat/(feed): keep 150 posts, load ahead and render rows narrowly`.

### Step 13. Reels continue (N9, P5 rest, P12, P14 for Reels)

- **Purpose:** Reels ends near 30 items and its retry never recovers.
- **Files:** `src/reels/session.ts` (`moreReels`), `src/reels/data.ts`, `src/reels/pager.tsx`, `src/page/reels.ts`, `src/reels/reels.css`.
- **Approach:** with step 2 the page stays on `/reels/`, so `reels.more` is one bounded scroll step on that page, triggered three reels before the end. The error note sits below the caption area and its retry shows progress. Comments for a reel on the reels page: inspect whether the site's own comment control loads them in place; if so read them there, otherwise keep the current path with the hold rule. Pause on single tap at once and undo on a double tap. Load the next video after the current can play through.
- **SDK:** `interactions.md § Bounded commands`, `§ Loading more`, `§ Video in a feed`.
- **Risks:** the site may stop serving reels itself; treat `complete: true` from the site as the end and show an end note. `test/quiet.test.mjs` pins `stepTo`.
- **Phone:** page through 80 reels: no stall over 2 s, no error note. Like reel 40 and keep paging: the next reels arrive. Scroll protocol on Reels: longest frame ≤ 100 ms.
- **Records:** changelog; `current.md`.
- **Commit:** `fix/(reels): load more reels on the same page`.

### Step 14. Complete comments, people lists, notifications and inbox (D3, D9, D11, N11, N19, N29)

- **Purpose:** these lists stop at the website's first load; comments lack a loading state and threaded reply.
- **Files:** `src/adapter/pages.ts` (load-more variants), `src/adapter/read.ts`, `src/page/start.ts`, `src/comments/sheet.tsx`, `src/comments/comments.css`, `src/screens/follows.tsx`, `src/screens/activity.tsx`, `src/screens/messages.tsx`.
- **Approach:** inspect each list's scroll container and paging answer on the phone. Add one bounded step per list. Windowed rows. Comments: skeleton rows, the caption row in full, no stray separator rows, counts and times that update. Threaded reply: click the site's own Reply on that comment before typing, so the reply is threaded; fall back to the "@user" prefix only if the control is missing, and say so. Notifications: read every group the website lists, with an end note. Followers: search field that types into the site's own search box.
- **SDK:** `interactions.md § Loading more`, `§ Input`, `§ Steps`; `page-modules.md § Responses as a source`.
- **Risks:** four website surfaces with unverified selectors; do them one at a time and commit after each if one blocks. The comments answer may differ between the post page and the reels page.
- **Phone:** a post with over 200 comments: scroll to 100. A large account's followers: scroll to 150; search a name. Notifications: every group the website shows. Inbox: scroll to the end. Reply to a comment on the developer's own post (V-live) and confirm on the website that it is threaded.
- **Records:** changelog; hooks; `current.md` feed and command tables.
- **Commit:** `feat/(lists): page comments, people, notifications and inbox to the end`.

### Step 15. Share and "⋯" sheets, captions (N10, N23, N36 part, D34)

- **Purpose:** feed Share and "⋯" open the website; captions cannot be read.
- **Files:** new `src/sheets/share.tsx`, `src/sheets/more.tsx`; `src/components/post.tsx`, `src/reels/sheets.tsx`, `src/reels/pager.tsx`, `src/screens/profile.tsx`, `src/app.tsx` (sheet host), `src/theme.css`.
- **Approach:**
  - Share sheet: **Share to…** (`hacklet.share({ url })` straight from the tap), **Copy link**, **Send in Instagram** (opens the website with the cue through step 3's helper). Check `hacklet.limits.userActions`; without it show "Share in website".
  - "⋯" sheet on posts and reels: Save or Unsave, Copy link, Share to…, Go to post, Unfollow (through step 7 with confirmation), then website items with the cue: About this account, Report, and for own posts Edit, Archive and Delete. Reel options keep Speed, Auto scroll and View fullscreen.
  - Captions expand in place on "more" in the feed; in Reels a tap on the caption expands it in a scrollable area and does not pause.
- **SDK:** `hacklet.share`, limits and fallbacks (`interactions.md § Share`, `§ Limits and fallbacks`, `§ User actions and grants`); `SheetHost` (`native-feel.md § Sheets, drawers and modals`); `WebsiteCue` (`ui-kit.md`).
- **Risks:** `share` must run within 3 s of the tap and once per tap: call it in the handler, never after an await.
- **Phone:** Share on a feed post and a reel: sheet in ≤ 100 ms; Share to… opens Android's sheet with the post link (cancel it, or share to a notes app: allowed "sharing"); Copy link toast. "⋯": sheet opens; Back closes it; a website item opens the website and Back returns to the feed at the same position. Long caption expands in feed and reel.
- **Records:** changelog; `current.md` website features table (move share and "⋯" to Applet).
- **Commit:** `feat/(sheets): native share and more sheets for posts and reels`.

### Step 16. Messages: composer, new message, requests (D17, D19, D20, D21, P7, N32, rest of N4)

- **Purpose:** make chat feel native and remove two website fall-throughs.
- **Files:** `src/screens/messages.tsx`, new `src/screens/new-message.tsx`, `src/screens/requests.tsx`, `src/routes.ts`, `src/adapter/read.ts`, `src/adapter/pages.ts`, `src/page.ts`, `src/theme.css`, `src/app.tsx`.
- **Approach:**
  1. Thread opens at once with the row's title and avatar. Local bubble on send, input stays enabled and focused, multi-line input, draft kept per thread. Stay at the bottom only when the person is at the bottom; otherwise show a "new messages" pill. Placeholders for message kinds the reader cannot show ("Voice message · open in website"). Unread rows are bold with a dot; unread count badge on the Messages tab from the existing `badges` feed. The tab bar hides while the keyboard is open.
  2. New message: inspect the site's new-message dialog. Applet screen with a search field; typing (debounced) types into the site's recipient field; results publish as a feed; a tap on a person runs one command that selects them and opens the thread. If the dialog cannot be driven reliably, keep the website with step 3's Back and record it.
  3. Requests: route `/direct/requests/` becomes an applet list; a tap opens the thread screen read-only with **Accept, delete or block in website**.
- **SDK:** `interactions.md § Input`, `§ Trusted input`, `§ User-paced writes`; `native-feel.md § Composers and attachments`; `navigation.md § Route every landing URL`.
- **Risks:** `/direct/new` and `/direct/requests` leave the `WEBSITE` list in `src/routes.ts`; if `test/routes.test.mjs` asserts that list, stop and report. Thread ids found by title can collide (D21): key threads by the site's thread id from the row's link. The test account may have no requests: then verify the empty state only and mark the list deferred.
- **Phone:** open a chat: header at once. Send three messages in a row without the keyboard closing (V-live). Type, leave, return: draft kept. New message: search the developer's named contact, open, send (V-live). Requests: list or empty state; Back returns to the inbox.
- **Records:** changelog; routes, hooks, website features table.
- **Commit:** `feat/(direct): native composer, new message and requests`.

### Step 17. Profile menu and clean website hand-offs (N22 part, N36 part)

- **Purpose:** remaining profile fall-throughs.
- **Files:** `src/screens/profile.tsx`, `src/sheets/more.tsx`, `src/screens/settings.tsx`.
- **Approach:** own profile: a menu sheet (Settings, Saved, Archive in website, Close friends in website, Instagram settings in website); **Share profile** uses `hacklet.share`; **Edit profile** opens the website with the cue and, on return, resyncs the profile feed. Other profiles: "⋯" sheet (Share, Copy link, About, Report, Block and Restrict in website). Highlights row read from the profile page when present, opening the story viewer. Edit profile stays on the website on purpose: it is a form with protected fields, and profile edits are outside the allowed verification writes.
- **SDK:** `hacklet.share`; `Watch.resync`; `interactions.md § Protected fields`.
- **Risks:** highlights need inspection; drop them from this step if the page does not expose them simply.
- **Phone:** Share profile opens Android's sheet. Edit profile → website → Back and Done both return to the profile. Do not save any profile edit.
- **Records:** changelog; website features table.
- **Commit:** `feat/(profile): menu sheet, share profile and clean website returns`.

### Step 18. Create a photo post (N22 part, D35)

- **Purpose:** post one photo without seeing the website.
- **Feasibility, stated plainly:** the kit documents this flow (`interactions.md § Post with photos or video`) and names Instagram's case: the site's composer is a dialog with no URL, so the applet composer is an overlay screen and the site's Create control is clicked first. The site's dialog has several stages (select, crop, filter, caption, share) whose selectors are not yet inspected, and its caption field is a rich editor that may need trusted input. One photo is realistic. Several photos, video, stories and reels are not planned natively.
- **Files:** new `src/create/composer.tsx`, `src/create/create.css`; `src/adapter/pages.ts` (`openCreate`, new `create.attach`, `create.next`, `create.share`), `src/page.ts`, `src/routes.ts` (`OVERLAY_SCREENS` gains `create`), `src/app.tsx`.
- **Approach:**
  1. Inspect each stage of the site's create dialog and record stable hooks. Replace the `a[href="#"]:has(svg)` match with one scoped to the navigation and the control's role (D35).
  2. "+" opens a small sheet: **Post**, **Story in website**, **Reel in website**.
  3. Post: tap runs `pick({ accept: ["image/*"] })` in the handler. The composer shows the preview and a caption field. Each of the person's taps runs one bounded sequence: **Next** opens the site's dialog and attaches the file (`attachFiles(target, files, { via: "input" })`), then advances past crop and filter with defaults; **Share** types the caption and clicks the site's Share, with `until` on the site's own "shared" state.
  4. Outcomes: `observed` → close, toast "Posted", refresh the own profile grid. `failed` → stay in the composer with the reason and Retry. `unknown` → "Check your profile on Instagram". A leave guard protects the draft. Release picked files on close.
  5. If `limits.userActions` or the attach fails, the same button opens the website's create dialog with the cue.
- **SDK:** `useFilePicker`, `context.attachFiles`, `hacklet.files.release` (`sdk-reference.md § User actions`); `interactions.md § Attaching files`, `§ Trusted input`, `§ Evidence and outcomes`; `router.setLeaveGuard` (`navigation.md § Back`).
- **Risks:** upload time can pass the 15 s action deadline; split the sequence as above and treat a slow share as `unknown`, never retry by itself. The input budget is 20 with a refill of one per second; a long caption typed by `type` counts as one input, but confirm on the phone.
- **Phone:** dry run through every stage (V-locate). Then one real post of a neutral test image with a short caption (V-live): it appears on the own profile in the applet and on the website. Cancel at each stage: nothing posted, website dialog closed. The post is left in place and reported to the developer (see section 9).
- **Records:** changelog; hooks; website features table; decision on scope (one photo).
- **Commit:** `feat/(create): post one photo from an applet composer`.

### Step 19. Account switcher and add account, with one account (N20, N21)

- **Purpose:** sections 4.4 and 4.5, as far as one account allows.
- **Files:** new `src/account/switcher.tsx`, `src/account/account.css`; `src/screens/profile.tsx`, `src/screens/messages.tsx`, `src/app.tsx` (long press on the Profile tab), `src/screens/settings.tsx`, `src/adapter/pages.ts` (`accounts.open`, `accounts.add`), `src/page.ts`.
- **Approach:** the sheet with the active account and "Add Instagram account"; the three entry points; the add flow that opens the site's own login dialog and shows the website; return handling through step 3's helper; account list in Settings. The switch command is written against the dialog as inspected with one account and finished in step 20.
- **SDK:** `SheetHost`; `interactions.md § What stays on the website`, `§ Protected fields`, `§ User actions and grants`; `navigation.md § Pins`.
- **Risks:** the applet must never read or fill the login form. With one account the site shows the login form directly (N21), so the row list cannot be inspected yet.
- **Phone:** each entry point opens the sheet in ≤ 100 ms with the account and a check mark. Add account → the website's login form is shown with the Moksha bar; type nothing; Back → the screen that opened the sheet, still signed in as before. Long press and the username control do the same thing.
- **Records:** changelog; routes and interaction inventory; decision on the applet-only multi-account design.
- **Commit:** `feat/(account): account switcher sheet and add-account flow`.

### Step 20. Switching between two accounts (D16) — pause point

- **Stop first.** Ask the developer, through the coordinator, to sign a second account in on the website inside Moksha Dev (Add Instagram account from the sheet, typed by them). Do not continue until they confirm. Never ask for or handle the credentials.
- **Purpose:** complete and verify switching.
- **Files:** `src/adapter/pages.ts` (`accounts.switch`, a reader for the site's account rows), `src/account/switcher.tsx`, `src/data/account.ts`, `src/alerts/watch.ts`.
- **Approach:** inspect the site's switch dialog with two accounts; implement the row reader and the switch command; apply the drain, settle and reset rules of 4.5; first-use defaults for the new owner's documents; notification titles with the account name.
- **SDK:** `services-and-data.md § Account changes`; `verification.md § Presentation scenarios` ("Switch to a second signed-in account, and back").
- **Risks:** Instagram may ask for a password on switch; then the website shows with the cue, and the applet's behaviour is still correct. A reset that misses one store leaks one account's rows into the other: the journey checks every tab.
- **Phone:** A → B from the profile: B's Home, stories, Reels, inbox, notifications and profile; nothing of A in any tab, in Search recents, or in a kept screen via Back. Turn the notification switch off under B, switch to A: A's setting unchanged. Like under A and switch within 1 s: the like is either confirmed for A or listed as unconfirmed under A; nothing is sent under B (check on the website). Switch back from the inbox title and by long press. Cold start: the applet opens under the account the website is signed in to. Drafts stay with their owner. Notifications: only for the active account, titled with its name.
- **Records:** changelog; `current.md` verification status with what was and was not proven; hooks.
- **Commit:** `feat/(account): switch accounts through Instagram's own switcher`.

### Step 21. Media polish: feed video, viewer continuity, gestures (N12, N13, N14, N28, D26, D29, P14)

- **Files:** `src/components/post.tsx`, `src/screens/media.tsx`, `src/gestures/media.tsx`, `src/gestures/pinch.ts`, `src/ui/video.ts`, `src/motion/loader.tsx`.
- **Approach:** muted autoplay in view, one at a time; a tap toggles sound or opens the viewer at the same slide and time with the applet's own controls; the first tap starts the viewer transition at once and a second tap within the window turns it into a like, so no 280 ms wait and never two viewers (guard by an "opening" flag); gestures work when the touch starts on a video; carousel without browser arrows, dots that window past 10; failed images per 3.7; viewer grows from `data-viewer-source` to `data-viewer-target`.
- **SDK:** `interactions.md § Video in a feed`, `§ Media under the applet`; `native-feel.md § Viewers`, `§ Gestures`.
- **Risks:** `test/video.test.mjs` pins `claim`, `release`, `posterOf`, `BLANK_POSTER`. Autoplay raises processor use: recheck the idle and scroll budgets.
- **Phone:** record the screen and step frames (`verification.md § Native feel scenarios`). Video plays muted in view and stops out of view. Viewer opens at slide 2 of a carousel when slide 2 was showing. Double tap likes (by hand; the tool's taps are too slow) and never stacks viewers. Swipe down on a video closes the viewer.
- **Commit:** `feat/(media): play feed video in place and open the viewer where it was`.

### Step 22. Stories polish (N15 rest, N16, D30, D31, D32, D33, P17, "Your story")

- **Files:** `src/stories/viewer.tsx`, `src/stories/page.ts`, `src/stories/open.ts`, `src/ui/stories.ts`, `src/stories/stories.css`, `src/screens/home.tsx`.
- **Approach:** progress driven by the media's own time for video and a timer only while an image is shown and ready; a failed image shows a retry tile and does not count as played; the heart reads the site's liked state and can be unliked; a failed like or reply stays in the viewer with the text kept and a toast with Retry, never a jump to the website; the next account's first story is prepared while the current plays (inspect the fix current.md calls unverified); one sound state for the session; "Your story" ring first in the tray; story circle size from the native map.
- **SDK:** `interactions.md § Writes`; `native-feel.md § Viewers`, `§ Motion`.
- **Risks:** `test/stories.test.mjs` pins `openRing`. Story reply sends a message to another person: verify by dry run unless the developer names a recipient.
- **Phone:** turn through five accounts: each next story within 1 s, progress matches. Like and unlike a story (V-live), reopen: state kept. Reply: dry run. Long press pauses; swipe down closes to the avatar.
- **Commit:** `fix/(stories): correct progress, likes and account turns`.

### Step 23. Chrome, motion and accessibility (N24–N27, N30–N34, D15, D27, D28, D36, D37, N25) — polish

- **Files:** `src/theme.css`, `src/motion/motion.css`, `src/app.tsx`, `src/components/*.tsx`, `src/screens/*.tsx`, `src/reels/*.tsx`, `src/page/normalize.ts`.
- **Approach:** sizes from the native map (top bar 56 dp, tab bar 48 dp plus the bottom inset, icons 24, avatars 30/36/52/84, person rows 72–76, buttons 32 high with 48 dp targets); outline and filled tab icons; Home header with the full wordmark and controls clear of the shell's menu button; the variant row hides on scroll down; status bar colour follows the screen where the manifest's shell colours allow it; avatars from the known record everywhere; "Suggested for you", "Sponsored" and repost labels from the record; fixed text errors; Explore's empty text; push, pop, select and sheet motion from the tokens with reduced-motion support; like pop with `--ease-spring`. Copy the acceptance checklist of `native-feel.md § Acceptance` into `current.md` and mark each item.
- **SDK:** `ui-kit.md § Theme`, `§ Feedback`, `§ Stable interaction targets`; `native-feel.md § Motion`, `§ Accessibility`, `§ Reduced motion`.
- **Risks:** the shell owns the menu button and status bar; if the status bar cannot follow dark screens from applet code, record it under section 8.
- **Phone:** side by side with the native map's dimensions on each tab; system settings (dark theme, large text, TalkBack) cannot be changed, so those checks are reported as not run.
- **Commit:** `feat/(ui): match Instagram's chrome, motion and target sizes`.

### Step 24. Final verification and spec

- **Purpose:** run the whole matrix (section 6) and the three measurement protocols on the final build; compare with section 7.1; rewrite `current.md`'s feature map, inventories and verification status to the finished state; list every item blocked or deferred with its reason.
- **Commit:** `docs/(specs): record native parity verification`.

---

## 6. Verification matrix

"Live" means a real write on the developer's account with an undo where one exists.

| Requirement or defect | Step | How it is verified |
| --- | --- | --- |
| Keep existing features and stored data, incl. music | all, 6, 24 | Settings and preferences unchanged after update; music add-sheet journey in step 24 |
| Multi-account | 6, 19, 20 | Step 20 journey with the developer's second account |
| N1 hung page | 4 | Forced `stalled` state shows Retry; renderer restart reported as platform |
| N2 chat send | 1 | Live: messages in the named chat |
| N3 first reel like | 2 | Live: 10 of 10 first-tap likes, each undone |
| N4 Back from websites | 3, 16 | Journey, three repeats per page |
| N5 black screen after reel | 3 | Journey, three repeats |
| N6 Back at roots | 3 | Journey |
| N7, N18, N19 skeletons | 10, 14 | Visual comparison of skeleton and content geometry |
| N8 Home re-tap | 9, 11 | Journey |
| N9 Reels ends | 13 | 80 reels paged |
| N10 Share and "⋯" | 15 | Journey; share sheet opened (live "sharing" to a notes target or cancelled) |
| N11 notifications complete | 14 | Compared with the website's groups |
| N12–N14 feed video and viewer | 21 | Screen recording, frame steps |
| N15, N16 stories | 9, 22 | Journey; live story like and unlike |
| N17 Explore stutter | 12 | Scroll protocol |
| N20, N21 switcher | 19, 20 | Journey |
| N22 website fall-throughs | 15–18 | Website features table re-audited in step 24 |
| N23 reel caption | 15 | Journey |
| D1, D2, D5–D8 writes | 7 | Live: like, unlike, save, unsave, comment like; forced unknown; follow by dry run |
| D3, D4, D24, D25 error states | 4 | Forced states |
| D9 threaded reply | 14 | Live: reply on own post, checked on the website |
| D10, D11 list ends | 12, 14 | Counts reached |
| D13 refresh order | 9 | Journey after 6 minutes |
| D16, D38 account scope | 6, 20 | Build grep for the cookie read; step 20 journey |
| D17, D19–D21 chat | 16 | Live: three messages; draft kept |
| D22, D23 tabs | 11 | Journey |
| D26, D29, D33 media | 21, 22 | Journey |
| D30–D32 stories | 22 | Live like; reply by dry run |
| D34 captions | 15 | Journey |
| D35 create | 18 | Dry run each stage; one live post |
| Cold start, idle, memory, scrolling | 8, 10, 12, 24 | Section 7 protocols |
| D12, D18 | none | Not reproduced; watched in step 24's journey |
| D14 | none | Deferred: needs the account language changed |
| D7 follow, unfollow | 7 | Dry run only: not an allowed live write |

Write actions exercised live: like and unlike (feed, reel, comment, story), save and unsave, comment and reply on the developer's own post, chat messages in a named chat, Android share, one photo post. Never: follow or unfollow, profile edits, deletes, any settings.

---

## 7. Performance

### 7.1 Baseline (applet 0.4.0 on the developer's phone, from the audit)

| Measure | Baseline |
| --- | --- |
| Cold start, 7 runs, from `applet.open` | skeleton median 1085 ms (1028–1214); first post median 3215 ms (2741–4349); stories 3267 ms (2793–4472). Official app: 1.68–1.86 s to a complete Home |
| Screen shown / data | Home return 45–128 ms; Following 134 ms blank, data 3.1–3.7 s; Post 38–74 ms, data about 3.0 s; Comments 105 ms, 2–3 s; Story 81 ms, about 2.3 s, next account 2.4–3 s; Reels 47–92 ms, 1.0 s; Explore 33–109 ms, results 0.5–1 s, keyword grid 2.5–3 s; own profile 46–85 ms, up to 3.8 s; other profile 49–56 ms, header 1.0–2.1 s, grid 1.3–2.2 s; follower lists 65–71 ms, 1.75 s; Inbox 46–86 ms, up to 6.5 s first visit; Chat 28–45 ms, 2.1 s; Notifications 159 ms, 1.7 s; website pages visible after 1.0–1.4 s |
| Scroll frames p50/p90/p95/p99 ms, janky, longest | Home 19/30/36/53, 71.8 %; Home (2) 19/29/32/48, 66.3 %, 83 ms; Reels 21/32/38/65, 83.9 %, 76 ms; Reels (2) 29/40/48/77, 88.0 %, 271 ms; Explore 16/34/101/250, 44.1 %, 434 ms; profile grid 24/69/97/133, 82.0 %, 284 ms |
| Page frames over 50 ms | Home 3 of 134; Explore 16 of 49; profile grid 24 of 97 |
| Writes | feed like 842 ms, unlike 946; save 611, unsave 751; reel like first tap 4–7 s and failed 2 of 2; second tap 921–971; reel save 625; comment like 8.02 s, unsure, no message; comment post 1786 ms then reload; chat send refused 2 of 2 in 142–162 ms |
| Load more | posts: median 1643 ms over 42 calls, worst 4180, last timed out at 10.9 s; reels: 1.7 s, 6.9 s, then 10 s timeouts |
| List ends | Home near 60 posts (183 KB); Reels about 30; comments about 15 of 274; followers about 24; notifications 2 rows |
| Memory | cold Home: app 344 MB PSS, website process 210 MB RSS, others 105 and 58 MB; after about 10 min: app 420 MB PSS, website 381 MB RSS, others 133 and 59 MB, about 1.07 GB RSS in total |
| Processor, share of one core | idle Home 33 + 43 + 44 ≈ 120 %; reel playing ≈ 282 %; idle keyword grid 30/175/42; hung process 100–113 % |
| Bundle | UI 498,506 bytes (161,173 gzip); CSS 53,419 (11,170); page 192,019 (64,088) |

### 7.2 Targets

| Budget | Target (applet only) | With platform item |
| --- | --- | --- |
| Tap to pressed state | next frame | |
| `screen.shown` | ≤ 100 ms every screen, goal 50 | |
| Cold start shell | median ≤ 800 ms | |
| Cold start first post | median ≤ 2.5 s, worst ≤ 3.5 s | S1: ≤ 1.2 s |
| Returning to a tab or previous screen | kept content in the same frame as `screen.shown` | |
| First visit data (post, profile, inbox) | header from known data at once; full data ≤ 2 s median | |
| Records painted after the response | ≤ 0.3 s | |
| Scroll | `scroll.frames` `over50` = 0; p95 ≤ 32 ms; no frame over 100 ms; janky share at most half of the baseline per screen | |
| Like, save (any surface, first tap) | confirmed ≤ 1.2 s; 20 of 20 succeed | |
| Comment like | outcome ≤ 2 s | |
| Message | bubble ≤ 100 ms; confirmed ≤ 1.5 s | |
| Load more | median ≤ 1.2 s; spinner not seen at reading pace | |
| List length | Home 150; Reels 80 or the site's end; comments, people, notifications to the site's end | |
| Idle processor, 30 s on Home | ≤ 15 % of one core in total | |
| Reel playing | ≤ 150 % | |
| Memory after the 10 min journey | total RSS ≤ 900 MB; app PSS ≤ 380 MB | |
| Bundle | first-load UI ≤ 350 KiB raw, page ≤ 100 KiB gzip | |

The janky share counts frames past 16.7 ms, and the baseline p50 is already 19 ms on this phone, so a share near zero is not realistic. The fixed targets are the long-frame ones.

### 7.3 Measurement protocol

Same phone, same build mode (`dev install`), same account, same network, debug log on, phone cool and on charge. Report median and worst, and the count of runs (`verification.md § Performance`, `§ Measuring a change`).

1. **Cold:** swipe Moksha Dev from Recents, wait 30 s, tap the applet. Ten runs. Read `applet.open`, `app.boot`, `screen.shown`, `app.first.data`.
2. **Idle:** Home at the top, 30 s untouched; then a reel playing 30 s. Read processor share per process (`top` filtered to the app's processes) and `dumpsys meminfo computer.nirvana.moksha.dev`.
3. **Journey (about 10 min):** Home scroll 60 posts → post → comments → profile → grid → Reels 20 → like → Search → keyword → Messages → chat → Home. Read `scroll.frames`, `frame.long`, `app.write`, `app.more`, `app.tab`, memory at the end. Scroll frames: `dumpsys gfxinfo computer.nirvana.moksha.dev reset` before each scroll section and `framestats` after.
4. Where the Moksha checkout's bench tool is available to the verifier: `node android/tools/bench.mjs --device $SERIAL --applet instagram --scenario idle|cold|journey --seconds <n>`.
5. Frame counters cannot prove tap latency: use the log's `input` and `screen.shown` times, and screen recordings stepped by frame for motion.
6. Optional, only if the developer allows the official app to be opened on the phone: run protocols 1 and 3 on it for a same-device reference.

### 7.4 Instrumentation (`hacklet.debug` → `app.*`)

| Event | Data |
| --- | --- |
| `app.boot` | `phase` (`script`, `connected`, `shell`, `ready`), `ms` since navigation start |
| `app.first.data` | `feed`, `ms`, `source` (`kept`, `seed`, `net`, `disk`) |
| `app.tab` | `to`, `ms`, `kept` (boolean), `how` (`back`, `push`, `replace`, `select`) |
| `app.open` | `screen`, `ms_shown`, `ms_data`, `seeded` |
| `app.write` | `kind`, `ctx`, `held_ms`, `ms`, `outcome`, `code`, `navigated` |
| `app.more` | `feed`, `ms`, `outcome`, `added`, `total` |
| `app.refresh` | `scope`, `reason` (`pull`, `tab`, `resume`), `age_s`, `ms`, `outcome` |
| `app.recover` | `ctx`, `reason` (`stalled`, `error`), `attempt`, `ms` |
| `app.media` | `kind`, `ms`, `ok`, `retry` |
| `app.sheet` | `id`, `ms` |
| `app.account` | `event` (`known`, `changed`, `switch.start`, `switch.done`, `migrated`), `ms`, `count` |
| `app.stores` | `open`, `watches`, `maps` (sizes), logged every 60 s while the log is on |

No usernames, ids, URLs with ids, text or counts that identify content.

---

## 8. Platform changes that need the developer's permission

Nothing in sections 2 to 7 depends on this section. Each item is a request to the developer, ranked by what the person would gain. None is planned.

1. **Per-account encrypted replay of personalised feeds (S1).**
   - Capability: keep the last Home, story tray, inbox and own profile on disk per verified account, encrypted, with expiry and removal on sign-out or account change.
   - Public contract: a `persist` mode on feeds and feed stores bound to the router's account value, which replays only after the host has matched the stored owner to the live session (or before it, under a rule the developer accepts), plus a change to the kit rule "Keep private or personalized feeds in memory".
   - Gain: cold start from 3215 ms median to first post to about 1.1 s, at or ahead of the official app's 1.68–1.86 s. Inbox first visit from up to 6.5 s to immediate.
   - Applet-only fallback in this plan: shell first, earlier seed, fewer cold starts (step 10). Target 2.5 s.

2. **A cookie profile per context (S2).**
   - Capability: several Instagram sessions at once.
   - Public contract: a manifest field on a context, such as `profile: "<name>"`, and an SDK call to create and remove profiles at run time, each with its own cookie store and its own `account` reader.
   - Gain: account switching in under 100 ms instead of a page load (about 3 s), no password prompts when switching back, and a base for alerts on inactive accounts.
   - Fallback: Instagram's own switcher driven from a native sheet (steps 19, 20).

3. **Recovery of a hung website process (N1).**
   - Capability: the host detects a renderer that stopped answering and restarts that context; the applet can ask for it.
   - Public contract: a context state such as `error: "UNRESPONSIVE"` and `ContextHandle.restart()`.
   - Gain: today only a force-stop recovers, with one process at 100–113 % of a core meanwhile.
   - Fallback: watchdog, Retry by reload, then View website (step 4).

4. **Notifications while the applet is not running, and for inactive accounts (S4).**
   - Capability: background checks or push.
   - Public contract: a scheduled background wake for a context with a time budget, or a declared remote service; with item 2, per profile.
   - Gain: message and activity alerts as in the official app. Today alerts exist only while the applet is open.
   - Fallback: alerts for the active account while running.

5. **Network answers with their request variables (S3).**
   - Capability: `page.net.tap` hands the request's body or variables with the response.
   - Public contract: `NetResponse.request?: { body }`, size-capped.
   - Gain: fewer "not confirmed" writes; comment like today takes 8.02 s and ends unsure.
   - Fallback: DOM evidence with `until` on the control's state (steps 2, 7).

6. **Media blocking that the site does not retry (S5).**
   - Capability: answer blocked media with an empty success instead of a cancel.
   - Public contract: `net.block({ types, urls, respond: "empty" })`.
   - Gain: lower data, memory and processor use from hidden pages (reel playing ≈ 282 % of a core; website process grows from 210 to 381 MB).
   - Fallback: pause hidden autoplay; leave media unblocked.

7. **Haptics.**
   - Capability: a short tick on like, long press, pull-to-refresh threshold and tab re-tap.
   - Public contract: `hacklet.haptics.tick(kind)` as a user action.
   - Gain: feel only; no measured number.
   - Fallback: none; visual feedback only.

8. **Native camera and gallery hand-off for creating (S6), and video.**
   - Capability: capture from the camera into a picked file; larger uploads with progress.
   - Public contract: `files.pick({ capture: true })` and attach progress events.
   - Gain: story and reel creation and camera posts without the website.
   - Fallback: one photo from the picker (step 18); the rest on the website.

9. **Shell chrome control.**
   - Capability: status bar colour per screen, and a menu button position that does not overlap the header.
   - Public contract: `hacklet.shell.setChrome({ statusBar, menu })` or per-route manifest colours.
   - Gain: removes the cream status bar over dark screens (N27) and the overlapped Home controls (N26).
   - Fallback: layout that leaves the corner free (step 23).

**Needs developer decision, not a platform change:** the applet builds against `hacklet` 0.0.3 while the phone's Moksha Dev carries framework 0.0.5. If 0.0.4 or 0.0.5 adds same-document navigation (`navigation: "inPage"`, P3), tap-bound actions or limits this plan checks at run time, raising the dependency would shorten first-visit loads of posts and profiles (about 3 s today). The version is the developer's to change; this plan does not.

---

## 9. Open questions for the developer

1. **Cold start content.** Applet only, Home cannot show a saved feed on a cold start; the plan reaches about 2.5 s to the first post. *Default: accept this and consider platform item 1 separately.*
2. **A separate hidden page for Reels.** It would keep the Reels page alive across tab changes (no reload on return) for about 200 MB more memory on a 3.7 GB phone, and a sixth context. *Default: no; decide after step 11's measurements.*
3. **Test content left on the account.** Verification makes one photo post, a few comments on your own post and messages in one chat. *Default: likes and saves are undone; the post, comments and messages stay and are listed for you to remove; the verifier deletes nothing.* Please name the chat to use.
4. **Create scope.** *Default: one photo natively; several photos, video, stories and reels open Instagram's website.*
5. **Story replies, follow and unfollow.** They send something to another person. *Default: verified by dry run only.*
6. **Per-account settings.** *Default: the notification switch and notification marks are per account; reels and music preferences stay shared across accounts.*
7. **Second account.** Step 20 needs you to sign a second account in yourself. *Default: all earlier steps proceed; step 20 waits.* If no second account is available, switching ships verified only up to the add-account form.
8. **`hacklet` version.** See the note at the end of section 8. *Default: stay on 0.0.3.*
