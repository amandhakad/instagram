# Applet rules and choices

Every rule an applet follows is indexed here, with a link to the one section that owns it. A product requirement describes the app the user asked for; a Hacklet requirement describes what makes an applet work on the platform. Classify each one separately.

| Class | Meaning | Response |
| --- | --- | --- |
| Requirement | Platform compatibility, correctness, a data boundary, or a mandatory authoring or verification step | Follow it. If the user's request contradicts it, explain the consequence and offer workable alternatives before building the dependent part. Consent cannot create a capability the host lacks. |
| Default | Initial product or UI behavior when nobody chose otherwise | Apply it automatically. A compatible explicit choice wins, however brief. Record the override in the [current spec](applet-records.md). |
| Best practice | Preferred maintainable engineering | Follow it unless the user overrides it compatibly. Record material departures; no approval needed. |

Read the latest request, local instructions, `.specs/current.md`, relevant decisions and the code itself. Explicit choices survive kit updates; a vague request to "make it look better" does not revoke them, and a kit update does not authorize redesigning existing apps. Split a mixed instruction into its visual preference and its correctness obligation.

## Requirements

| ID | Obligation | Owner |
| --- | --- | --- |
| requirement-compatibility | The manifest schema, SDK and tools match the host's compatibility values; public imports only (`hacklet/sdk`, `/page`, `/data`, `/router`, `/react`, `/gestures`) | [SDK reference](sdk-reference.md) |
| requirement-session-projection | Data comes only from the site's own responses and documents, normalized by the page module into bounded feeds; the applet never sends its own requests to the site and acts only through the site's controls | [Session projection](#session-projection) |
| requirement-data-layer | `src/page`, `src/shared` and `src/data` import no UI framework; screens reach data only through the renderer seam | [Getting started](getting-started.md#project-layout) |
| requirement-route-policy | Exact origins, a route table in code and an explicit `decide`; a routed page shows its screen while loading, ready and on error; the website never shows on a timer, a slow page or an error | [Navigation](navigation.md#when-the-website-shows) |
| requirement-loading-evidence | A feed publishes only records it recognized and is `complete` and empty only when the site says so; a `value()` reader returns a truthy value only from content it recognized | [Page modules](page-modules.md#feeds) |
| requirement-instant-taps | A tap shows its pressed state within a frame and its destination before the hidden page answers; nothing is awaited before `navigate` | [Navigation](navigation.md#opening-a-screen), [performance](performance.md#budgets) |
| requirement-performance-budgets | The applet meets the budgets: `screen.shown` at most 100 ms, records painted within 0.3 s at the median, cached rows no later than the official app, no idle cost | [Performance](performance.md#budgets) |
| requirement-real-interactions | A control performs the action its label names, against the current entity and account, reports the observed outcome, and never retries an uncertain one | [Interactions](interactions.md#writes) |
| requirement-engine-neutral | Websites run in WebView or GeckoView as the user chooses; page modules never branch on the engine or user agent, and fall back to documents where response taps are unsupported | [Page modules](page-modules.md#website-engines) |
| requirement-user-paced-writes | Every write to a website comes from one user tap; no loops, no background writes; bulk work uses the site's own bulk control | [Interactions](interactions.md#user-paced-writes) |
| requirement-user-tap-actions | File picks, saves, shares, opening another app, enabling notifications and one-time grants start only from a tap handler, one per tap | [Interactions](interactions.md#user-actions-and-grants) |
| requirement-website-dialogs | A website's `alert`, `confirm`, `prompt` or leave question reaches the user unchanged and only the user answers it | [Interactions](interactions.md#website-dialogs) |
| requirement-protected-fields | The applet never reads or enters passwords, hidden inputs, one-time codes or card data | [Interactions](interactions.md#protected-fields) |
| requirement-data-integrity | Stable keys, one authoritative store per record type, revision checks, credentials outside the bundle; website state is never copied into applet storage; sign-out calls `hacklet.forgetCached()` | [Services and data](services-and-data.md) |
| requirement-accessible-navigation | Semantic labels, focus, 4.5:1 contrast, 200% text, 48 dp touch targets and working Back | [Native feel](native-feel.md#accessibility) |
| requirement-records | Current intent, decisions and change outcomes live in applet records | [Records](applet-records.md) |
| requirement-honest-verification | Static, synthetic and live evidence stay apart; blocked journeys stay visible; no unrequested posts, messages, purchases or account changes | [Verification](verification.md) |
| requirement-operator-startup | Backend start commands are maintained; services start only when the user asks | [Services and data](services-and-data.md#local-startup-and-ports) |

## Defaults

Apply these to new apps. When customizing, keep existing explicit choices and change only what was requested.

| ID | Default | Owner |
| --- | --- | --- |
| default-ui-foundation | Start from the UI kit, with its tokens set to the product's look | [Native feel](native-feel.md#order-of-work) |
| default-mobile-identity | Follow the product's mobile app; its mobile website where there is no app | [Native feel](native-feel.md#choose-the-reference) |
| default-platform-menu | The shell draws the menu button and the website bar; the applet keeps the corner clear and sets `shell.accent` and `shell.icon` | [Native feel](native-feel.md#the-shell) |
| default-primary-navigation | One bottom tab bar for the main sections; reselecting a tab returns to its start, then scrolls to the top | [Native feel](native-feel.md#the-shell), [navigation](navigation.md#tabs-and-overlay-screens) |
| default-theme-and-layout | Token colors in light and dark, compact readable density, opaque panels | [Native feel](native-feel.md#tokens) |
| default-pending-skeletons | Destination-shaped skeletons only while nothing is known; kept data shows at once as `stale` | [Native feel](native-feel.md#loaders-and-skeletons) |
| default-instant-destination | A destination shows its screen and skeleton at once while its page loads | [Native feel](native-feel.md#screen-states) |
| default-motion-and-feedback | Directional screen changes, pressed states, optimistic toggles, toasts with Undo, delayed progress | [Native feel](native-feel.md#motion) |
| default-website-cue | Controls that show the website carry the external-arrow cue | [Native feel](native-feel.md#controls-and-feedback) |
| default-refresh | Native scrolling. Opt in to pull when the product needs refresh, and give it a labeled button too | [Native feel](native-feel.md#pull-to-refresh) |
| default-transient-dismissal | Back closes the open menu, sheet or dialog first | [Native feel](native-feel.md#sheets-drawers-and-modals) |
| default-keyboard-safe-sheets | Close, Cancel and the confirming action stay reachable with the keyboard open | [Native feel](native-feel.md#sheets-drawers-and-modals) |
| default-attachment-preview | Picked files show as thumbnails with Remove, the count and the site's limit | [Native feel](native-feel.md#composers-and-attachments) |

A user may turn a skeleton into a spinner or reduce screen motion; the accessible status, honest states and feedback after each action stay. The website cue's look may change; the rule that the website opens only on explicit intent may not.

## Best practices

| ID | Practice | Owner |
| --- | --- | --- |
| practice-focused-modules | Separate normalizers, page module feeds and commands, the data layer, screens and backend calls; abstract only after real reuse | [Getting started](getting-started.md#project-layout) |
| practice-bounded-work | Bounded feeds, small records, one render per frame, a cheap hidden page, no `check` size warnings | [Performance](performance.md#architecture-for-speed) |
| practice-small-dependencies | The smallest useful dependency and capability set, without shrinking the requested scope | [Getting started](getting-started.md#develop) |
| practice-scoped-diagnosis | Inspect evidence, find the owning component, verify the changed journeys; `hacklet.debug` fields carry names, counts, durations and codes, never user content | [Verification](verification.md#diagnosing) |

## Session projection

Choose the owner before the source. A public story and the viewer’s vote have different lifetimes even when they appear in the same row. Keep account fields in memory and discard them at an account boundary. The page provides evidence, the framework-free data layer reconciles it, and the screen owns only presentation state. Use [feed updates](services-and-data.md#feed-stores) for identity and coverage and [writes](interactions.md#writes) for recovery.

- Each context is a live website session the user could also see directly. The page module (`build.page`) copies the responses the site's own page receives and parses the documents it loads, normalizes them into records and publishes them as feeds; the data layer holds them in feed stores, and the UI renders them ([page modules](page-modules.md#the-data-path)). Pages without a route, sign-in, and pages the person asked to see show as the website itself.
- The applet never sends its own requests to the site. It reads only what the site's page fetched for itself, so the site sees the same traffic as from its own website.
- Page modules have no storage, services or navigation of their own, never read the website's own JavaScript objects, and are synchronous apart from their commands. `check` refuses the rest ([page modules](page-modules.md#what-check-enforces)).
- A page module never executes code taken from the page, never publishes whole responses or DOM trees, and never returns HTML, cookies, form tokens or credentials. Publish the smallest record a screen needs: text, numbers, validated URLs and ids.
- The UI renders website strings as text. Rich text uses an applet-defined model of text runs, links and emphasis, never upstream HTML. Validate link and media URLs before use.
- A route match permits reading; it does not prove the page holds valid content. Sign-in pages, challenges, error pages and changed markup can appear at any declared URL, so a normalizer publishes only records it recognized, and a `ready` reader needs positive evidence.
- A normalizer never publishes a promoted or sponsored entry as an ordinary record. Skip it, or publish it with a field the screen draws as the site's own label, and record the choice in the current spec.

## Conflicts and questions

Name the requested behavior, the rule it hits, the concrete consequence and two or three workable choices. Example: "Reading the vote state from a script variable would break, because a page module sees only the site's responses and the page's DOM. Should I take the state from the response the site already loads, or drop the vote count from this screen?" Offer a platform capability request when that is the real gap. Never offer to ignore a runtime constraint; a process waiver does not waive data or runtime guarantees.

Ask only about unresolved product intent, requirement conflicts, or access and fallback choices. Choose selectors, module names and spacing yourself. Continue independent work while waiting. Silence is not approval. Missing sign-in, tools or device access blocks the affected acceptance; it does not approve a smaller app or synthetic data in its place.

## Shared intent

Judge the whole request for intent that covers every applet, such as "every applet should do this" or "make this standard whenever we build apps". Clear all-applet intent authorizes updating the factory guidance that owns the topic, without the user saying "update the factory". Classify the rule, compare it with the existing guidance, update its one canonical place, and reconcile skills and verification with it. A visual preference does not become a runtime requirement because the user said "must".

If the guidance already covers the rule, do not duplicate it. If it is unclear whether the user means this applet or all applets, ask: "Should this become the default for all applets, or apply only here?" A reusable fix or a repeated local request is not enough. Do not change unrelated applets or erase their local overrides. Site selectors and business rules stay local. In an exported kit, update only the available copy and say so; nothing flows upstream automatically.
