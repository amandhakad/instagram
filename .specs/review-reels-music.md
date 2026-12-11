# Review: native Reels, gestures and music playlists

- Problem ID: instagram-reels-music
- Problem: Native Reels, gestures and music playlists in the Instagram applet
- Spirit animal: Parrot

Reviewed: the `feat/reels-music` branches of the applet (instagram#9), `nirvanacp/hacklet` (#25) and `nirvanacp/runtime` (#15), each against `origin/develop`. The review read the code only; nothing here was run on a device, and findings that depend on what Instagram's website answers are marked "unverified".

## Summary

The platform change is small and correct in code, but its documents and the Settings screens still describe a limit of three, and nothing tells an older installed host that a five-context applet needs the new one.

The applet has three problems to fix before release:

1. Every write on a reel reports "unknown", and the Reels pager stores "unknown" as done. A like, save or follow that Instagram refused shows as done for the session (findings 1 and 2).
2. The story viewer never moves the page behind to the second account, because it builds the URL from the first account's name (finding 3).
3. Each write and each page of reels moves the primary page with push navigations, so Back from Home walks through reel pages and reopens the pager (finding 4).

The four known issues map to findings 1 (write outcomes), 3 (stories), 5 (comment count and times) and 6 (Create in landscape). The music add flow follows the write rules; it has two low findings (17 and 18). No `.developer` reference, account name or secret was found in the three diffs.

## Applet findings

### 1. Write answers are never matched, so every write is "unknown" (known issue 3)

- Severity: high
- Status: fixed in 2a37548 and 53a6164; like, unlike, save, unsave and a comment confirmed on the phone
- Repo: nirvana-applets/instagram
- Where: `src/page/mutations.ts:41-52`, `src/page/normalize.ts:707-760`
- Problem: `answerOf` accepts an answer only when it names the id of the waiting write. `writeIdOf` reads that id from the answer's data (`media_id`, `target_user_id`, `pk` and similar). Instagram's GraphQL mutation answers usually carry the id only in the request's variables, and `NetResponse` holds `url`, `method`, `status` and `body` only, so the id is not there to read. An answer without an id "confirms nothing" by line 50. The root names in `GRAPHQL_WRITES` are also marked unconfirmed on a device, so an answer under another root name is not seen as a write at all.
- Failure: like, save, follow and comment all end at `WRITE_MS` with "unknown", though Instagram took them.
- Fix:
  1. When an answer from the exact write table names no id, accept it if exactly one write of that action and direction is waiting and it started within `WRITE_MS`. The music write log already works this way (`src/page/music/common.ts:147-149`).
  2. Record the root field names of non-GET GraphQL answers that match no table entry through `debug` (names only, no values), run one like, save, follow and comment on a device, and complete `GRAPHQL_WRITES` from that.
  3. As a second proof, read the control again after the click: the site's own control changing from Like to Unlike on the proven post is the site showing the write.
  4. Platform request: give `net.tap` the request's body or its GraphQL friendly name, so an answer can be matched by the id that was sent.

### 2. The Reels pager stores "unknown" as done

- Severity: high
- Status: fixed in 2a37548
- Repo: nirvana-applets/instagram
- Where: `src/reels/data.ts:106-122` (the `else` branch at 117-120)
- Problem: only "failed" and "dry-run" roll the control back. Every other outcome, "unknown" included, calls `setTaken` and shows the write as done for the session.
- Failure: with finding 1 every write is "unknown". A like that Instagram refused (rate limit, signed out, the reel page showed no `article`) stays red, a double tap does nothing because the state says liked, and the person believes the reel is saved or the account followed.
- Fix: call `setTaken` only for "ok" and "satisfied". For "unknown", keep the shown state without recording it, show a quiet note ("Instagram didn't confirm"), and read the true state from the next answer for that reel. Do not send the write again.

### 3. The story viewer never moves the page to a later account (known issue 1)

- Severity: high
- Status: fixed in e678dc4
- Repo: nirvana-applets/instagram
- Where: `src/stories/viewer.tsx:178-192`, `src/page/start.ts:571-581`
- Problem: `shownUser = reel?.user ?? params.user`. For the second account `reel` is still null, because its media has not arrived, so `shownUser` is the first account's name. `want` becomes the first account's story URL, the page's URL already starts with it, `same` is true and no navigation is sent. The page stays on the first account, so Instagram never answers for the second, and after `SLOW_MS` the viewer offers "Open on Instagram". The reel can only arrive after the move, and the move waits for the reel.
- Second cause, unverified: once the move is sent it is a same-document replace. `seed` reads a story page's embedded JSON once per document (`seeded === doc`), so a same-document move depends on Instagram's client requesting `reels_media` for the new account.
- Fix:
  1. Take the name from the key when the reel is missing: a user key is the lowercased username, so `reel?.user ?? ringOf.get(key)?.user ?? (key === params.key ? params.user : key)`. Compare `here` with the wanted account's path, not with a prefix built from another name.
  2. If no `stories.media` row for the key arrives about 2 s after a same-document move, load the story's page as a full document once (`sameDocument: false`), which makes `seed` read its embedded reel.
  3. Raise `STORY_MEDIA_MAX` (16) to the tray length the viewer follows (40), or the first accounts lose their media while the person swipes on and show a spinner when they turn back.

### 4. Hidden-page moves push history, so Back walks through reel pages

- Severity: high
- Status: fixed in 53a6164; checked on the phone: Back after closing the pager no longer reopens it
- Repo: nirvana-applets/instagram
- Where: `src/reels/session.ts:164-210` (`go`, `ensureReel`, `ensureComments`, `moreReels`), `src/page/reels.ts` (`goReels`), `src/reels/hosts.tsx:20-30`
- Problem: a like, save, follow or comment sends the primary page to `/reel/<code>/` or `/p/<code>/comments/` with a push navigation, and paging sends it back to `/reels/` with another. A session of twenty reels leaves dozens of entries. The hosts step past them only within the 4 s `LEAVE_MS` window after the pager closed.
- Failure: the person closes the pager, reads Home for ten seconds and presses Back. The stack lands on a reel host, the window has passed, and the host opens the pager again. Repeated Back opens it again for each entry.
- Fix: make every hidden-page move a replace navigation (`mode: "replace"`), so the pager owns one history entry. Better, do the writes in a lazy hidden context, which the navigation guide names for this, so the primary page stays on `/reels/` and keeps its list. Replace the 4 s timer with state: record the history index when the pager opened and go back to it on close.

### 5. The comment sheet's count and times never update (known issue 4)

- Severity: medium
- Status: fixed in 53a6164; checked on the phone: the sheet shows the count and a posted comment adds one
- Repo: nirvana-applets/instagram
- Where: `src/comments/sheet.tsx:165` and `:213`, `src/reels/pager.tsx:316`, `src/page/normalize.ts:167` and `:493`
- Problem, count: the title shows `count` only while there are no rows (`count && comments.items.length === 0`), so it disappears when the comments load. The value comes from the pager's kept copy of the reel, which no answer updates after a comment posts, and `commentsOf` reads no count from the comments answer.
- Problem, times: `commentOf` formats the relative time once in the page module (`ago(ms, now)`), and the row shows that string. A row is published again only when Instagram answers again, so "2m" stays "2m". The pending row shows "Just now" until the list holds the comment.
- Fix: read `comment_count` from the comments answer into the feed's value, show it in the title always, and add the comments posted in this sheet. Publish `dateTime` only and format the relative time in the row, with one shared minute tick while the sheet is open. Add one to the reel's shown count when a comment is confirmed.

### 6. Create fails in landscape (known issue 2)

- Severity: medium
- Status: fixed in 37eaad5; portrait Create checked on the phone, landscape not (no way to rotate the test phone)
- Repo: nirvana-applets/instagram
- Where: `src/adapter/pages.ts:156-175`
- Problem: in landscape the website serves its desktop layout. Create is a link in the side bar, which can sit below the fold on a short screen, and the click step does not scroll it into view. The desktop Create also opens a different surface from the one `CREATE_MENU` waits for (`[role="dialog"]:has(svg[aria-label="Post"])`), so the command would time out even when the click lands. Unverified on a device.
- Fix: scroll the proven link into view before the click. Accept the desktop surface in `until` as well (the "Create new post" dialog). If the desktop flow cannot be driven with proof, show the website for Create in landscape, which is the honest fallback.

### 7. Each write costs one or two full page loads

- Severity: medium
- Status: open: needs the lazy write context of finding 4; replace navigation (53a6164) stops the history growth but not the page loads, and coalescing was left out
- Repo: nirvana-applets/instagram
- Where: `src/reels/session.ts:150-210`, `src/page/act.ts:168-190`
- Problem: `ensureReel` loads the reel's page (up to 12 s), the write takes up to 8 s, and the next page of reels loads `/reels/` again. All of it runs through one `serial` queue.
- Failure: three quick likes on three reels queue for most of a minute and paging waits behind them. `act` also needs an `article` with the post's link, which the reel page may not render (unverified), and then every write fails closed.
- Fix: the lazy write context of finding 4. Until then, coalesce the queue so only the last state per reel and action is sent, and let paging run before queued writes.

### 8. The pager dead-ends after a failed page of reels

- Severity: medium
- Status: fixed in bafef8a
- Repo: nirvana-applets/instagram
- Where: `src/reels/pager.tsx:216-234`
- Problem: `failures` and `asking` are refs. After a failed `moreReels` nothing runs the effect again until the index changes, and after three failures it never asks again.
- Failure: on a slow network the last reel rubber-bands with no spinner and no way to try again, until the pager is closed and opened.
- Fix: keep the failure count in state, retry with a backoff, reset it when the index changes, and show an end row with a spinner or "Try again".

### 9. The muted autoplay fallback leaves the sound control wrong

- Severity: medium
- Status: fixed in bafef8a
- Repo: nirvana-applets/instagram
- Where: `src/reels/pager.tsx:385-388`
- Problem: when `play()` is refused with sound, the code sets `element.muted = true` and does not update the `muted` state or `playback.muted`.
- Failure: the reel plays silently while the header says sound is on. The person taps once (now "off", still silent) and again to hear it.
- Fix: pass a callback that sets the shared muted state, so the control shows "Turn sound on" and one tap unmutes.

### 10. No error state for a reel's video, and kept rows grow for the whole session

- Severity: medium
- Status: fixed in bafef8a; the error path was not hit on the phone
- Repo: nirvana-applets/instagram
- Where: `src/reels/pager.tsx:423-428`, `src/reels/data.ts:41-76`
- Problem: the `<video>` has no `onError`. Instagram's media URLs expire, and `kept` holds every row of up to 12 pagers for the session, with `order.includes` scanning the whole list per row.
- Failure: after a long session, swiping back to an early reel shows the poster and a spinner for ever. Memory and merge time grow with every page of reels.
- Fix: on error, show the poster with "Try again" and ask for the reel again. Keep a window of rows around the index (for example 60) and hold the order in a `Set`.

### 11. A comment like is confirmed by the page's heart only, through an `nth-child` path

- Severity: medium
- Status: partly fixed in 2a37548 (a one-time attribute, clicked strictly); open: the comment-like GraphQL root was not seen on the phone, so the label change still confirms
- Repo: nirvana-applets/instagram
- Where: `src/page/reels.ts:187-195` (`cssPath`), `:245-265` (`likeComment`), `src/comments/sheet.tsx:150-161`
- Problem: the write rule asks for confirmation by the site. `likeComment` clicks a target built as an `nth-child` path and reports done when the heart's label changes, which Instagram does optimistically before its answer. If the list renders between building the path and the click, the path names another comment's heart.
- Failure: a like lands on the neighbouring comment, or shows as done after Instagram refused it.
- Fix: mark the proven heart with a one-time attribute and click that attribute with `strict: true`, as `act` and the music commands do. Wait for the comment-like answer (through the fix of finding 1) and treat the label change as the fallback.

### 12. A story reply is confirmed by its box emptying

- Severity: medium
- Status: fixed in 2a37548
- Repo: nirvana-applets/instagram
- Where: `src/stories/page.ts:69-86`
- Problem: `until` is "the reply box is empty". The website clears the box when it sends, before its answer, and a failed send looks the same.
- Failure: a reply that Instagram refused shows as sent.
- Fix: wait for the site's answer to the reply, or for its "Sent" notice, and report "unknown" when neither comes. Never send again.

### 13. Unfollow from a reel is one tap with no confirmation

- Severity: low
- Status: fixed in bafef8a; follow, then unfollow through the sheet, checked on the phone and on the website
- Repo: nirvana-applets/instagram
- Where: `src/reels/pager.tsx:481`
- Problem: the follow button toggles, so a tap on "Following" unfollows at once. For a private account this loses access. The button also has no `aria-label` beyond its text.
- Fix: from the pager only follow; unfollow through a confirm sheet, as Instagram's app does.

### 14. A settle timer outlives the pager, and a reorder resets a drag

- Severity: low
- Status: fixed in bafef8a
- Repo: nirvana-applets/instagram
- Where: `src/reels/pager.tsx:110` and `:114`, `src/reels/data.ts:66-73`
- Problem: `setTimeout(finish, ms + 80)` is never cleared, so it can run after unmount. `paint(0)` runs on every index change, and the index changes when a seed row is put first (`order.unshift`) while a finger is down.
- Fix: keep the timer in a ref and clear it on unmount. Skip `paint(0)` while a drag is in progress, and keep the shown reel by code when rows are inserted before it.

### 15. The Reels page code parses every answer twice

- Severity: low
- Status: partly fixed in bafef8a (answers counted per source key); open: the second tap and the unpruned handles stay, routing the parse through `start.ts` is a larger change
- Repo: nirvana-applets/instagram
- Where: `src/page/reels.ts:84`, `:98`, `:158-169`
- Problem: `startReels` adds a second `page.net.tap` on the same patterns as `start.ts`, so every large answer is parsed twice on the page's main thread. `handles` is never pruned. `answers` counts rows for any key, so `reels.more` can finish on another source's answer.
- Fix: route the parsed JSON from the one tap in `start.ts`. Count answers per key and let `until` watch the key it asked for.

### 16. A second finger on a video starts a pinch of a blank copy

- Severity: low
- Status: partly fixed in 37eaad5 (pinch on pictures only); open: `touch-action` is fixed when the first touch starts, so changing it at the second finger would not help
- Repo: nirvana-applets/instagram
- Where: `src/gestures/pinch.ts:36`, `src/gestures/media.tsx:90-106`
- Problem: the pinch draws `picture.cloneNode(true)`. A cloned `<video>` starts unloaded, so the zoomed copy shows the poster or black while the real video is hidden. With `touch-action: pan-y`, a vertical pan that began before the second finger cancels the first pointer, and the pinch does not start. Unverified on a device.
- Fix: for a video, draw its current frame to a canvas for the copy, or pinch pictures only. Use `touch-action: none` on the picture once a second pointer is down.

### 17. A stale or unrelated answer can confirm a music add

- Severity: low
- Status: fixed in 2a37548
- Repo: nirvana-applets/instagram
- Where: `src/page/music/common.ts:147-156`, `src/page/music/spotify.ts:138-140`
- Problem: any playlist change answer confirms the one waiting add within `EXPECT_MS` (20 s), which is longer than `ADD_MS` (9 s). An add that timed out as "unknown" still waits for 11 s more, and a later answer is logged against it after the person was told it was not confirmed.
- Fix: stop a write from waiting when its command ends, and match the playlist id in the `changes` URL against the chosen playlist where the menu gives it.

### 18. "Couldn't tap" offers Retry though the tap may have landed

- Severity: low
- Status: fixed in 2a37548
- Repo: nirvana-applets/instagram
- Where: `src/data/music.ts:333`
- Problem: a failed step with any code other than `DEADLINE` becomes "failed", which enables Retry. A trusted click can be delivered and still report an error after it.
- Fix: return "failed" only for codes that prove no click was sent (target not found, not visible); otherwise "unknown".

### 19. Two eager contexts keep the check's new warning on every build

- Severity: low
- Status: open: decision-0017 leaves the start of `explore` and `direct` to their owner, so the warning stays
- Repo: nirvana-applets/instagram
- Where: `applet.json` (contexts `explore` and `direct`)
- Problem: the applet declares five contexts and starts three at launch. The new check warns on every build, and each eager context costs memory on a phone.
- Fix: make `explore` and `direct` lazy and prepare them on first use, or record in a decision why they start at launch.

### 20. The page agent now runs on sign-in pages

- Severity: low
- Status: fixed in 37eaad5 and noted in decision-0017; no test added, as this pass changes no tests
- Repo: nirvana-applets/instagram
- Where: `applet.json` (origins), `src/page.ts:104-110`
- Problem: the origins add the Google and Spotify sign-in hosts, so the page module is injected there. `start` does nothing on them today, but every reader and command is registered, and a later change could read a sign-in form by accident.
- Fix: return early for those origins before registering anything, with a test that names them, and state it in decision 0017.

## Platform

### P1. The limits table still says three contexts

- Severity: medium
- Repo: nirvanacp/hacklet
- Where: `factory/applets/guides/sdk-reference.md:503`
- Problem: `| Contexts per applet | | 3 |` stayed, while the manifest row above it was updated. A builder reading the limits table still plans for three.
- Fix: "No limit; check warns above 3".

### P2. Settings still model a maximum of three

- Severity: medium
- Repo: nirvanacp/runtime
- Where: `android/app/src/main/java/hacklet/nirvana/computer/settings/data/Models.java:97`, `settings/screens/AppletPage.java:300`, `:306`, `:329-330`, `settings/data/DemoData.java:394`
- Problem: `contextsMax = 3` drives "Contexts · N of 3", the "Free slot" rows and a meter of `N / 3`.
- Failure: the Instagram applet shows "5 of 3" and a meter past its end.
- Fix: remove `contextsMax`; show the count, and started against declared for lazy contexts.

### P3. The README keeps one "up to three"

- Severity: low
- Repo: nirvanacp/runtime
- Where: `README.md:332`
- Fix: "one or more website contexts per applet".

### P4. Nothing tells an older host that a bundle needs the new one

- Severity: medium
- Repo: nirvanacp/hacklet and nirvanacp/runtime
- Where: `packages/hacklet/src/contracts/manifest.ts`, `crates/contracts/src/lib.rs`, `crates/host/src/imports.rs:105`
- Problem: the manifest schema and protocol numbers did not move. An installed host from before this change rejects a bundle of more than three contexts with "manifest.contexts must have 1 to 3 entries", not with `APPLET_INCOMPATIBLE`, so the person is not told to update the app. Removing the exported `MAX_CONTEXTS` is also a breaking change for any code that imports it.
- Failure: instagram#9 released before the app update fails to import with a message about the bundle.
- Fix: a decision for the developer, since versions are theirs: either raise the number that makes old hosts answer "update Hacklet", or release the runtime first and state the minimum host in the applet's release. Say in instagram#9 that it needs runtime#15. Keep `MAX_CONTEXTS` as a deprecated export for one release if anything outside the repository imports it.

### P5. The new warning has no test

- Severity: low
- Repo: nirvanacp/hacklet
- Where: `tools/applet/check.mjs:121-135`
- Problem: no test covers `contextWarnings` or a manifest of four or more contexts, in the TypeScript contracts or in the Rust host. The Rust side now checks only that the list is not empty.
- Fix: one test per side: four contexts are accepted, the check warns and names the eager ones, three do not warn.

### P6. Per-applet host limits were sized for three contexts

- Severity: low
- Repo: nirvanacp/runtime
- Problem: unverified. Quotas that are per applet (watches, pending requests) and the "eager contexts start one after another" start-up were set when three was the maximum. With no limit, an applet of many eager contexts lengthens its start and shares the same quotas.
- Fix: confirm the quotas with five contexts on a device, and consider a hard ceiling on eager contexts even without one on the total.
