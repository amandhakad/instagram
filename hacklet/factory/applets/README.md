# Hacklet applet factory

Build an application around the websites you use. Describe the screens and behavior you want to a coding agent; the agent uses this kit to write the page code, the custom UI and the application data. You do not need to know how Hacklet's Android or Rust code works.

An applet is a web UI, in any web framework, over one or more live website sessions. Its page module copies the responses the site's own page receives, or parses the documents it loads, and publishes them as small records in feeds; the applet never sends requests of its own to the site. A data layer holds the feeds, and the UI renders them as native-feeling screens. Writes run as commands that click the site's own controls on the hidden page, shown at once and confirmed by the site's response. Pages the applet does not customize appear as the website itself, in the same session and history.

Example request to an agent:

> Read hacklet/AGENTS.md. Build an app for https://example.com with [desired features or design].

## Guides

| Need | Read |
| --- | --- |
| Give a coding agent its instructions | [AGENTS.md](AGENTS.md) |
| Requirements, defaults and how to resolve conflicts | [Rules](guides/rules.md) |
| Keep the intended app and resolve ambiguous requests | [Product scope](guides/product-scope.md) |
| Create, build and install an applet; the project layout | [Getting started](guides/getting-started.md) |
| Turn the site's responses and documents into feeds; locators, reads and watches | [Page modules](guides/page-modules.md) |
| Move between screens, tabs and the website; when the website shows | [Navigation](guides/navigation.md) |
| Writes, commands and inputs; attach, save, share, fullscreen and website dialogs | [Interactions](guides/interactions.md) |
| Look and feel: screen states, skeletons, motion, design and the acceptance checklist | [Native feel](guides/native-feel.md) |
| Start the UI from working theme, feedback, skeleton and refresh code | [UI kit](guides/ui-kit.md) |
| Open fast, stay cheap, and read the debug log | [Performance](guides/performance.md) |
| The data layer, stored records, backends and notifications | [Services and data](guides/services-and-data.md) |
| Give the app its own backend on the phone, with a database | [Servelets](../servelets/README.md) |
| Check and debug the result | [Verification](guides/verification.md) |
| Look up a client method, hook, router option or manifest field | [SDK reference](guides/sdk-reference.md) |
| Build the UI with another framework or an existing project | [Frameworks](guides/frameworks.md) |
| Implement a client in another language from the message format | [Protocol](guides/protocol.md) |
| Keep applet specs and change records | [Applet records](guides/applet-records.md) |
| Publish versions that people add from GitHub | [Publishing](guides/publishing.md) |
| Sign in to test accounts during checks | [Test accounts skill](skills/hacklet-test-accounts/SKILL.md) |
| Pick an agent skill | [Skills](skills/README.md) |

Agents work from an ordinary product request. They ask focused questions when unresolved intent would change the result and choose routine implementation details themselves. These instructions reduce avoidable mistakes; they cannot overcome missing website access or a capability the host does not have.

## What is available

This kit comes from the `hacklet` package it was released with, and matches its contract numbers: manifest schema 6, bundle format 3, protocol 3 and page control API (`adapterApi`) 1. `kit.json` in an exported copy records the `hacklet` version and the numbers. The Hacklet app accepts a bundle by these numbers, not by the `hacklet` version: it refuses an applet built for other numbers, and the tools report the difference; an applet built for an older protocol shows "Needs update" until it is rebuilt with a current `hacklet`.

The `hacklet applet` CLI creates, checks and builds applets with Node only. The developer build of the app, Hacklet Dev, accepts development installs over adb and applies them without restarting ([getting started](guides/getting-started.md)). Release builds install applets bundled into the APK and applets that people add from a public GitHub repository, whose releases CI rebuilt and compared with the committed build ([publishing](guides/publishing.md)). Publisher signing is not available.

## Handing the kit to another coding agent

`hacklet applet create` puts the kit in the new applet's `hacklet/` directory: the framework's `AGENTS.md` and `README.md`, the whole `factory/` tree and `kit.json` with the matching versions. `hacklet applet kit export --out <new-directory>` writes the same kit anywhere else. Give the agent the path to the kit's `AGENTS.md`; do not assume it finds the kit on its own. An agent without skill support can read a `SKILL.md` as plain instructions. Skills link to the guides, so never hand over a skill file without the tree.

The recipient installs `hacklet` from npm with `npm install` in the applet, and Hacklet Dev from the app's releases page. Neither the framework repository nor Rust or Android compilers are needed to create, build or install an applet.
