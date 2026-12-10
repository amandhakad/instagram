# Genesis applet factory

Build an application around the websites you use. Describe the screens and behavior you want to a coding agent; the agent uses this kit to write the page code, the custom UI and the application data. You do not need to know how Genesis's Android or Rust code works.

An applet is a web UI, in any web framework, over one or more live website sessions. Its page module copies the responses the site's own page receives, or parses the documents it loads, and publishes them as small records in feeds; the applet never sends requests of its own to the site. A data layer with no UI framework holds the feeds, and the UI renders them as native-feeling screens. Writes run as commands that click the site's own controls on the hidden page, shown at once and confirmed by the site's response. The applet keeps applet records and talks to an optional backend. Pages the applet does not customize appear as the website itself, in the same session and history. Genesis runs the websites, draws the floating Genesis menu button and the website bar, and passes Android Back to the UI. The router helper shows the website only as the applet's `decide` rule says: when the person is signed out, asks for it, or opens a page the applet does not customize.

Example request to an agent:

> Read let/AGENTS.md. Build an app for https://example.com with [desired features or design].

## Read this first

| Need | Read |
| --- | --- |
| Give a coding agent its instructions | [AGENTS.md](AGENTS.md) |
| Make the applet feel like a native app: the bar, the order of work and the acceptance checklist | [Native feel](guides/native-feel.md) |
| Start the UI from working theme, motion, feedback, skeleton and refresh code | [UI kit](guides/ui-kit.md) |
| Requirements, defaults and how to resolve conflicts | [Rules](guides/rules.md), [defaults](guides/defaults.md) |
| Keep the intended app and resolve ambiguous requests | [Product scope](guides/product-scope.md) |
| Create, build and install an applet | [Getting started](guides/getting-started.md) |
| Look up a client method, a hook, a router option or a manifest field | [SDK reference](guides/sdk-reference.md) |
| Turn the site's responses and documents into feeds, and write commands | [Page modules](guides/page-modules.md) |
| Run inputs on pages: locators, operations, evidence and watches | [Page control](guides/page-control.md) |
| Build the UI with another framework or an existing project | [Frameworks](guides/frameworks.md) |
| Implement a client in another language from the message format | [Protocol](guides/protocol.md) |
| Move between screens, tabs and the website | [Navigation](guides/navigation.md) |
| Make buttons perform website actions | [Interactions](guides/interactions.md) |
| Post with photos, save, share, play fullscreen and open apps inside the applet, and how Genesis asks the user a website's dialogs | [Website features](guides/website-features.md) |
| Show loading, stale and error states, and the switch to the website | [Presentation](guides/presentation.md) |
| Animate screen changes, loaders and the feedback after each tap | [Motion](guides/motion.md) |
| Lay out an applet's code: the data layer, the renderer seam and screens | [Patterns](guides/patterns.md) |
| Match the source product's mobile design | [Design](guides/design.md) |
| Store records or connect a backend | [Services and data](guides/services-and-data.md) |
| Give the app its own backend on the phone, with a database | [Servelets](../servelets/README.md) |
| Make screens open fast and read the applet's debug log | [Patterns](guides/patterns.md#performance), [verification](guides/verification.md#diagnosing) |
| Check and debug the result | [Verification](guides/verification.md) |
| Sign in to test accounts during checks | [Test accounts skill](skills/genesis-test-accounts/SKILL.md) |
| Keep applet specs and change records | [Applet records](guides/applet-records.md) |
| Publish versions that people add from GitHub | [Publishing](guides/publishing.md) |
| Pick an agent skill | [Skills](skills/README.md) |

Agents work from an ordinary product request. They ask focused questions when unresolved intent would change the result and choose routine implementation details themselves. A short product brief and real acceptance journeys keep incremental work aligned. These instructions reduce avoidable mistakes; they cannot overcome missing website access or a capability the host does not have.

## What is available

This kit matches the SDK and tools it was released with, manifest schema 6, bundle format 3, protocol 2 and page control API (`adapterApi`) 1. `kit.json` in an exported copy records the exact versions. Applets have up to three website contexts (one by default, the others started lazily), a UI built with any web framework over a framework-free data layer, a page module with feeds, value readers and desired-state commands, routes and overlay screens declared in code through the router helper, applet document storage and declared HTTPS services. Genesis refuses an applet built for other versions, and the tools report the difference: an applet built before protocol 2 shows "Needs update" until it is rebuilt with the current SDK.

The `let-applet` CLI (also installed as `genesis-applet`) creates, checks and builds applets with Node only. The Genesis developer build, Genesis Dev, accepts development installs over adb and applies them without restarting; [getting started](guides/getting-started.md) says where to download it. Release builds install applets bundled into the APK and applets that people add from a public GitHub repository, whose releases CI rebuilt and compared with the committed build ([publishing](guides/publishing.md)). Publisher signing does not exist yet.

## Handing the kit to another coding agent

`let-applet create` puts the kit in the new applet's `let/` directory: Let's `AGENTS.md` and `README.md`, the whole `factory/` tree and `kit.json` with the matching versions. `let-applet kit export --out <new-directory>` writes the same kit anywhere else. Give the agent the path to the kit's `AGENTS.md`. Do not assume the agent discovers it on its own. An agent without skill support can read a `SKILL.md` as plain instructions. Skills link to the guides, so never hand over a skill file without the tree.

The recipient installs the matching SDK and tools from npm with `npm install` in the applet, and the Genesis developer build from the Genesis releases page. Neither the Genesis repository nor Rust or Android compilers are needed to create, build or install an applet.
