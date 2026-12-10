# Interactions

A control in the UI performs a real action on the website, in the applet's own data, or opens the website for the user. It never only looks like it did.

## Choose where the action happens

| Action | Implement it as |
| --- | --- |
| A toggle the page exposes as a button or link (vote, follow, bookmark, like) | A write: a page module command that proves the target and sets the wanted state, driven by the data layer's queue ([Writes](#writes)) |
| A search or filter that is a website URL | `navigate({ url })` to the results URL |
| Loading the next page of a list | A command that clicks the site's "more" link or scrolls, so the site loads the next page and the tap copies it ([Loading more](#loading-more)) |
| Sign-in, sign-up, password, payment, account settings, CAPTCHA or other challenge | The website: `requiresAccount` on the route, or View website from an explicit control |
| Writing a post, comment or message | The website by default. When the user asks for a composer, rebuild it in the applet: its fields, attachments through `attachFiles`, and a click on the site's Post button with evidence ([recipe](website-features.md#post-with-photos-or-video)). |
| Applet data (categories, notes, saved lists) | `useRecords` or the applet's service |
| Attaching a photo, video or file to a post, message or profile | `genesis.files.pick` from a tap in the UI, then `attachFiles` on the website's file input ([recipe](website-features.md#post-with-photos-or-video)) |
| Saving an image, video or file | `genesis.downloads.save` with the media URL, or `allow("download")` and a trusted click on the site's button ([recipe](website-features.md#save-an-image-or-video)) |
| Sharing a post or page | `genesis.share` with the page's canonical URL ([recipe](website-features.md#share)) |
| Opening a link in another app | `genesis.links.openExternal`, or `allow("handoff")` and a trusted click ([recipe](website-features.md#open-in-another-app)) |
| Playing a video | With a file URL in the record, the applet's own player ([video in a feed](#video-in-a-feed)); otherwise `allow("fullscreen")` and a trusted click on the site's player ([recipe](website-features.md#play-a-video-fullscreen)) |
| A "Sign in with ..." button on an applet screen | `allow("window")` and a trusted click; the window shows in a sheet over the applet ([recipe](website-features.md#sign-in-with-another-provider)) |
| A website `confirm`, `alert`, `prompt` or leave question | Nothing: Genesis shows it over the applet ([Website dialogs](#website-dialogs)) |
| Using the location | `allow("location")` and a trusted click on the site's control ([recipe](website-features.md#location)) |
| Recording with the camera or microphone | The website, from an explicit control such as "Record in *website*" |

Applet code never fills credentials, never solves challenges, and never submits anything the user did not explicitly request in that moment. The page agent refuses to `fill`, `type` or `press` into password, one-time code and card fields with `PROTECTED_FIELD`. During development checks you sign in to test accounts yourself on the website's own form, as the [test accounts skill](../skills/genesis-test-accounts/SKILL.md) describes; that never becomes applet behavior.

## Website features

Files, downloads, sharing, links to other apps, fullscreen, windows, location prompts and dialogs stay in the applet. A hidden page cannot show them, so the applet UI either asks Genesis itself from the user's tap ([User actions](#user-actions)) or lets the hidden page use the feature once ([One-time grants](#one-time-grants)). [Website features](website-features.md) has a recipe for each. Read it before you show the website for any of them.

Only these need the revealed website:

- Camera and microphone. Their prompts appear only on the revealed website, after the user allows them in Genesis and in Android. Covering the website reloads a page that was using them, which stops them.
- Server sign-in prompts and client certificates.
- Sign-in forms, protected fields, payments and challenges, as the table above says.

On the revealed website these features work as in a browser. Downloads carry the website's sign-in, and the second download from one page asks the user first. `data:` downloads are saved, and so are `blob:` downloads on the manifest's origins, where the page agent reads them; other `blob:` downloads are not. Windows open in a sheet, and `mailto:` and app links open their apps from a tap.

When the running Genesis lacks the flag a recipe needs (`limits.userActions`, `limits.grants`, or `limits.trustedInput`), show the website instead, from an explicit control such as "Download in *website*" that calls `viewWebsite()` from `useRouter`.

## One-time grants

`context.allow(grant)` lets a hidden page use one of these features once, within 5 seconds: `fullscreen`, `download`, `window`, `handoff` (a link that opens another app) or `location`. It is a user action, so call it straight from the handler of a tap on the applet control that asks for the feature, then drive the page to it, usually with a trusted click:

```tsx
<button onClick={async () => {
  await video.allow("fullscreen");
  await video.click(css("button.fullscreen"), { input: "trusted" });
}}>Full screen</button>
```

- Fullscreen shows over the applet while the context stays hidden; Back or the page's own exit returns to the applet. A window opens in a sheet over the applet, under the website bar; closing it returns to the applet. A download goes to Downloads, and the location prompt shows over the applet.
- A grant ends when the page uses it, after 5 seconds, and when the page navigates, the context is revealed or covered, or a window opens. A new grant replaces an unused one. `onGrantEnded` and `useGrant` report the end, with `used`.
- A revealed context needs no grant: `allow` resolves with `expiresInMs: 0`.
- Ask only for the feature the user's control names, never ahead of time. Without a fresh tap `allow` rejects with `USER_ACTION_REQUIRED`; it needs `limits.grants`.

## User actions

Picking files, saving to Downloads, sharing, opening another app and turning notifications on are things only the user starts. Call `genesis.files.pick`, `downloads.save`, `share`, `links.openExternal` or `notifications.enable` straight from the handler of a tap on the applet UI: each runs only within 3 seconds of that tap, once per tap, and otherwise rejects with `USER_ACTION_REQUIRED`. Do not call them after a slow await, from a timer or from a page event; when one rejects that way, ask the user to tap again. An `<input type="file">` in the applet UI opens no picker. Show picked files with their `previewUrl` and give them to the website with `attachFiles`; keep the ids in memory only, as `useFilePicker` does, and never store them. One tap starts one user action: never chain two in one handler ([user tap actions](rules.md#user-tap-actions)). See [User actions](sdk-reference.md#user-actions), and [website features](website-features.md) for a recipe per feature.

## Website dialogs

A website can ask with `confirm`, `alert`, `prompt` or a "leave this page?" question, often before it deletes, discards or leaves something. In a hidden context Genesis shows it at once as its own dialog over the applet, titled with the site's origin and with its exact text, and the website stays hidden. The user answers it there and the page continues. The applet renders nothing for it and never answers, suppresses or replaces a dialog in code ([website dialogs rule](rules.md#website-dialogs)). See [Website dialogs](sdk-reference.md#website-dialogs).

## Writes

A write changes the person's account. It runs as a page module command that clicks the website's own control, so the site sends its own request with its own tokens; the applet never sends one. The command proves the target, fails closed, offers a dry run and confirms by the site's tapped response, as [page modules](page-modules.md#writes) describes. The screen's side:

- **Show it at once.** The tap sets an overlay in the data layer's entity table, and every row that shows the record draws the new state within a frame, with counts moved by one ([patterns](patterns.md#the-entity-table)). Animate the control the person touched.
- **Queue it.** The data layer runs writes one at a time, in tap order. A second tap on the same control before its write starts replaces it.
- **Settle it by the response.** `ok`: keep the overlay until a fresh copy of the record agrees. `failed`: roll the overlay back and say the action did not go through ("Couldn't like this post. Try again."). `unknown`: keep the overlay, roll nothing back, and offer to check on the website. Never retry on your own.
- **Run it where the target is.** In the context whose page shows the target, or in a lazy context sent to the target's own page ([navigation](navigation.md#lazy-contexts)). The person never sees that context.
- **Keep the screen usable.** Other rows, scrolling and navigation work while a write runs, and leaving the screen does not cancel it.

Verify a write with a dry run before any real click, and on a throwaway account only ([verification](verification.md#writes)).

## Commands describe the desired state

A command is a function in the page module. It receives the page as it is now and the caller's args, and returns one of three things: `{ satisfied: true }` when the page already shows the wanted state, the steps that get there with the evidence that they did, or a plain JSON value:

```ts
// page module
import { definePageModule, type CommandSteps } from "@nirvanacp/sdk/page";

function setVoted(doc: Document, args: unknown): CommandSteps | { satisfied: true } {
  const { id, voted } = (args ?? {}) as { id?: unknown; voted?: unknown };
  if (typeof id !== "string" || typeof voted !== "boolean") throw new Error("setVoted needs { id, voted: boolean }");
  const shows = (d: Document) => d.querySelector(`[id="un_${id}"]`) !== null;
  if (shows(doc) === voted) return { satisfied: true };
  const link = `[id="${voted ? "up" : "un"}_${id}"]`;
  if (!doc.querySelector(link)) throw new Error(voted ? "This item cannot be upvoted here" : "This vote cannot be undone here");
  return { steps: [{ op: "click", target: { css: link } }], until: d => shows(d) === voted };
}

export default definePageModule({
  commands: {
    setVoted: ({ document }, args) => setVoted(document, args),
  },
});
```

```tsx
// UI
const setVoted = useCommand<{ id: string; voted: boolean }>("setVoted");
const result = await setVoted({ id: story.id, voted: !story.voted });
if (result.outcome !== "observed") setNotice("The vote didn't go through. Try again.");
```

This example shows a command's shape. A write on an account also proves its target by the site's ids, takes `dryRun`, and confirms by the site's tapped response rather than the markup ([Writes](#writes)); the data layer calls it, not the screen.

- Name commands after the state they set (`setVoted`, `setFollowing`) and pass the wanted value, not "toggle". A repeated call then does nothing harmful, and `{ satisfied: true }` resolves at once as `observed` with `noop: true`.
- Pass the record's id in the args, and let the command find and prove the element in the page as it is when the command runs. Feed records have no element, so `record(watchId, key)` locators work only with DOM list watches.
- Use the site's own controls, which carry the site's tokens. Never read tokens into records or build requests yourself.
- Keep the function synchronous and free of side effects. A throw, a returned promise or invalid steps fail with `INVALID_STEPS` and the message, so throw with a sentence the screen can show.
- A command that returns a JSON value answers `observed` with that `value`.

[Page modules](page-modules.md) covers commands and readers in full.

## Page operations

Steps are page operations, written as `{ op, ...args }`. The same operations are methods of a context handle (`genesis.context(id).click(target)`), steps of `run`, and steps a command returns. Targets are locators: a CSS selector, a role and name, or text, narrowed with `within`, `nth` or `frame`, as [page control](page-control.md) describes.

| Operation | Effect |
| --- | --- |
| `click` | Clicks the target. `gesture` is `click` (default), `tap` or `mouse`; `count: 2` double-clicks. |
| `longPress` | Presses and holds the target for `ms`. |
| `hover`, `unhover` | Moves the pointer over the target, or away. |
| `focus`, `blur` | Moves focus to the target, or away from it. |
| `fill` | Sets an `input` or `textarea` to `value`, firing `input` and `change`. Any other element answers `NOT_ACTIONABLE` with `not-a-text-field`; use `type` for a rich text editor. |
| `type` | Types `text` into the target key by key. |
| `press` | Presses `key` with optional `modifiers`, on `target` or on the focused element. |
| `select` | Chooses options of a `select` by `values` or `labels`. |
| `check` | Sets a checkbox or radio to `checked`. |
| `scroll` | Scrolls `target`, or the page, to `"start"`, `"end"`, `"intoView"`, `{ x, y }` or `{ by: { x, y } }`. |
| `submit` | Submits the form that is or contains the target. Target the form, or its submit button to use that button. Last step only. |
| `attachFiles` | Gives picked `files` to the target: a file input (default), or a drop zone or editor with `via: "drop"` or `"paste"`. |
| `wait` | Waits up to `timeoutMs` for an element state, a URL guard or a truthy read. |
| `navigate` | Loads `url` in the context. Last step only. |

Each input waits up to its `timeoutMs` (default 0) for the target to exist and be actionable, unless `force` skips that check. Steps run in order inside the page, with no round trip between them. A run has a deadline of `deadlineMs`, or the call's time limit, 15 seconds by default; running out fails with `DEADLINE` and reports `completedSteps`. Inputs in one context run one at a time, in the order they arrive.

### Trusted input

By default the page agent dispatches DOM events, which the page sees as synthetic. `input: "trusted"` asks the shell to send real Android input to the hidden page instead: the events are trusted, CSS `:hover` applies, and a tap or key gives the page user activation. Only `click` (as one touch tap), `hover`, `unhover`, `type` and `press` take it. It needs `limits.trustedInput`; where that is off, and in a context whose website is revealed, the input fails with `INPUT_UNAVAILABLE`. A trusted tap, key or text is accepted only from a call whose operation is `click`, `longPress`, `fill`, `type`, `press`, `select`, `check`, `submit`, `attachFiles`, `run` or `invoke`; from any other call it fails with `INPUT_UNAVAILABLE`. Trusted hover works from any call. One call sends trusted input at most 64 times, hover included, and the next one fails with `INPUT_UNAVAILABLE`. Use it only when the site ignores synthetic events.

## Evidence: `until`

`until` is the evidence that the input worked: an element reaching a state (`{ target, state: "visible" }`, `"hidden"`, `"attached"` or `"detached"`), or a read whose value is truthy (`{ read }`). In a page module it may also be a function of the document that returns `true`. After the steps, the page agent waits for it within the deadline, and delivers the watches' new records before the result. If it never holds, the outcome is `unknown` with code `DEADLINE`: the click happened, but the page did not show the result, so the input may or may not have taken effect. Without `until`, an input is `observed` once its steps finish.

Write `until` from what the user would check: the new button state, the new item in the list, a changed count.

## Inputs that leave the page, and `expect`

An input that ends in `navigate` or `submit`, that sets `navigates: true` because its click loads another page, or that passes `expect`, ends on another page. A click that unloads the page partway through is handled the same way. The client waits up to 15 seconds for the destination and judges it against `expect`, which takes URL guards and an optional read:

```tsx
const submit = useCommand("submit");
const loadMore = useCommand("loadMore");

void submit(undefined, { navigates: true, expect: { url: [{ pattern: "/item", query: ["id"] }, { pattern: "/newest" }], notUrl: [{ pattern: "/r" }] } });
void loadMore(undefined, { expect: { url: [{ pattern: "/news" }] } });
```

| Destination | Outcome |
| --- | --- |
| A URL in `expect.notUrl`, such as the form shown again with the site's error | `failed`, code `REJECTED` |
| A URL in `expect.url` (any URL when it is unset) whose `expect.read`, when given, is truthy | `observed` |
| Any other URL, a falsy read, or a call without `expect` | `unknown` |
| No destination within the deadline | `unknown`, code `DEADLINE` |

After `REJECTED`, the destination is the same form with the site's message; read it with a watch and show it. After `unknown`, tell the user to check the website, and do not offer to submit again until they have looked. A destination that needs an account is not judged specially: write its URL into `notUrl` when the site has a sign-in page of its own, and let the router show it.

## Outcomes

Every input and command returns a promise that never rejects. Handle each outcome:

| Outcome | Meaning | Show |
| --- | --- | --- |
| `observed` | The page shows the result. | The new state, from the watches. |
| `failed` | The input did not take effect: `TARGET_NOT_FOUND`, `NOT_FOUND`, `NOT_ACTIONABLE`, `AMBIGUOUS_TARGET`, `PROTECTED_FIELD`, `INVALID_STEPS`, `INVALID_ARGUMENT`, `NOT_READY`, `INPUT_UNAVAILABLE`, `REJECTED`, or `DEADLINE` before any step had an effect. | The previous state and what went wrong. |
| `unknown` | It may have taken effect: `DEADLINE` waiting for evidence or a destination, or when the client stopped waiting for an answer that never arrived; an error after a step had an effect; a destination outside `expect`; the account changed (`CONTEXT_REPLACED`); or the applet was retired (`RETIRED`). | That the outcome is uncertain, and a way to check the website. |
| `cancelled` | The input was stopped before it reached the page, by `cancel()` on the context. | The previous state. |

Identical pending calls share one promise, so a double tap runs once. `partial: true` with `completedSteps` says how far a multi-step input got.

## Optimistic display

A write's requested state lives in one place: the data layer's overlay over the record ([Writes](#writes)). Every screen that shows the record reads it from there, so a like on the timeline shows on the thread too. The overlay is display state only: never write the requested value into a feed, applet storage or a servelet, and do not keep a second optimistic copy in component state that can disagree with it.

For an input that is not a write, such as a navigating click, `usePending` lists inputs that have not settled; a command shows up as op `invoke` with its name in `args.command`.

## No retries

Genesis never retries an input, and the applet should not either. A retry after `unknown` can vote twice or post twice. The data layer's queue runs each write once. After `failed`, let the user try again with the control. Desired-state commands make the user's second tap safe: if the first one took effect, the second is `satisfied`.

Inputs follow the user's pace: one tap, one write (see [User-paced writes](rules.md#user-paced-writes)). Each context takes `limits.inputBurst` input calls at once and then one more each `limits.inputRefillMs`; reads, watches, waits, scrolling, focus and hover are free. An input over the budget is `failed` with `RATE_LIMITED`, and nothing reached the page. Show it like any failure and let the user tap again; never queue or retry it on a timer.

## Loading more

```ts
import type { CommandSteps } from "@nirvanacp/sdk/page";

const lastKey = (doc: Document) => doc.querySelector("article:last-of-type")?.id ?? null;

function loadMore(doc: Document): CommandSteps {
  const before = lastKey(doc);
  return { steps: [{ op: "scroll", to: "end" }], until: d => lastKey(d) !== before, deadlineMs: 10_000 };
}
```

A site with a "more" link loads the next page with a navigating click and `expect`. An infinite-scroll site scrolls to the end, so it requests the next page itself; the tap copies the response and the module publishes it with `replace: false`, which appends to the feed. Write `until` from the feed growing or the last item changing. Run it when the list's end comes near, once at a time, and stop when the feed is `complete`.

## Controls

Every element that looks interactive does something: a menu icon opens a real menu, an image opens that image, a quoted post opens the quote, a username opens the profile. Do not invent destinations from appearance; use the URLs the page module read. Mark controls that open the website with the [website cue](defaults.md). Label icon buttons with what they do and their current state ("Upvote", "Remove upvote"). The whole row opens its item: padding and gaps between controls are not dead zones.

Pull to refresh and the Refresh control reload the current page with `useRouter().reload()`, so the site fetches again and the tap copies its answer. The screen keeps showing the last copy, marked `stale`, until the module publishes; show the outcome then. `reload(contextId)` reloads another context, for example an account context after the app resumes.

### Video in a feed

The default for a row whose video record carries a file the applet can play:

| Tap | Result |
| --- | --- |
| The play button, a round badge in the centre of the video with a 48 dp target | Plays in the row, muted, with a sound button |
| Anywhere else on the video | Opens the full-screen player, an applet screen presented as `viewer` |
| Anywhere else on the row, except its links and controls | Opens the item |

- One video plays at a time. It pauses when less than half of it shows, when its screen is covered (`useScreenActive()`) and when the website shows, and does not resume by itself. Only looping clips without sound (GIFs) play by themselves.
- A tap on a playing video opens the player at the same position; Back returns to the row, paused where the player stopped.
- A video in a grid tile opens the player; a quoted card opens its item.
- A video without a playable file opens its item at once, and the site's player starts from there ([website features](website-features.md#play-a-video-fullscreen)). A row never awaits the page to play.

## Interaction inventory

List every control on each screen in `.specs/current.md`: what it does, where it happens (write, command, input, navigation, website or applet data), its optimistic, failure and unknown behavior, and whether it was exercised on the device: with a dry run for writes on a real account, and for real only on a throwaway account. Opening a form proves the form opens; it does not prove submission.
