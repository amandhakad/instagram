# Interactions

Everything an applet does to a website lives here: writes, commands, page input, the evidence that an input worked, user actions, grants and website features. A control performs the action its label names, on the website, in the applet's own data, or by showing the website. It never only looks like it did. What a control looks like and how it answers a tap is [native feel](native-feel.md#controls-and-feedback); how the applet reads the site is [page modules](page-modules.md).

## Choose where the action happens

| Action | Implement it as |
| --- | --- |
| A toggle the page exposes as a control (vote, follow, bookmark, like) | A [write](#writes) |
| A search or filter that is a website URL | `navigate({ url })` to the results URL |
| The next page of a list | One bounded [load-more](#loading-more) step per call |
| Sign-in, sign-up, password, payment, account settings, CAPTCHA or other challenge | The website: `requiresAccount` on the route, or View website from an explicit control ([what stays on the website](#what-stays-on-the-website)) |
| Writing a post, comment or message | The website by default. When the user asks for a composer, rebuild it in the applet ([post with photos or video](#post-with-photos-or-video)) |
| Applet data (categories, notes, saved lists) | `useRecords` or the applet's service ([services and data](services-and-data.md)) |
| Attaching, saving, sharing, opening another app, fullscreen, sign-in windows, location, notifications | The applet, through a [website feature](#website-features) |
| A website `alert`, `confirm`, `prompt` or leave question | Nothing: Genesis shows it ([website dialogs](#website-dialogs)) |
| Camera or microphone | The website, from an explicit control such as "Record in *website*" |

- Applet code never fills credentials, never solves challenges and never submits anything the user did not ask for in that moment.
- During development you sign in to test accounts yourself on the website's own form ([test accounts skill](../skills/genesis-test-accounts/SKILL.md)). That never becomes applet behavior.
- List every control of each screen in `.specs/current.md`: what it does, where it happens (write, command, input, navigation, website or applet data), its optimistic, failed and unknown behavior, and how it was exercised on the device ([verification](verification.md#writes)).

## Writes

A write changes the person's account: a like, a vote, a follow, a post. Every write takes one path:

1. The tap sets an optimistic overlay in the data layer. Every row that shows the record draws the new state within a frame.
2. The data layer queues the write with its own write id. It runs one write at a time, in tap order.
3. The page module command proves its target, then clicks the site's own control. The site sends its own request with its own tokens; the applet never sends one.
4. The site's tapped response, or the command's evidence, settles the write: `ok`, `failed` or `unknown`.

Rules:

- **A tap never waits on the hidden page.** Feedback comes from the overlay, not from the command ([opening a screen](navigation.md#opening-a-screen)).
- **A dry run clicks nothing.** With `dryRun: true` the command proves the target and reports what it would click and the state the page shows.
- **A write runs once.** A second tap on the same control before its write starts replaces it, so only the last state is written. A write that started is never sent again.
- **No automatic retries.** The data layer never retries a write and never sends one from a timer. After `failed`, the user may tap again.
- **`unknown` is never success.** An outcome the site did not confirm is `unknown`: keep the overlay, roll nothing back, and offer to check on the website.
- **Run it where the target is**: in the context whose page shows the target, or in a lazy context sent to the target's own page ([lazy contexts](navigation.md#lazy-contexts)). The person never sees that context.
- **Keep the screen usable.** Other rows, scrolling and navigation work while a write runs. Leaving the screen does not cancel it.

Verify every write with a dry run before any real click, and click for real only on a throwaway account ([verification](verification.md#writes)).

### The page module command

A write command follows four rules:

1. **Prove the target.** Click only when exactly one element proves, by the site's own ids or permalinks, that it is the thing the person tapped, and the click's selector resolves to that element alone. A selector that also reaches a quoted copy of the post, or two candidates, is a refusal.
2. **Fail closed.** When any proof fails, return a report that says why and click nothing. The data layer may try another page that shows the target, never a guess.
3. **Offer a dry run.** The report holds ids, selectors, counts and states, never page text.
4. **Confirm by the response.** After the click, wait for the site's own response to the write, copied by a tap. Changed markup is weak evidence: a site may draw the new state at once and roll it back when its server refuses.

```ts
import { definePageModule, feed, type CommandContext, type CommandSteps } from "@nirvanacp/sdk/page";

interface LikeArgs { id?: unknown; on?: unknown; writeId?: unknown; dryRun?: unknown }
type Status = "would-click" | "satisfied" | "not-found" | "ambiguous" | "no-control" | "bad-args";

let started: { writeId: string; id: string } | null = null; // the write the last click started
let answer: { writeId: string; ok: boolean } | null = null; // the site's answer to it
const POST = (id: string) => `article[data-post-id="${id}"]`;

function like({ document }: CommandContext<LikeArgs>, args: LikeArgs) {
  const dryRun = args?.dryRun === true;
  const report = (status: Status) => ({ status, dryRun });
  const id = typeof args?.id === "string" && /^\d{1,25}$/.test(args.id) ? args.id : null;
  const writeId = typeof args?.writeId === "string" ? args.writeId : null;
  if (id === null || writeId === null || typeof args?.on !== "boolean") return report("bad-args");
  const posts = document.querySelectorAll(POST(id)).length;
  if (posts !== 1) return report(posts === 0 ? "not-found" : "ambiguous");
  const control = `${POST(id)} [data-action="${args.on ? "like" : "unlike"}"]`;
  if (document.querySelectorAll(`${POST(id)} [data-action="${args.on ? "unlike" : "like"}"]`).length === 1) {
    return dryRun ? report("satisfied") : { satisfied: true };
  }
  if (document.querySelectorAll(control).length !== 1) return report("no-control");
  if (dryRun) return report("would-click");
  started = { writeId, id };
  return { steps: [{ op: "click", target: { css: control, strict: true } }], until: () => answer?.writeId === writeId, deadlineMs: 8000 } satisfies CommandSteps;
}

export default definePageModule({
  readers: { mutations: feed({ max: 20 }) },
  commands: { like, likeResult: () => answer },
  start(page) {
    page.net.tap(["/api/like", "/api/unlike"], response => {
      if (!started || new URL(response.url).searchParams.get("id") !== started.id) return;
      answer = { writeId: started.writeId, ok: response.status === 200 };
      page.feed("mutations").publish([{ key: answer.writeId, value: answer }], { replace: false });
    });
  },
});
```

- `likeResult` reads the answer back after the click. The `mutations` feed keeps the last 20 answers, merged with `replace: false`, so the data layer and a debug screen see every one.
- The command takes the wanted state (`on`), never "toggle", so a repeated call is harmless.

### The write queue

The queue, the overlay and the outcomes live in the applet's own `src/data/actions.ts`; none of them is an SDK export. The overlay sits over the entity table ([entities](services-and-data.md#entities)):

| Event | Overlay |
| --- | --- |
| Tap | Set at once (`liked: true`); every row that shows the record draws it, with counts moved by one from the stored state |
| A copy of the record arrives while the write runs | The stored record updates; the overlay stays |
| `ok`: the site's response succeeded | Stays until a fresh copy of the record agrees, then drops |
| `failed`: the command refused, nothing reached the page, or the response failed | Rolls back. Say the action did not go through ("Couldn't like this post. Try again.") |
| `unknown`: the click ran and no answer came within the deadline | Stays. Offer "Check on the website" |

The queue sends each write with `invoke("like", { id, on, writeId })` on the context that shows the post, and settles it from the result:

| `invoke` result | Write |
| --- | --- |
| `observed` with `noop: true` | `ok`: the page already showed the wanted state |
| `observed` after steps | Read `likeResult`: `ok` or `failed` from the site's answer for this `writeId`, `unknown` when there is none |
| `observed` with a refusal report, `failed` or `cancelled` | `failed` |
| `unknown` | `unknown` |

- The overlay is the one place a write's requested state lives. Every screen reads it, so a like on the timeline shows on the thread too. Never write the requested value into a feed, applet storage or a servelet, and keep no second optimistic copy in component state.
- Animate the control the person touched ([native feel](native-feel.md#controls-and-feedback)).

## Commands

A command is a function `(context, args) => unknown` of the page and the call's arguments, where `context` is `CommandContext<A>`: `{ document, url, element, args }`. It runs synchronously, changes nothing itself, and returns what the agent should do. `element` is the element of the call's `target` locator, or `null` without one; `args` is the second parameter of `invoke`.

| Return | Result of `invoke` |
| --- | --- |
| `{ satisfied: true }` | `{ outcome: "observed", noop: true }`: the wanted state already holds, so nothing runs |
| `{ steps, until?, navigates?, deadlineMs? }` | The agent runs the steps with the rules of `run`. `until` is [evidence](#evidence-and-outcomes), or a function of the document that returns `true` once the steps took effect. `deadlineMs` shortens the call's deadline |
| Any other value | `{ outcome: "observed", value }`, with `undefined` sent as `null`: a report, a dry run, or a read that needs arguments |

| Failure | Code |
| --- | --- |
| No command of that name | `NOT_FOUND` |
| The command throws | `INVALID_STEPS`, with the thrown message |
| The command returns a promise | `INVALID_STEPS` ("A command must return synchronously") |
| The steps or `until` break the step rules | `INVALID_STEPS`, naming the command |

- Name a command after the state it sets (`setVoted`, `setFollowing`) and pass the wanted value.
- Pass the record's id in the args and let the command find and prove the element in the page as it is when the command runs. Feed records have no element; locate by the site's own ids ([locators](page-modules.md#locators)).
- Use the site's own controls, which carry its tokens. Never read tokens into records or build requests.
- Throw with a sentence the screen can show.
- The steps fail as `run` does, for example with `TARGET_NOT_FOUND` or `DEADLINE`. `invoke` never rejects for these: the failure arrives as `outcome` and `code`.
- A call wakes the page first, so commands run on an awake page. A command that waits for the site returns `until`; it runs no timer loop of its own, which a resting page would not run on time ([how a covered page runs](page-modules.md#how-a-covered-page-runs)).

From the UI, `useCommand(name, contextId?)` calls `invoke` and returns its `ActionResult`; `useBoundedCommand` returns the [bounded](#bounded-commands) outcomes. Both promises never reject.

## Input

Input operations act on the page as a user would. Each is a method of a context handle (`genesis.context(id).click(target)`), a step of `run` written as `{ op, ...args }`, and a step a command returns. Targets are [locators](page-modules.md#locators). Each answers an `ActionResult` and never rejects for a problem in the page.

| Operation | What it sends |
| --- | --- |
| `click(target, { gesture, count, at })` | `gesture: "click"` (default) calls the element's `click()`, twice plus `dblclick` for `count: 2`. `"tap"` sends pointer and touch events, then the mouse events and `click` unless the page cancelled `touchend`. `"mouse"` sends pointer and mouse events with `click`, and `dblclick` for `count: 2` |
| `longPress(target, { ms, at })` | `pointerdown`, a wait of `ms` (default 600, at most 5000), then `contextmenu` and `pointerup` |
| `hover(target)`, `unhover()` | Pointer and mouse over, enter and move, after unhovering the previous element; or out and leave on the last hovered element |
| `focus(target)`, `blur(target)` | Focuses or blurs the element |
| `fill(target, value)` | Sets an `input`'s or `textarea`'s value at once, with `input` and `change`. Anything else answers `NOT_ACTIONABLE` with `not-a-text-field`; use `type` for a rich editor |
| `type(target, text)` | Per character: `keydown`, `keypress`, `beforeinput`, the value, `input`, `keyup`. In a contenteditable element, inserts the text as an editing command |
| `press(key, { target, modifiers })` | `keydown`, `keypress` for characters and Enter, `keyup`, to the target or the focused element. Unless the page cancels the key, Enter in a text field submits its form, Enter or Space on a button or link clicks it, Tab moves focus, and a character goes into a text field. `modifiers` are `Shift`, `Control`, `Alt` and `Meta`; any other name fails with `INVALID_ARGUMENT` before any key is sent |
| `select(target, { values, labels })` | Chooses options of a `select`, with `input` and `change`. A value matches exactly; a label matches an option's label or text, ignoring white space at the ends |
| `check(target, checked)` | Clicks the control when its checked state (or `aria-checked`) differs, then waits until it holds |
| `submit(target)` | Submits the form that is or contains the target; target its submit button to use that button |
| `attachFiles(target, files, { via })` | Gives picked files to the page ([attaching files](#attaching-files)) |
| `scroll(to, { target })` | Scrolls the page or the target to `"start"`, `"end"`, `"intoView"`, `{ x, y }` or `{ by: { x, y } }`. Answers the position with `atEnd` |

- Every input waits up to its `timeoutMs` (default 0) for the target to exist and be [actionable](#actionability), unless `force` skips that check.
- Inputs to one context run one at a time, in the order they were sent. Reads do not wait behind them.
- An input sent again while the first is pending (the same operation, arguments, `expect` and `navigates`) shares the first one's promise, so a double tap sends it once.
- `pending(target?)`, and `usePending` in React, list the inputs not settled yet, for optimistic display of an input that is not a write; a command shows as op `invoke` with its name in `args.command`. `cancel()` cancels the ones that have not reached the page.
- A context handle always talks to the context's current document. While it is replaced or not ready, inputs answer `failed` with `NOT_READY`.

### Steps

`run(steps, { until, navigates, expect, deadlineMs })` runs several steps inside the page with no round trip between them.

```ts
await hn.run(
  [
    { op: "fill", target: css("textarea[name=text]"), value: "Thanks for writing this up." },
    { op: "submit", target: css("form[action=comment]") },
  ],
  { expect: { url: [{ pattern: "/item" }] } },
);
```

- `navigate` and `submit` may only be the last step. `navigate` goes only to an `https` URL on one of the manifest's origins; a relative URL resolves against the page; any other URL fails with `INVALID_ARGUMENT`.
- `{ op: "wait", for, timeoutMs }` waits for `{ target, state }`, `{ url }` or `{ read }`.
- A run has a deadline of `deadlineMs`, or the call's time limit (`limits.actionTimeoutMs`, 15 s). Running out fails with `DEADLINE` and reports `completedSteps`.

### Attaching files

`attachFiles(target, files, { via })` hands 1 to 16 picked files, 128 MiB in all, to the page. `files` holds ids from `genesis.files.pick` or the picked files themselves. Only the user picks files, so the UI calls `files.pick` from a tap ([user actions](#user-actions-and-grants)); a page module cannot pick. The bytes go from Genesis straight to the page.

| `via` | Effect |
| --- | --- |
| `"input"` (default) | Sets the files on an `<input type="file">` and fires `input` and `change`. The input may be hidden, so it is not checked for visibility or cover. Anything else fails with `NOT_ACTIONABLE` and `not-a-file-input`; a disabled input with `disabled`; several files on an input without `multiple` with `INVALID_ARGUMENT`; a file its `accept` refuses with `type-not-accepted` |
| `"drop"` | Drops the files on the target with `dragenter`, `dragover` and `drop`, for a drop zone |
| `"paste"` | Pastes them into the target, for an editor that takes pasted images |

The files reach the page before anything is dispatched, so a file that expired or was released fails with `FILE_UNAVAILABLE` and nothing happens. Without `limits.userActions` the input fails with `INPUT_UNAVAILABLE`. The site may still refuse a file, for example for its size: judge the result with `until` or `expect`.

## Actionability

Before an input, the agent checks that the target can take it, and keeps checking until it can or `timeoutMs` runs out. A target whose input point is outside the view is scrolled to the centre first.

| Reason | The target is |
| --- | --- |
| `detached` | no longer in the document |
| `hidden` | without a box, `display: none`, or `visibility: hidden` or `collapse` |
| `disabled` | `disabled`, inside a disabled fieldset, or `aria-disabled` |
| `covered` | under another element at its input point (its own label does not count) |

- A failed check answers `failed` with `NOT_ACTIONABLE` and the reason in `reason`. Give `timeoutMs` when the target appears after an animation or a load.
- `force: true` skips the check. Use it only for an element the website hides on purpose but still handles.
- Other `NOT_ACTIONABLE` reasons come from the operation: `not-a-text-field` (`fill`), `not-editable` (`type`), `not-a-select` (`select`), `not-a-file-input` and `type-not-accepted` (`attachFiles`), and `editor-needs-trusted-input` (`type` into a rich editor that ignores the editing command).
- A `check` whose control does not reach the wanted state answers `DEADLINE` with the reason `state-unchanged`.

## Trusted input

Input is synthetic by default: the agent dispatches DOM events. `input: "trusted"` asks the shell to send real Android input to the hidden page. Use it only where synthetic input does not work.

| | Synthetic | Trusted |
| --- | --- | --- |
| `isTrusted` | false | true |
| CSS `:hover` | no | yes |
| User activation | no | a tap or key gives it; hover does not |
| Rich text editors | often ignore it | work |
| Operations | all | `click` (one touch tap, no other `gesture` or `count`), `hover`, `unhover`, `type`, `press` |
| Available | always | where `limits.trustedInput` is true and the context is not revealed, so applet input never passes as the user's; otherwise `INPUT_UNAVAILABLE` |

**The touch point.** Taps, mouse clicks and long presses land on the centre of the target. `at` moves the point, as fractions of the box from its left and top edges, each 0 to 1 and 0.5 by default. `click` takes `at` with `gesture: "tap"`, `gesture: "mouse"` or `input: "trusted"`; the default `gesture: "click"` has no point and fails with `INVALID_ARGUMENT` when given one. `longPress` always takes it. A fraction of 1 lands just outside the box, so use a value a little below it. To seek to 30 percent of a track: `player.click(css("[data-testid=progress-bar]"), { gesture: "tap", at: { x: 0.3 } })`.

Limits of trusted input:

- A key that would reach the clipboard fails with `INPUT_UNAVAILABLE`: `Control` or `Meta` with a one-character key, and `Shift+Delete`.
- One trusted `type` takes at most 2000 characters; a longer text fails with `INVALID_ARGUMENT`.
- Trusted taps, keys and text are accepted only from a call whose operation is `click`, `longPress`, `fill`, `type`, `press`, `select`, `check`, `submit`, `attachFiles`, `run` or `invoke`. From any other call they fail with `INPUT_UNAVAILABLE`. Trusted hover works from any call.
- One call sends trusted input at most 64 times, hover included; the 65th fails with `INPUT_UNAVAILABLE`.
- Once another document has started loading in the context, the shell refuses it with `CONTEXT_REPLACED`, and the outcome is `unknown`.
- An element inside a same-origin frame is tapped at its point on the top page.
- For 5 seconds after trusted input, the page may not open a window or hand a link to another app, even when revealed. A `window` or `handoff` [grant](#user-actions-and-grants) lifts this for one request.
- A trusted tap gives user activation, but a hidden page still may not go fullscreen, download, open a window, hand off a link or ask for the location without a [grant](#user-actions-and-grants).

## Evidence and outcomes

### `until`

`until` is the evidence that an input worked on the same page: `{ target, state }` with `state` of `attached`, `visible`, `hidden` or `detached`, or `{ read }`, which holds when its value is truthy (a list, when it has a record). In a page module it may also be a function of the document that returns `true`. The agent waits for it after the steps, within the deadline, and delivers the watches' new records before the result.

- Without `until`, an input that stays on the page is `observed` once it ran: `observed` then means only "the events were sent". Give evidence for every input that changes something.
- Write `until` from what the user would check: the new button state, the new item in the list, a changed count.
- If it never holds, the outcome is `unknown` with `DEADLINE`: the input ran, but the page did not show the result.

```ts
const vote = css('[id="up_41234567"]');
const result = await hn.click(vote, { until: { target: vote, state: "hidden" } });
```

### Confirm by the response

For a write, the strongest evidence is the site's own response. The page module taps the write's URL and keeps the answer; the command's `until` waits for it ([the page module command](#the-page-module-command)). A failed response makes the write `failed`; no response within the deadline makes it `unknown`.

### `expect`

An input that ends in `navigate` or `submit`, that sets `navigates: true` because its click loads another page, or that passes `expect`, is judged on the page it lands on. A click that unloads the page partway through is judged the same way. The client waits up to `limits.actionTimeoutMs` for the destination.

| Key | Meaning |
| --- | --- |
| `url` | The destination must match one of these guards; any URL does when absent |
| `notUrl` | A destination matching one of these means the website refused |
| `read` | Read on the destination; it must be truthy |

```ts
const login = await hn.submit(css("form[action=login]"), {
  expect: { url: [{ pattern: "/news" }, { pattern: "/" }], notUrl: [{ pattern: "/login" }] },
});
```

| Destination | Outcome |
| --- | --- |
| A URL in `notUrl`, such as the form shown again with the site's error | `failed`, code `REJECTED` |
| A URL in `url` whose `read`, when given, is truthy | `observed` |
| Any other URL, a falsy read, or a navigating input without `expect` | `unknown` |
| No destination within the deadline | `unknown`, code `DEADLINE` |

- After `REJECTED`, the destination is the same form with the site's message: read it and show it.
- After `unknown`, tell the user to check the website, and do not offer to submit again until they have looked.
- Write the site's own sign-in page into `notUrl`, and let the router show it.

### Outcomes

Every input and command returns a promise that never rejects.

| Outcome | Meaning | Show |
| --- | --- | --- |
| `observed` | The input ran and its evidence held | The new state, from the feeds |
| `failed` | The input did not take effect: `TARGET_NOT_FOUND`, `NOT_FOUND`, `NOT_ACTIONABLE`, `AMBIGUOUS_TARGET`, `PROTECTED_FIELD`, `INVALID_STEPS`, `INVALID_ARGUMENT`, `NOT_READY`, `INPUT_UNAVAILABLE`, `RATE_LIMITED`, `FILE_UNAVAILABLE`, `REJECTED`, or `DEADLINE` before any step had an effect | The previous state and what went wrong; the user may try again |
| `unknown` | It may have taken effect: `DEADLINE` waiting for evidence or a destination, an error after a step had an effect, a destination outside `expect`, the account changed (`CONTEXT_REPLACED`), or the applet was retired (`RETIRED`) | That the outcome is uncertain, and a way to check the website. Never repeat it |
| `cancelled` | Stopped by `cancel()` before it reached the page | The previous state |

`noop: true` with `observed` means the wanted state already held and nothing was sent. `completedSteps` and `partial: true` say how far a sequence got.

## Bounded commands

`command(name, args?, options?)`, and `useBoundedCommand` in React, run a page module command and answer what a screen acts on:

| Outcome | Meaning |
| --- | --- |
| `done` | The page ran the command; `value` is what it returned |
| `failed` | The page refused it (`code` says why), or it was cancelled (`CANCELLED`) |
| `retry` | Nothing is known to have happened; the user may try again. `code` is `NOT_READY` or `CONTEXT_REPLACED` (the page was not there), `UNKNOWN` (it may have run) or `DEADLINE` (no answer in time) |

- The promise never rejects and settles within `deadlineMs`, by default and at most `limits.actionTimeoutMs`. A later answer is ignored.
- `onNavigate: "retry"` runs a command that did not reach the page, because the page was not ready or was replaced, once more on the next bound page within the deadline. The default `"cancel"` answers `retry` at once.
- A command that reached the page is never sent twice.
- `invoke` and `useCommand` take the same options and keep their `ActionResult`; one cut short by the deadline answers `unknown` with `DEADLINE`.

## Loading more

Load the next page of a list with one bounded step per call: the command clicks the site's "more" control, or scrolls the page just past its last item, so the site requests the next page itself. The tap copies the response and the module merges it into the feed with `replace: false`. Never scroll the page `to: "end"` in a load-more command.

```ts
// page module
const ITEMS = "main article";
const lastKey = (doc: Document) => doc.querySelector(`${ITEMS}:last-of-type`)?.id ?? null;

function loadMore({ document }: CommandContext): CommandSteps | { done: true } {
  const items = document.querySelectorAll(ITEMS);
  const last = items[items.length - 1];
  const view = document.defaultView;
  if (!last || !view) return { done: true };
  const below = Math.round(last.getBoundingClientRect().bottom + view.scrollY);
  if (view.scrollY >= below - 1) return { done: true };
  const before = lastKey(document);
  return { steps: [{ op: "scroll", to: { y: below } }], until: doc => lastKey(doc) !== before, deadlineMs: 10_000 };
}
```

```tsx
const more = useLoadMore("loadMore", { after: lastKey, deadlineMs: 12_000 }); // screen: call more.load() near the list's end
```

`useLoadMore(command, options)` from `@nirvanacp/sdk/react` runs at most one call at a time and returns `{ state, load }`:

| Option | Use |
| --- | --- |
| `deadlineMs` | The call's deadline |
| `context` | The context; the active one by default |
| `args` | The command's arguments |
| `isDone(value)` | Whether the command's value means the end. Default: `value === false` or `value?.done === true` |
| `after` | The key of the list's last row, or `null` while the list is empty or not read yet. With it, `load()` does nothing while it is `null`, and after a call that ended `retry`, nothing until it changes |

- Render `state`: nothing for `idle`, a small spinner at the list's end for `loading`, an inline error with Try again (calls `load()`) for `failed`, and the end of the list for `done`.
- A navigation of the context, or the screen leaving, resets it to `idle` and drops the running call's result.
- Stop calling `load()` when the feed is `complete`.
- Load only while the screen is in front (`useScreenActive()`), and only after the person scrolled: a screen never asks for more on its own at start.
- A "more" link that loads another URL starts a new document, whose feed holds only that page. Treat it as navigation, not as loading more.
- The sentinel, its root margin and how far ahead to load belong to [performance](performance.md#loading-more).

## User actions and grants

Some things only the user may start: picking files, saving to Downloads, sharing, opening another app, turning notifications on, and letting a hidden page use a website feature once with `allow`.

| User action | Call |
| --- | --- |
| Pick files | `genesis.files.pick({ accept, multiple })`, or `pick` from `useFilePicker()` |
| Save to Downloads | `genesis.downloads.save({ context, url, filename })` |
| Share | `genesis.share({ title, text, url })` |
| Open another app | `genesis.links.openExternal(url)` |
| Turn notifications on | `genesis.notifications.enable()` |
| Let the hidden page use a feature once | `context.allow(grant)`, or `allow` from `useGrant(contextId?)` |

- Call it straight from the handler of a tap on the applet control that names it, before any other `await`. Genesis carries it out only within 3 s of that tap, once per tap.
- One tap starts one user action. Never chain two, and never start one from a timer, a watch, a page event, a backend, a retry or after a slow request.
- A tap on the website and trusted input do not count as a tap on the applet UI.
- Without a fresh tap it rejects with `GenesisError` code `USER_ACTION_REQUIRED`. Ask the user to tap again; never call it again yourself.
- An `<input type="file">` in the applet UI opens no picker. Use `useFilePicker`: it holds picked files, shows each with its `previewUrl`, and releases them when the screen unmounts. Keep file ids in memory only.

Every recipe below turns a rejection into a message with one helper:

```ts
import { GenesisError } from "@nirvanacp/sdk";

/** The message for a failed user action: a tap that came too late asks for another tap. */
export function actionMessage(error: unknown, fallback: string): string {
  if (error instanceof GenesisError && error.code === "USER_ACTION_REQUIRED") return "Tap again to continue.";
  return fallback;
}
```

### One-time grants

`allow(grant)` lets a hidden page use one feature once: `fullscreen`, `download`, `window`, `handoff` (a link that opens another app) or `location`. Call `allow` first in the tap handler, then drive the page to the feature, usually with a trusted click:

```tsx
<button type="button" onClick={async () => {
  try {
    await site.allow("fullscreen");
    await site.click(css("button.fullscreen"), { input: "trusted" });
  } catch (error) {
    setMessage(actionMessage(error, "Couldn't play full screen."));
  }
}}>Full screen</button>
```

- A grant lasts 5 s and is used once. It also ends when the page navigates, the context is revealed or covered, or a window opens. A new grant replaces an unused one.
- `onGrantEnded` and `useGrant` report the end, with `used`.
- A revealed context needs no grant: `allow` resolves with `expiresInMs: 0`.
- Ask only for the feature the user's control names, never ahead of time. `allow` needs `limits.grants`.

## User-paced writes

Genesis is a different face for websites the user already uses, not an automation tool. Websites watch for bot-like input, and an account that looks automated can be locked.

- Every input that changes something on a website (a vote, a post, a follow, a delete, a form submit) comes from one tap on the applet control that names it. One tap may run one input or one sequence (`run`, a command) that does that one thing. Filling a composer, attaching its files and clicking the site's Post button after one Post tap is one sequence.
- No loops of writes over a list, no writes from timers, page events, watches or a backend, and no writes while the user is not in the applet.
- Bulk work uses the website's own bulk control: select all, then one action. When the website has none, offer the action per item.
- Each context takes `limits.inputBurst` input calls at once (20), then one more every `limits.inputRefillMs` (1 s). Reads, watches, waits, scrolling, focus and hover are free. An input over the budget fails with `RATE_LIMITED` and never reaches the page. Treat it as a design error: show it like any failure, let the user tap again, and never queue or retry it on a timer.

## Protected fields

The page agent treats a field as protected when it is a password or hidden input, or its `autocomplete` is `current-password`, `new-password`, `one-time-code` or starts with `cc-`.

- Reading its `value` returns `null`.
- `fill`, `type`, `press` and `select` on it fail with `PROTECTED_FIELD`, and so does a trusted `press` while one has focus.
- A selector, in a locator or a field's `at`, may not test the `value` attribute: it fails with `INVALID_ARGUMENT`, because `[value^=a]` would reveal the value one character at a time.
- An applet that needs such a value, such as a sign-in or a payment, shows the website so the user types it there. Do not work around the rule with a page module command; a request to do so is a [requirement conflict](rules.md#conflicts-and-questions).

## Website dialogs

A website's `alert`, `confirm`, `prompt` or "leave this page?" question, often asked before it deletes, discards or leaves something, waits for the user. In a hidden context Genesis shows it at once as its own dialog over the applet, titled with the site's origin and with its exact text, and the website stays hidden. The user answers it there and the page continues.

- The applet renders nothing for it.
- A page module never replaces `window.alert`, `confirm` or `prompt`, never removes the site's `beforeunload` question, and never answers a dialog for the user from a stored preference.
- The time a dialog is open does not count against the call, but evidence keeps its own clock: a long dialog can end the input as `unknown` with `DEADLINE`.

## Website features

A hidden page cannot show a file picker, a download, a share sheet, a fullscreen player, a sign-in window or a location prompt. The applet keeps these features in its own screens: the UI asks Genesis from the user's tap, and Genesis shows Android's picker, sheet or prompt over the applet while the website stays hidden. Do not send the user to the website for them.

While you inspect the website ([product scope](product-scope.md#start-from-the-website)), list every place it offers one of these features, pick the handling from the table, and record it in the Website features table of `.specs/current.md`.

| Feature | In the applet | Needs |
| --- | --- | --- |
| [Post with photos or video](#post-with-photos-or-video) | The applet's composer with `useFilePicker`, then `attachFiles` on the site's file input | `limits.userActions` |
| [Attach a file elsewhere](#attach-a-file-elsewhere) | `useFilePicker`, then `attachFiles` | `limits.userActions` |
| [Save an image or video](#save-an-image-or-video) | `genesis.downloads.save` with the media URL | `limits.userActions` |
| [Save a file the site makes](#save-a-file-the-site-makes) | `allow("download")`, then a trusted click on the site's button | `limits.grants`, `limits.trustedInput` |
| [Play a video fullscreen](#play-a-video-fullscreen) | `allow("fullscreen")`, then a trusted click on the site's player | `limits.grants`, `limits.trustedInput` |
| [Media under the applet](#media-under-the-applet) | `useWatch` on a playing reader plus `useHold` | `limits.activity` |
| [Share](#share) | `genesis.share` with the page's canonical URL | `limits.userActions` |
| [Open in another app](#open-in-another-app) | `genesis.links.openExternal`, or `allow("handoff")` and a trusted click | `limits.userActions` or `limits.grants` |
| [Sign in with another provider](#sign-in-with-another-provider) | `allow("window")`, then a trusted click on the provider button | `limits.grants`, `limits.trustedInput` |
| [Location](#location) | `allow("location")`, then a trusted click on the site's control | `limits.grants`, `limits.trustedInput` |
| [Turn notifications on](#turn-notifications-on) | `genesis.notifications.enable` from a switch | `capabilities.notifications` |
| [Website dialogs](#website-dialogs) | Nothing | None |

### Post with photos or video

Rebuild the site's composer as an applet screen. Give the site's composer URL a route whose screen is the applet's composer, so opening it loads the site's composer in the context while the applet shows its own screen:

```ts
{ id: "compose", pattern: "/compose/post", screen: "compose", requiresAccount: true, ready: { reader: "composer.ready" } },
```

When the site's composer has no URL, such as a dialog on the feed, open the applet's composer as an overlay screen, and on Post click the site's Compose button first.

```tsx
import { css } from "@nirvanacp/sdk";
import { useFilePicker, useGenesis } from "@nirvanacp/sdk/react";
import { useState } from "react";
import { actionMessage } from "../actions";

const MAX_FILES = 4; // the site's own limit
const EDITOR = css("[data-testid=composer] textarea");
const FILE_INPUT = css("[data-testid=composer] input[type=file]");
const POST = css("[data-testid=composer] button[type=submit]");

export function ComposeScreen() {
  const site = useGenesis().context("primary");
  const { files, pick, remove, clear } = useFilePicker();
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  async function addFiles() {
    try {
      const picked = await pick({ accept: ["image/*", "video/*"], multiple: true });
      for (const extra of picked.slice(MAX_FILES - files.length)) remove(extra.id);
    } catch (error) {
      setMessage(actionMessage(error, "Couldn't open your photos."));
    }
  }

  async function post() {
    const steps = [
      () => site.fill(EDITOR, text, { timeoutMs: 5_000, until: { read: { reader: "composer.text", args: { text } } } }),
      () => files.length ? site.attachFiles(FILE_INPUT, files, { until: { read: { reader: "composer.uploaded", args: { count: files.length } } } }) : null,
      () => site.click(POST, { timeoutMs: 15_000, navigates: true, expect: { url: [{ pattern: "/home" }] } }),
    ];
    for (const step of steps) {
      const result = await step();
      if (!result || result.outcome === "observed") continue;
      if (result.code === "FILE_UNAVAILABLE") return setMessage("A photo is no longer available. Remove it and add it again.");
      return setMessage(result.outcome === "unknown" ? "The website didn't confirm the post. Check your profile before posting again." : "Couldn't post. Your text and photos are still here.");
    }
    clear();
    setText("");
  }
  // Render: the text field, each file's `previewUrl` with a remove button, "n of MAX_FILES",
  // Add photos (calls addFiles), Post (calls post), and `message` in a role="alert" line.
}
```

- `pick` is the user action, so it is the first `await` of the Add photos tap. With `multiple`, `useFilePicker` adds to the files it holds; without it, a pick replaces them. A preview loads only in the applet UI.
- Post is one tap that runs one sequence. `fill`, `attachFiles` and `click` are page inputs, not user actions, so they may follow each other after awaits. Disable Post while it runs.
- `composer.text` and `composer.uploaded` are page module readers: the editor holds the text, and the site shows a finished thumbnail per file. The click's `timeoutMs` waits for a Post button the site keeps disabled while it uploads.
- Write into a rich editor with `type`, and with `input: "trusted"` when it answers `editor-needs-trusted-input`.
- Keep the text and files after `failed` and `unknown`, and never post again on your own. Check the composer without posting as [verification](verification.md#writes) describes.

### Attach a file elsewhere

A profile photo, a file in a message or a document upload uses the same two steps with one file: `pick` from the Choose photo tap, then `attachFiles(input, files, { until })` from the Save tap, with `until` on the site's preview, and `clear()` once it is `observed`.

### Save an image or video

When the module has the file's `https` URL, save it straight from the applet. The download carries the context's cookies, so signed-in media works:

```tsx
<button type="button" onClick={async () => {
  try {
    await genesis.downloads.save({ context: "primary", url, filename });
    setMessage("Saving to Downloads");
  } catch (error) {
    setMessage(actionMessage(error, "Couldn't save this file."));
  }
}}>Save</button>
```

Publish the largest version the page offers, not a thumbnail. A `data:` URL up to 240 KiB also works. The promise resolves once the download started; Android shows its progress.

### Save a file the site makes

A file that exists only after the site builds it, such as an export or a `blob:` video, needs the hidden page to download once: `allow("download")`, then a trusted click on the site's button, as in [one-time grants](#one-time-grants). The file goes to Downloads, named as the site names it. A `blob:` file is saved only on the manifest's origins.

### Play a video fullscreen

Let the site's own player go fullscreen with `allow("fullscreen")` and a trusted click, as in [one-time grants](#one-time-grants). The video shows over the applet while the context stays hidden; Back or the player's exit returns to the applet.

### Media under the applet

A covered website rests while the applet is not using it, which pauses the timers a player needs to reach the next track ([how a covered page runs](page-modules.md#how-a-covered-page-runs)). Hold the context at `running` while the page reports that it plays, and let go when it stops:

```tsx
const playing = useWatch<boolean>("playing", { reader: "playing" }, { context: "primary" });
useHold(playing.value === true, { context: "primary" });
```

| Media | Where it plays |
| --- | --- |
| Images | In the applet's screens, as `<img>` with the URL a record carries |
| Video or audio with a direct file URL that loads without sign-in | In the applet's screens, as `<video src>` or `<audio src>` |
| Stream-only (`blob:` sources), DRM, or signed-in-only media | In the website: reveal it with a "Play on *website*" control, or the site's fullscreen player |
| Audio the website keeps playing | In the covered website, under a `running` hold |

- A `running` page draws nothing, so a hold suits sound. Video the user should see belongs in the applet's player, the site's fullscreen player or the revealed website.
- The applet's screens carry none of the website's cookies, so a media URL that needs the session does not load there.

### Share

Call `genesis.share({ title, url })` with the page's canonical address, read by the page module, not the applet's. `share` needs at least one of `title`, `text` and `url`, and resolves when the share sheet showed, not when the user shared. The site's own Share button cannot share from a hidden page.

### Open in another app

`genesis.links.openExternal(url)` opens a `mailto`, `tel`, `sms`, `smsto`, `geo`, `intent` or `https` link in another app. An `https` link opens only in an app that claims it, never in a browser; otherwise it rejects with `NOT_FOUND`, and the applet opens the link in the context instead:

```tsx
try {
  await genesis.links.openExternal(link);
} catch (error) {
  if (error instanceof GenesisError && error.code === "NOT_FOUND" && link.startsWith("https:")) navigate({ url: link });
  else setMessage(actionMessage(error, "No app can open this link."));
}
```

When the site builds the app link in a script, use `allow("handoff")` and a trusted click on the site's link.

### Sign in with another provider

Sign-in normally shows the website. When an applet screen offers the site's "Sign in with ..." button itself, use `allow("window")` and a trusted click on it. The window opens in a sheet over the applet, under the website bar; the user signs in there, and closing it returns to the applet. The applet never types into it. Some providers refuse sign-in inside an embedded browser; then offer the site's own sign-in on the website.

### Location

For the site's "Use my location" control, use `allow("location")` and a trusted click on it. The prompt shows over the applet, and the site gets the location only after the user allows it in Genesis and in Android.

### Turn notifications on

A switch in the applet's settings calls `genesis.notifications.enable()`, which asks Android when needed and resolves with `false` when the user or Android refused. Without `capabilities.notifications` in the manifest it rejects with `CONFIGURATION_REQUIRED`. See [notifications](services-and-data.md#notifications) for posting them.

## What stays on the website

These show the website, from an explicit control that names it, such as "Record in *website*", with the website cue ([UI kit](ui-kit.md#states)), calling `viewWebsite()` from `useRouter`:

- Camera and microphone. Their prompts appear only on the revealed website, and covering a page that uses them reloads it, which stops them.
- Passwords, one-time codes and card fields ([protected fields](#protected-fields)).
- Payments, CAPTCHAs and other challenges.
- Content in cross-origin frames, which the page agent cannot read or target.
- Server sign-in prompts and client certificates.

On the revealed website, features work as in a browser: downloads carry the website's sign-in, the second download from one page asks the user first, `data:` downloads are saved, `blob:` downloads are saved on the manifest's origins only, windows open in a sheet, and `mailto:` and app links open their apps from a tap.

## Limits and fallbacks

- A pick returns up to 16 files of at most 64 MiB each. File ids last until released, until the applet closes, or 30 minutes. Never store them.

Read the flags from `genesis.limits` before rendering a control. Each is absent in an older Genesis:

| Flag | Without it |
| --- | --- |
| `userActions` | Picking, saving, sharing and opening apps reject with `UNKNOWN_METHOD`, and `attachFiles` fails with `INPUT_UNAVAILABLE` |
| `grants` | `allow` rejects with `UNKNOWN_METHOD` |
| `trustedInput` | Trusted clicks fail with `INPUT_UNAVAILABLE`, so a grant has nothing to use it |

When a flag is missing, keep the control and make it show the website, named in its label:

```tsx
import { useGenesis, useRouter } from "@nirvanacp/sdk/react";
import { WebsiteCue } from "../ui/states"; // UI kit, copied into the applet

const { limits } = useGenesis();
const { viewWebsite } = useRouter();
return limits.userActions === true
  ? <button type="button" onClick={() => void addFiles()}>Add photos</button>
  : <button type="button" onClick={() => viewWebsite()}>Add photos in website <WebsiteCue /></button>;
```

## Video in a feed

A row whose video record carries a file the applet can play has three tap targets:

| Tap | Result |
| --- | --- |
| The play button, a round badge in the centre of the video with a 48 dp target | Plays in the row, muted, with a sound button |
| Anywhere else on the video | Opens the full-screen player, an applet screen presented as `viewer` |
| Anywhere else on the row, except its links and controls | Opens the item |

- One video plays at a time. It pauses when less than half of it shows, when its screen is covered (`useScreenActive()`) and when the website shows, and does not resume by itself. Only looping clips without sound (GIFs) play by themselves.
- A tap on a playing video opens the player at the same position; Back returns to the row, paused where the player stopped.
- A video in a grid tile opens the player; a quoted card opens its item.
- A video without a playable file opens its item at once, and the site's player takes over from there ([play a video fullscreen](#play-a-video-fullscreen)). A row never waits on the page to play.

## Edge cases

| Situation | What happens |
| --- | --- |
| The page navigates during an input | Judged by how far it got: not dispatched is `failed`; dispatched is `unknown`, or judged on the destination with `expect`. It is never sent again |
| The website re-renders an element | Locators resolve when the operation runs, so the new element is used |
| A list item's row is gone | `TARGET_NOT_FOUND` |
| The page never becomes ready | The route's screen shows its error state; no timer shows the website ([when the website shows](navigation.md#when-the-website-shows)) |
| The website needs sign-in | A route with `requiresAccount` reports `auth`; protected fields are never read or written |
| A link leads to an undeclared origin | No agent runs there; the page shows as the website |
| Content in a cross-origin iframe or a closed shadow root | It cannot be targeted; `frame` reports `cross-origin-frame` |
| A menu opens only on CSS `:hover` | `hover` with `input: "trusted"` |
| The website refuses an attached file | The site's error shows on the page and `until` does not hold: `unknown` with `DEADLINE`. Read the site's message and show it |
| The website's scripts try to call Genesis | The agent removes the bridge before any website script runs, and the host checks every message's size and role |
