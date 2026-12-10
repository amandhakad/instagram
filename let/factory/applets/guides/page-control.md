# Page control

An applet reads and drives the website through the page agent, a script Genesis runs in every page of the applet's contexts. The UI asks the agent to keep a read up to date (a watch), to read one fact once, and to send input. This guide covers what each of those does in the page and what the UI gets back.

An applet's lists and records come from feeds: the page module copies the website's own responses, or reads its documents, and publishes records that the UI watches (see [page modules](page-modules.md#the-data-path)). The locators, reads and inputs below are for acting on the page and proving what happened: clicking the site's controls, filling its forms, and checking a fact before or after an input.

The examples use `@nirvanacp/sdk`. Every call is a `page.call` message underneath; [the protocol](protocol.md) specifies the messages, and [the SDK reference](sdk-reference.md) lists every function. Readers and commands that run inside the page are covered in [page modules](page-modules.md).

```ts
import { connect, css, field, record, role, text } from "@nirvanacp/sdk";

const genesis = await connect();
const hn = genesis.context("primary");
```

A context handle always talks to the context's current document. When that document is replaced or not ready yet, reads try again on the next page within their budget, and inputs answer `failed` with `NOT_READY`.

To try locators and reads on a live page, open the website in a debuggable build of Genesis and inspect its page from Chrome's remote inspector (`chrome://inspect`) on WebView, or from desktop Firefox's `about:debugging` on GeckoView.

## Locators

A locator says which element an operation acts on. It is plain JSON, and the agent resolves it when the operation runs, so a locator stays valid when the website re-renders the element.

| Helper | Locator | Finds |
| --- | --- | --- |
| `css(".titleline > a")` | `{ css }` | Elements matching a CSS selector. |
| `role("button", "Reply")` | `{ role, name }` | Elements with an ARIA role whose accessible name contains the text. |
| `text("More", { exact: true })` | `{ text, exact }` | The deepest elements whose text contains (or equals) the text. |
| `record("stories", key, ".votearrow")` | `{ record, css }` | Inside the element of one record of an open DOM list watch. Feed records have no element, so a feed-based applet locates by the site's own ids instead. |

Each helper takes the other locator keys as options:

| Key | Use |
| --- | --- |
| `within` | Search inside the first match of another locator. |
| `has` | Keep only elements that contain a match of another locator. |
| `nth` | Pick one match by index; `-1` is the last. |
| `text` | With `css` or `role`, keep matches whose text contains it. |
| `strict` | Fail with `AMBIGUOUS_TARGET` when more than one element matches. |
| `pierce` | Also search open shadow roots. |
| `frame` | Search inside a same-origin iframe. |

```ts
const reply = role("link", "reply", { within: css('tr.comtr[id="41234570"]') });
const firstStory = css("tr.athing", { nth: 0 });
const loginForm = css("form", { has: css("input[name=acct]") });
```

Locate anything inside a list item by the site's own id for the item, such as an `id` attribute or a permalink, never by its position, so the locator still finds the right row after the list changes. Prefer `role` and visible text over class names that a website build renames. Text comparisons ignore case and collapse white space.

A locator that matches nothing fails with `NOT_FOUND`, and a record key no longer on the page fails with `TARGET_NOT_FOUND`. A locator with several matches uses the first unless it is `strict`.

## Reads

`read` takes a read specification and returns its value once. Use it for a fact at the moment of a call, such as evidence before an input or a check in a test, never to poll the page for data; data arrives through feed watches.

| Shape | Value |
| --- | --- |
| `{ reader, args?, key? }` | The page module's reader: a feed's current records or value (`key` names the entity of a keyed feed), or what a `value` reader returns. |
| `{ one, fields }` | One record, or null when `one` matches nothing. |
| `{ list, key, fields }` | `{ order, records, truncated?, complete? }`, every element `list` matches. Kept for one-off checks; do not build screens on it. |

A field says where to look (`at`, a selector inside the element) and what to take. The `field` helpers build them: `field.text(at)`, `field.ownText(at)`, `field.number(at)`, `field.url(at)`, `field.value(at)`, `field.checked(at)`, `field.visible(at)`, `field.rect(at)`, `field.exists(at)`, `field.count(at)` and `field.attr(name, at)`.

```ts
const form = await hn.read<{ signedIn: boolean; title: string | null } | null>({
  one: css("form[action=comment]"),
  fields: {
    signedIn: field.exists("textarea[name=text]"),
    title: field.text("input[type=submit]"),
  },
});
```

| Take | Value |
| --- | --- |
| `text` | Rendered text, white space collapsed, at most `max` characters (default 2000). |
| `ownText` | The element's own text, without its children's. |
| `number` | The first number in the text, thousands separators removed, or null. |
| `url` | `href` or `src` as an absolute URL. |
| `value` | A form control's value. |
| `checked` | A checkbox or radio state, or `aria-checked`, `aria-pressed` or `aria-selected`; null when none applies. |
| `visible` | Whether the element is rendered and not hidden. |
| `rect` | `{ x, y, width, height }` in CSS pixels. |
| `exists` | Whether `at` matches. |
| `count` | How many elements `at` matches. |
| `attr` | An attribute's value, or null. |

A field whose `at` matches nothing is null, so a missing score reads `points: null` rather than failing the read. `all: true` reads every match of `at` into an array. `fields` in place of `take` reads a nested record.

The `key` of a list reads one value per item and must be unique and non-empty: two items with one key fail with `CONFLICT`. Use the website's own id (an `id` attribute, a URL), not the item's text.

### Protected values

The agent never reads a password, a hidden input, or a field marked for one-time codes, new or current passwords, or card details (`autocomplete` of `current-password`, `new-password`, `one-time-code` or `cc-*`). Their `value` reads null. `fill`, `type`, `press` and `select` on one fail with `PROTECTED_FIELD`. A selector, in a locator or a field's `at`, may not test the `value` attribute: it fails with `INVALID_ARGUMENT`, because a selector such as `[value^=a]` would reveal the value one character at a time. The user types those on the website.

## Watches

A watch keeps a read up to date; the handle holds the current value. On a feed reader the page sends what the module publishes, as the difference from what it last sent. On a `value` reader or a JSON specification the agent observes the page, reads again what changed, and sends the result. A read whose fields take `value` or `checked`, or a reader with `fields: true`, also reads again on `input` and `change` events.

Applets open feed watches through `feedStore` from `@nirvanacp/sdk/data`, which wraps the watch below in a store any renderer reads (see [the data layer](services-and-data.md#the-data-layer)). The handle underneath:

```ts
interface Story {
  title: string;
  points: number | null;
}

const stories = hn.watch<never, Story>("stories", { reader: "stories" }, { persist: true });
const thread = hn.watch<never, Story>("thread:41234567", { reader: "thread", key: "41234567" });

const stop = stories.subscribe(() => {
  const value = stories.get();
  if (value.status === "ready") console.log(value.order.length, "stories", thread.get().order.length, "replies");
});
```

`get()` returns a `WatchValue`:

| Field | Meaning |
| --- | --- |
| `status` | `loading` until the first snapshot of the current page, then `ready` or `error`. |
| `idle` | The page URL matches none of the `when` guards, so the agent is not reading. |
| `stale` | The data comes from an earlier copy of this page. |
| `value` | A value feed's, a `value` reader's or a `one` read's value; null for a list. |
| `order`, `records` | A list's keys in order and its records by key. |
| `error` | The failure when `status` is `error`, such as a page module whose `start` failed. |
| `truncated` | The list has more items than the watch keeps. |
| `complete` | False while the website has more records to load, as the module published it. |
| `view` | The page the data was read from. |
| `bound` | The value was read from the page the context is on, or is going to: false for kept copies, values kept on the phone, and while nothing has been read. |

When the context starts a navigation (`navigate`, `back`, `forward`), every watch of the context shows at once what belongs to the page it goes to: the kept copy of that history entry, `stale`, or an empty `loading` value. Reads that the page being left still sends update only its own kept copy, and the first read of the new page makes the value `bound`. A navigation that commits nowhere new shows the page's own value again.

Records keep their object identity while their data is unchanged, so a UI can compare them by reference.

Opening the same id with the same specification returns a handle to the same watch; each handle is counted, and the watch closes when every handle is closed. Opening the same id with another specification throws `CONFLICT`. A context document allows `limits.watchesMax` open watches.

### `when` and idle

`when` lists URL guards, `{ pattern, query? }`, in route syntax. While the URL matches none, the watch is `idle` and costs nothing; when the URL matches again, a fresh snapshot arrives. Give every `value` watch a `when` that names the pages it belongs to, so a readiness check of the front page does not read a comment page. A feed watch needs none: the module publishes only what the page in front of it received.

A single-page website changes its URL without loading a new document. The agent counts such route changes as a new view, waits for the DOM to settle, and sends a fresh snapshot, so records of the old route never mix with the new one.

### Stale data

The client keeps the last ready copy of each watch per history entry, for up to `limits.historyEntriesMax` entries. Back to an entry, or a reload of the same URL, shows that copy at once with `stale: true` and `status: "loading"` until the new snapshot arrives. When the page fails after it was ready, the watch keeps its data with `stale: true` and sets `error`. Show stale data, marked as updating, rather than a blank screen.

After the applet comes back from the background, every watch asks for a fresh snapshot. When a patch arrives out of order, the client asks for one too.

### How a covered page runs

A website the applet covers does not need to draw, so Genesis runs it at one of three levels, where `limits.activity` is true:

| Level | The page | When |
| --- | --- | --- |
| Awake | Runs at full speed | While it loads and until the first data reaches an open watch, during a call, an input or a navigation and for a few seconds after, during a one-time grant, and while the website is shown |
| Running | Scripts, requests and media run; nothing is drawn. On GeckoView the document is hidden to the website: timers fire at most about once a second, and animations and frame callbacks stop | While a watch of the page is open, and while the applet holds it with `context.hold()` |
| Resting | Timers and drawing are paused; the network and the page's state stay | The rest of the time |

- Every call, input and navigation wakes the page first, so an action works on the first tap. Nothing in the applet has to wake a page.
- Once the first data reaches an open watch, the page drops from awake to running, so a page whose responses keep arriving keeps feeding its watches without drawing.
- The router also holds the page of the active context while its route loads and while a navigation it started is open.
- Contexts start one after another, the one on screen first, and a context declared `"start": "lazy"` starts only when the applet first uses it (see [navigation](navigation.md#lazy-contexts)).
- Page module code must not depend on `requestAnimationFrame`, `IntersectionObserver`, `document.hidden` or short timers outside a call: a resting page does not run them on time, and neither does a running page on GeckoView.
- A module's `net.block` rule keeps a covered page from downloading images, media and fonts; Genesis lifts it while the website shows. A module never reads an image's size, pixels or load state.
- The host reopens every subscribed watch in each new page of the context. A page module never opens or reopens watches itself.
- For work the page does alone, such as playing music, hold it: `const release = context.hold()` keeps it running until `release()`, and `useHold(active)` does the same from a component. `hold("awake")` is full speed for at most 30 seconds. See the [SDK reference](sdk-reference.md#holds).

### Large lists

A feed keeps at most its `max` records, 150 by default, and reports `truncated: true` beyond that (see [page modules](page-modules.md#limits)). A JSON list read keeps at most `limit` items, and never more than five times `limits.patchRecordsMax`. A watch snapshot larger than `limits.pageMaxBytes` is sent in parts for a feed, and fails with `PAGE_TOO_LARGE` for any other read.

## Input

Input operations act on the page as a user would. Each answers an `ActionResult` and never rejects for a problem in the page.

| Method | What it sends |
| --- | --- |
| `click(target, { gesture, count, at })` | `gesture: "click"` (default) calls the element's `click()`, twice plus `dblclick` for `count: 2`. `"tap"` sends pointer and touch events, then the mouse events and `click` unless the page cancelled `touchend`. `"mouse"` sends pointer and mouse events with `click`, and `dblclick` for `count: 2`. |
| `longPress(target, { ms, at })` | `pointerdown`, a wait of `ms` (default 600, at most 5000), then `contextmenu` and `pointerup`. |
| `hover(target)` | Pointer and mouse over, enter and move. Unhovers the previous element first. |
| `unhover()` | Pointer and mouse out and leave on the last hovered element. |
| `focus(target)`, `blur(target)` | Focuses or blurs the element. |
| `fill(target, value)` | Sets an input's or textarea's value at once, with `input` and `change`. |
| `type(target, text)` | Per character: `keydown`, `keypress`, `beforeinput`, the value, `input`, `keyup`. In a contenteditable element, inserts the text as an editing command. |
| `press(key, { target, modifiers })` | `keydown`, `keypress` for characters and Enter, `keyup`, to the target or the focused element. Unless the page cancels the key, Enter in a text field submits its form, Enter or Space on a button or link clicks it, Tab moves focus, and a character is inserted into a text field. `modifiers` are `Shift`, `Control`, `Alt` and `Meta`; any other name fails with `INVALID_ARGUMENT` before any key is sent. |
| `select(target, { values, labels })` | Chooses options of a `select` by value or label, with `input` and `change`. `values` and `labels` are arrays of strings. A value matches exactly; a label matches an option's label or text, ignoring white space at the ends. |
| `check(target, checked)` | Clicks the control when its checked state (or `aria-checked`) differs, then waits until it holds. |
| `submit(target)` | Submits the form. |
| `attachFiles(target, files, { via })` | Gives files the user picked with `genesis.files.pick` to the page (see [Attaching files](#attaching-files)). |
| `scroll(to, { target })` | Scrolls the page or the target: `"start"`, `"end"`, `"intoView"`, `{ x, y }` or `{ by: { x, y } }`. Answers the scroll position with `atEnd`. |

```ts
await hn.fill(css("input[name=q]"), "rust");
await hn.press("Enter", { target: css("input[name=q]"), expect: { url: [{ pattern: "/search" }] } });
await hn.check(css("input[name=showdead]"), true);
const position = await hn.scroll("end");
if (position.atEnd) console.log("at the bottom");
```

Inputs to one context run one at a time, in the order the UI sent them. Reads do not wait behind them.

An input sent twice while the first is still pending (the same operation, arguments, `expect` and `navigates`) shares the first one's promise, so a double tap on an applet button sends the input once. `pending(target?)` lists the inputs not settled yet, for optimistic display; `cancel()` cancels the ones that have not reached the page.

### Steps

`run` sends several steps that the agent runs inside the page without a round trip between them. `navigate` and `submit` may only be the last step. `navigate` goes only to an `https` URL on one of the manifest's origins, and a relative URL resolves against the page; any other URL fails with `INVALID_ARGUMENT`.

```ts
await hn.run(
  [
    { op: "fill", target: css("textarea[name=text]"), value: "Thanks for writing this up." },
    { op: "submit", target: css("form[action=comment]") },
  ],
  { expect: { url: [{ pattern: "/item" }] } },
);
```

A step can also wait: `{ op: "wait", for: { target, state }, timeoutMs }`, with `for` also accepting `{ url }` or `{ read }`.

### Attaching files

`attachFiles(target, files, { via })` hands 1 to 16 picked files to the page, 128 MiB at most. `files` holds ids from `genesis.files.pick`, or the picked files themselves. Only the user picks files, so the UI calls `files.pick` from a tap and passes the result here; a page module cannot pick. The shell posts the bytes straight to the page; they never pass the host.

```ts
const [photo] = await genesis.files.pick({ accept: ["image/*"] });
if (photo) await site.attachFiles(css("input[type=file][name=avatar]"), [photo], { until: { target: css(".avatar-preview"), state: "visible" } });
```

- `via: "input"` (default) sets the files on an `<input type="file">` and fires `input` and `change`. The input may be hidden, as most sites hide theirs behind a styled button, so the target is not checked for visibility or cover. Anything else fails with `NOT_ACTIONABLE` and the reason `not-a-file-input`; a disabled input with `disabled`; several files on an input without `multiple` with `INVALID_ARGUMENT`; and a file the input's `accept` does not take with the reason `type-not-accepted`.
- `via: "drop"` drops the files on the target, with `dragenter`, `dragover` and `drop`, for a drop zone.
- `via: "paste"` pastes them into the target, for an editor that takes pasted images.

The files reach the page before anything is dispatched, so a file that expired or was released fails the input with `FILE_UNAVAILABLE` and nothing happens on the page. Without `limits.userActions` the input fails with `INPUT_UNAVAILABLE`. The site may still refuse a file, for example for its size; judge the result with `until` or `expect` as for any input. [Website features](website-features.md#post-with-photos-or-video) shows a whole composer with previews.

## Actionability

Before an input, the agent checks that the target can take it, and polls every 50 ms until it can or `timeoutMs` (default 0) runs out. The check scrolls the target into the middle of the view first.

| Reason | The target is |
| --- | --- |
| `detached` | no longer in the document. |
| `hidden` | without a box, `display: none`, or `visibility: hidden` or `collapse`. |
| `disabled` | `disabled`, inside a disabled fieldset, or `aria-disabled`. |
| `covered` | under another element at its center (its own label does not count). |

A failed check answers `failed` with `NOT_ACTIONABLE` and the reason in `reason`. Give `timeoutMs` when the target appears after an animation or a load. `force: true` skips the check; use it only for an element the website hides on purpose but still handles.

Other `NOT_ACTIONABLE` reasons come from the operation itself: `not-a-text-field` (`fill`), `not-editable` (`type`), `not-a-select` (`select`), `not-a-file-input` and `type-not-accepted` (`attachFiles`), and `editor-needs-trusted-input` (`type` into a rich text editor that ignores the editing command). A `check` whose control does not reach the wanted state answers `DEADLINE` with the reason `state-unchanged`.

## Fidelity

Taps, mouse clicks and long presses land on the centre of the target. `at` moves the point inside the target's box, as fractions of its width and height from its left and top edges: `{ x: 0.3 }` is 30 percent across and halfway down, and each fraction defaults to 0.5. A slider or progress bar that acts on the touch point needs it:

```ts
// Seek to 30 percent of the track.
await player.click(css("[data-testid=progress-bar]"), { gesture: "tap", at: { x: 0.3 } });
```

`click` takes `at` with `gesture: "tap"`, `gesture: "mouse"` or `input: "trusted"`; the default `gesture: "click"` calls the element's `click()`, which has no point, and fails with `INVALID_ARGUMENT` when given one. `longPress` always takes it. `x` and `y` must be numbers from 0 to 1, and any other field fails with `INVALID_ARGUMENT`. The actionability check still looks at the target's centre, so a point under another element is not refused; a trusted tap there reaches that element, as a finger would. A fraction of 1 lands on the far edge, just outside the box, so use a value a little below it.

Input is synthetic by default: the agent dispatches DOM events from the page. Synthetic events have `isTrusted` false, CSS `:hover` does not apply, and they give the page no user activation, so a website that checks any of these ignores them.

`input: "trusted"` asks the shell to send real Android input to the hidden context. It works for `click` (one touch tap, with no other `gesture` or `count`, at the centre or at `at`), `hover`, `unhover`, `type` and `press`.

```ts
if (genesis.limits.trustedInput) {
  await hn.hover(css(".menu-trigger"), { input: "trusted" });
  await hn.type(css("[contenteditable]"), "Hello", { input: "trusted" });
}
```

| | Synthetic | Trusted |
| --- | --- | --- |
| `isTrusted` | false | true |
| CSS `:hover` | no | yes |
| User activation | no | a tap or key gives it; hover does not |
| Rich text editors | often ignore it | work |
| Available | always | when `limits.trustedInput` is true and the context is not revealed |

Trusted input fails with `INPUT_UNAVAILABLE` when this Genesis cannot send it, and while the context is revealed, because the user is then looking at the website and applet input would pass as theirs. Use trusted input only where synthetic input does not work.

Trusted input has more limits:

- A key that would reach the clipboard fails with `INPUT_UNAVAILABLE`: `Control` or `Meta` with a one-character key (copy, paste, select all), and `Shift+Delete`.
- One trusted `type` takes at most 2000 characters; a longer text fails with `INVALID_ARGUMENT`.
- Trusted taps, keys and text are accepted only from a call whose operation is `click`, `longPress`, `fill`, `type`, `press`, `select`, `check`, `submit`, `attachFiles`, `run` or `invoke`. From any other call, such as a read or a wait, they fail with `INPUT_UNAVAILABLE`. Trusted hover works from any call.
- One call sends trusted input at most 64 times, hover included; the 65th fails with `INPUT_UNAVAILABLE`.
- Once another document has started loading in the context, the shell refuses trusted input with `CONTEXT_REPLACED`, so it never reaches the next page. The outcome is `unknown` with that code, like other input cut short by a navigation.
- An element inside a same-origin frame is tapped at its point on the top page, measured through every frame that contains it.
- For 5 seconds after trusted input, the page may not open a window or hand a link to another app, even when the user reveals it and taps. A `window` or `handoff` grant lifts this block for one request.

A trusted tap gives the page user activation, but a hidden page still may not go fullscreen, download, open a window, hand a link to another app or ask for the location. When the user taps a control in the applet for one of these, ask for a one-time grant from that tap's handler, then make the page do it:

```ts
await hn.allow("fullscreen");
await hn.click(css("button.fullscreen"), { input: "trusted" });
```

The page has 5 seconds to use the grant, once; see [One-time grants](interactions.md#one-time-grants) and the recipes in [website features](website-features.md).

## Evidence and outcomes

An input's result says what is known about its effect:

| Outcome | Meaning | What the UI does |
| --- | --- | --- |
| `observed` | The input ran and its evidence held. | Show the new state. |
| `failed` | Nothing reached the page. `code` and `reason` say why. | Safe to offer again. |
| `unknown` | Input reached the page, but its effect was not seen. | Never repeat it blindly; read the page or send the user to the website. |
| `cancelled` | Cancelled before any input reached the page. | Nothing happened. |

`noop: true` with `observed` means the wanted state already held and no input was sent, as with `check` on a box that is already checked. `completedSteps` and `partial` say how far a sequence got.

### `until`

`until` is evidence that the input worked on the same page: `{ target, state }` with `state` of `attached`, `visible`, `hidden` or `detached`, or `{ read }`, which holds when the value is truthy (a list, when it has a record). The agent waits for it after the input, until the call's budget runs out. Without `until`, an input that does not leave the page is `observed` once it ran.

```ts
const vote = css('[id="up_41234567"]');
const result = await hn.click(vote, { until: { target: vote, state: "hidden" } });
if (result.outcome === "unknown") await hn.read({ one: css("#hnmain"), fields: { ok: field.exists() } });
```

A missing `until` on an input whose effect matters makes `observed` mean only "the events were sent". Give evidence for every input that changes something.

### Confirmation from a tapped response

A changed page is weak evidence for a write: a site may draw the new state at once and roll it back when its server refuses. The strongest evidence is the site's own response to the write. The page module taps the write's URL, keeps the answer, and the command's `until` waits for it:

```ts
until: () => answer?.id === id,
deadlineMs: 8000,
```

The command then reads the answer back with a second command, or publishes each answer to a small list feed (a mutations log) that the data layer watches. A response that failed makes the write `failed`; no response within the deadline makes it `unknown`, and the UI neither repeats nor rolls back the write. [Page modules](page-modules.md#writes) has the whole command.

### `expect`

`expect` judges an input that leaves the page, by the page it lands on:

| Key | Meaning |
| --- | --- |
| `url` | The destination must match one of these guards. |
| `notUrl` | A destination matching one of these means the website refused: `failed` with `REJECTED`. |
| `read` | Read on the destination; it must be truthy. |

```ts
const login = await hn.submit(css("form[action=login]"), {
  expect: { url: [{ pattern: "/news" }, { pattern: "/" }], notUrl: [{ pattern: "/login" }] },
});
```

The client waits up to `limits.actionTimeoutMs` for the destination to bind. A destination that matches `url` and passes `read` is `observed`; one that matches `notUrl` is `failed` `REJECTED`; anything else is `unknown`. Without `expect`, an input that navigates answers `unknown`. Pass `navigates: true` on an input that leaves the page but is not `submit`, such as a click on a link.

### Bounded commands

`command(name, args?, options?)`, and `useBoundedCommand` in React, run a page module command and answer what a screen acts on:

| Outcome | Meaning |
| --- | --- |
| `done` | The page ran the command; `value` is what it returned. |
| `failed` | The page refused it (`code` says why), or it was cancelled (`CANCELLED`). |
| `retry` | Nothing is known to have happened; the user may try again. `code` is `NOT_READY` or `CONTEXT_REPLACED` (the page was not there), `UNKNOWN` (it may have run) or `DEADLINE` (no answer in time). |

The promise never rejects and settles within `deadlineMs`, at most and by default `limits.actionTimeoutMs`; an answer after that is ignored. `onNavigate: "retry"` runs a command that did not reach the page, because the page was not ready or was replaced, again on the next bound page within the deadline; the default `"cancel"` answers `retry` at once. A `NOT_READY` page that becomes ready without a new document does not run it again: the call waits for its deadline and answers `retry`. A command that reached the page is never sent twice. `invoke` and `useCommand` keep their `ActionResult` and take the same options; one cut short by the deadline answers `unknown` with `DEADLINE`.

```tsx
const loadMore = useBoundedCommand("loadMore");
const result = await loadMore(undefined, { deadlineMs: 5000 });
if (result.outcome === "failed") showError(result.message);
```

## Edge cases

| Situation | What happens |
| --- | --- |
| The page navigates during a read | The call fails with `CONTEXT_REPLACED`; the client sends it again to the next page within its budget. |
| The page navigates during an input | The input is judged by how far it got: not dispatched is `failed`; dispatched is `unknown` or judged on the destination with `expect`. It is never sent again. |
| The website re-renders an element | Locators resolve when the operation runs, so the new element is used. |
| A record's row is gone | `TARGET_NOT_FOUND`. |
| A single-page website changes route | A new view: watches send a snapshot of the new route, and watches whose `when` no longer matches go idle. |
| Infinite scroll | A command scrolls the page to its end or clicks the site's "more" control; the site requests the next page, and the module merges the tapped response into the feed. |
| The target is hidden, disabled or covered | `failed` with `NOT_ACTIONABLE` and the reason. |
| An input's effect is unknown | `unknown`. The SDK never repeats it. |
| The user double-taps an applet button | One input, one shared promise. |
| The website changes many rows at once | The agent batches changes and splits large patches. |
| A patch is lost or out of order | The client asks for a fresh snapshot. |
| The user goes Back | The watch shows its earlier copy as stale until the new snapshot. |
| The page never binds | The router shows the applet's error screen after `limits.documentReadyMs`, or the website with `onError: "website"`. |
| The website needs sign-in | A route with `requiresAccount` reports `auth`; protected fields are never read or written. |
| A link leads to an undeclared origin | No agent runs there; the page shows as the website. |
| The applet UI reloads | Every context gets `reset`, and watches open again when the contexts bind. |
| The applet resumes from the background | Every watch a screen has open asks for a fresh snapshot, except one whose `when` does not match the page now. |
| The content is in a cross-origin iframe or a closed shadow root | It cannot be read or targeted; `frame` reports `cross-origin-frame`. |
| A rich text editor ignores typing | `type` fails with `editor-needs-trusted-input`; use `input: "trusted"`. |
| A menu opens only on CSS `:hover` | Use `hover` with `input: "trusted"`. |
| An input makes the page open `alert`, `confirm`, `prompt` or a leave question | The page waits for the answer. The host does not count the time the dialog is open against the call, but the evidence still has its own clock, so a long dialog can end the input as `unknown` with `DEADLINE`. Genesis shows the dialog over the applet at once and the website stays hidden. See [Website dialogs](interactions.md#website-dialogs). |
| Too many inputs at once on one context | `failed` with `RATE_LIMITED`; nothing reached the page. Let the user tap again; never retry on a timer. |
| A picked file expired, was released or cannot be read | `attachFiles` fails with `FILE_UNAVAILABLE` before anything is dispatched. Ask the user to pick the file again. |
| The website refuses an attached file | The site's own error shows on the page; `until` does not hold, so the result is `unknown` with `DEADLINE`. Read the site's message and show it. |
| The website's scripts try to call Genesis | The agent removes the bridge before any website script runs, and the host checks every message's size and role. |
| The page's renderer stops | When Android ends a GeckoView page process to free memory, Genesis restores the page quietly. After a crash, or three such stops within a minute, Genesis closes the whole applet and shows the launcher; Reload opens it again where it was. |
