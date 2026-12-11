# Getting started

You need:

- Node 24.15.0 or later, as the packages' `engines` names;
- `adb` from the Android SDK platform tools;
- an Android emulator or device, with the Hacklet developer build installed as described below.

You do not need the Hacklet repository, Rust or the Android build tools. The tools and the SDK come from npm, and you can create the applet in any directory.

The tools are tested on macOS; Linux is expected to work; Windows is untested.

**Compatibility.** `hacklet` follows semver. The app accepts a bundle by its contract numbers, not by the `hacklet` version. Update `hacklet` when you want a fix or a feature. The contract numbers are the manifest schema, the bundle format, the protocol and the page control API; `check` reports a schema difference before you install, and `dev install` and `dev status` report any mismatch with the app. An applet's own version in its `package.json` belongs to you and is independent of both; see [publishing](publishing.md).

## Install the Hacklet developer build

Download `hacklet-<version>-developer.apk` from the [Hacklet releases page](https://github.com/nirvanacp/runtime/releases) and install it on your emulator or device:

```sh
adb -s <serial> install hacklet-<version>-developer.apk
```

`adb devices` lists the serials. The release build of Hacklet, `hacklet-<version>.apk`, refuses development installs, so you need this build to install an applet you are working on. It is a separate app, Hacklet Dev (`hacklet.nirvana.computer.dev`), so it installs beside the release build, with its own applets and sign-ins.

## Create

Start from a template:

```sh
npx hacklet applet create my-applet --origin https://example.com --name "Example"
cd my-applet
npm install
```

`npm install` installs the SDK, the tools and the template's other dependencies at the exact versions `create` wrote into `package.json`. From then on, run the tools as `npx hacklet applet` inside the applet.

`--template react` is the default. `--template vanilla` writes the same applet in TypeScript without a framework, through `connect` from `hacklet/sdk` and `createRouter` from `hacklet/sdk/router`. `--language javascript` writes either template with the types removed and no `tsconfig.json`. To use another framework, or a project you already have, add an `applet.json` whose `build` section names your build command and its output directory, as [frameworks](frameworks.md) describes.

Name the directory after the applet, with a short product name such as `hn-bookmarks` rather than the website's domain: one applet can span several websites. `create` derives the applet id from the directory name unless you pass `--id`. The id keys the applet's stored data and services, so keep the directory and the id the same, and never rename an existing id. In a collection of applets, the directory sits in the collection's root.

## Project layout

Lay out every applet this way. `create` writes the files marked in the last column; add the others as features need them.

| Path | Holds | The scaffold writes |
| --- | --- | --- |
| `applet.json` | The manifest, schema 6: origins, contexts, capabilities, and a `build` section that names the UI entry and the page module | One context `primary` at the origin |
| `src/main.ts` | Connects, creates the router with `decide`, creates the data layer, calls the renderer, and cleans up in `hacklet.onRetired` | Yes |
| `src/routes.ts` | The router's routes and overlay screens ([navigation](navigation.md#routes-in-code)) | One route `home` at `/` to screen `home` |
| `src/page.ts` | `definePageModule`: feeds, value readers, commands and `start` ([page modules](page-modules.md)) | One persisted list feed `links`, published by `start` from each document |
| `src/page/*.ts` | Normalizers and commands, one file per source or sort of page | `links.ts`, the feed's normalizer |
| `src/shared/*.ts` | Feed names, record types and pure helpers the page module and the data layer share | `types.ts` |
| `src/data/index.ts` | `createAppData`: the feed stores, derived stores and entity tables the screens read ([services and data](services-and-data.md#the-data-layer)) | One feed store over `links`, and `cachedOrAfter` |
| `src/data/presentation.ts` | `decide`: when the website shows ([navigation](navigation.md#when-the-website-shows)) | Yes |
| `src/data/actions.ts` | Writes: the queue, the overlays and the outcomes ([interactions](interactions.md#writes)) | No |
| `src/view/renderer.ts` | The renderer seam: the one input every UI takes | Yes |
| `src/ui/` | The renderer: the app shell, the data context, shared rows, skeletons, sheets | React: `app.tsx` and `data.ts` (`useData`); vanilla: `app.ts` |
| `src/screens/*.tsx` | One file per screen | React: `home.tsx` |
| `src/theme.css` | Tokens and base styles ([native feel](native-feel.md#tokens)) | Light and dark tokens, the space for the menu button, pressed states that change only opacity |
| `backend/` | An optional remote service ([services and data](services-and-data.md#declaring-a-service)) | No |
| `.specs/`, `.changelog/` | Applet records ([applet records](applet-records.md)) | Started; the current spec lists the compatibility values |
| `hacklet/`, `AGENTS.md`, `README.md` | This kit, and pointers to it and to the records | Yes |

Keep `src/page`, `src/page.ts`, `src/shared` and `src/data` free of any UI framework, of `hacklet/sdk/react` and of component files; `check` fails with `DATA_LAYER_INVALID` otherwise. The page module runs inside the website's page and is bundled apart from the UI; it shares types and pure helpers with the data layer through `src/shared`, never code with side effects. Extract a helper only after its second real use.

**The renderer seam.** The data layer and the router are the applet; the renderer only draws them. `src/view/renderer.ts` names the one input every renderer takes:

```ts
import type { Hacklet } from "hacklet/sdk";
import type { Router } from "hacklet/sdk/router";
import type { AppData } from "../data";

export interface RendererInput {
  hacklet: Hacklet;
  router: Router;
  data: AppData;
}

/** Draws the UI into `root` and calls `hacklet.ready()` after its first frame; the returned function removes it. */
export type Renderer = (root: HTMLElement, input: RendererInput) => () => void;
```

The React renderer puts `data` in a context that screens read with `useData()`, from the scaffold's `src/ui/data.ts`. Another framework replaces `src/ui` and `src/screens` and touches nothing else ([frameworks](frameworks.md#the-renderer-seam)).

## The first feed

The page module runs inside every website page the applet opens. Its `start` publishes feeds. The scaffold's site renders its links on the server, so the module reads each document once it is parsed, through a normalizer that turns the document into records keyed by address. A link's address can carry a session or form token in its query, and a feed never carries one out of the page, so the normalizer drops token-like query parameters and the fragment:

```ts
// src/page.ts
import { definePageModule, feed } from "hacklet/sdk/page";
import { readLinks } from "./page/links";
import { FEEDS } from "./shared/types";

export default definePageModule({
  readers: {
    // persist: Hacklet keeps the last copy and replays it at the next start, so the screen opens with it.
    [FEEDS.links]: feed({ persist: true, max: 100 }),
  },
  start(page) {
    page.onDocument(doc => page.feed(FEEDS.links).publish(readLinks(doc), { complete: true }));
  },
});
```

Where a site loads its records with its own requests, as most apps do, the module copies those responses instead with `page.net.tap`, and parses them with the same kind of pure normalizer ([page modules](page-modules.md#responses-as-a-source)).

The data layer opens a store over the feed, `feedStore<Link>(hacklet.context("primary"), FEEDS.links, { persist: true, scheduler })` in `src/data/index.ts` ([feed stores](services-and-data.md#feed-stores)), and the screen reads it:

```tsx
// src/screens/home.tsx
export function Home() {
  const links = useStore(useData().links);
  const { navigate } = useRouter();
  const open = (url: string) => navigate({ url });
  if (links.items.length === 0) {
    if (links.status === "error") return <p role="alert" className="notice">This page couldn't be read. {links.error?.message}</p>;
    return <p role="status" className="notice">{links.status === "ready" ? "No links on this page." : "Loading…"}</p>;
  }
  return (
    <ScrollMemory className="screen">
      <h1>Links</h1>
      <ul className="links">
        {links.items.map((link, i) => <LinkRow key={links.keys[i]} link={link} open={open} />)}
      </ul>
    </ScrollMemory>
  );
}
```

`LinkRow` is a `memo` row in the same file. The vanilla template draws the same snapshot in `src/ui/app.ts`. The scaffold's notices are placeholders: a real screen replaces them with a skeleton and the stale and error states of [native feel](native-feel.md#loaders-and-skeletons), and sizes its list and images as [performance](performance.md#lists-and-images) says.

## The first navigation

The scaffold opens a link with `navigate({ url })`, and the router decides what shows next: a URL with a route renders its screen at once, while its page loads, and any other URL shows the website itself. Writes, such as liking or replying, are page module commands that click the site's own control after proving the target ([interactions](interactions.md#writes)). [Navigation](navigation.md) covers routes.

## Develop

1. Inspect the website and write the brief in `.specs/current.md` ([product scope](product-scope.md)).
2. Declare origins and contexts in `applet.json` ([SDK reference](sdk-reference.md)), and the routes and screens in `src/routes.ts` ([navigation](navigation.md)).
3. Find where the site's data comes from (its own responses or its documents), and write the page module's feeds and normalizers ([page modules](page-modules.md)), the data layer's stores ([services and data](services-and-data.md#the-data-layer)), and the screens that read them, with their loading, stale and error states ([native feel](native-feel.md#screen-states)) and the rule for when the website shows ([navigation](navigation.md#when-the-website-shows)).
4. Add commands for what the person does on the website, proved and confirmed by the site's response ([interactions](interactions.md#writes)), and storage or a service for applet data ([services and data](services-and-data.md)).
5. Meet the speed budgets and measure them on the phone ([performance](performance.md)).

Add the smallest set of dependencies and capabilities the requested features need. Do not reduce features to avoid a dependency.

## Check, build, install

```sh
npm run check                                      # compatibility, manifest, TypeScript and the page module
npm run build                                      # writes dist/ with the bundle
npx hacklet applet dev install . --device emulator-5554 --application hacklet.nirvana.computer.dev
npx hacklet applet dev status my-applet --device emulator-5554 --application hacklet.nirvana.computer.dev
```

`npm run check` and `npm run build` run `hacklet applet check .` and `hacklet applet build .`. `--application` names the app to install into; without it, the device commands use `hacklet.nirvana.computer`, which is the release build, or a debug build made from the app's source. Set `HACKLET_APPLICATION_ID=hacklet.nirvana.computer.dev` in your shell to leave it out.

`check` compares the `schemaVersion` of `applet.json` with the one the tools read and fails with `APPLET_INCOMPATIBLE` on a difference, naming the side to update. It then validates the manifest against schema 6, type-checks the project (the `build.check` command, or `tsc` when there is a `tsconfig.json`), and bundles and imports the page module that `build.page` names. Importing runs the applet's code, so check only applets you trust. It enforces the framework-free folders of the [project layout](#project-layout). `check` and `build` warn, without failing, when the page script is over 100 KiB gzip or the UI's JavaScript is over 350 KiB gzip.

`build` bundles the UI and the page module into `dist/`. `--debug` sets the constant `__HACKLET_DEBUG__` to `true` instead of `false` in the code esbuild bundles (the page script, and the UI when `build.foreground` names an `entry`), so code guarded by `if (__HACKLET_DEBUG__)` stays in the build. A project's own UI build command does not see it. `dev install` takes the applet directory (it uses `dist/`) or a build output directory. It does not build, so run `build` first. It copies the bundle to the developer build, which applies it without restarting Hacklet, and reports the accepted revision or the rejection reason, including an incompatible SDK. `dev status` lists the installed applets with their status and, given an id, its last install receipt. Every command accepts `--json`; device commands accept `--adb <path>` and `--application <id>`. Release builds install only the applets bundled into the APK and published releases that people add from GitHub ([publishing](publishing.md)).

To sign in once on your laptop instead of on the phone, start Chrome with a separate profile and a DevTools port (`chrome --user-data-dir=<directory> --remote-debugging-port=9222`), sign in to the applet's websites there, and run `npx hacklet applet dev cookies . --device <serial> --application hacklet.nirvana.computer.dev`. It copies only the cookies of the manifest's origins into the developer build and reports counts per domain. Websites can treat imported cookies as a new sign-in and email the account about it, and Google sign-ins do not transfer. Partitioned cookies are not imported. Reload websites that were already open from the Hacklet menu.

## Working in a workspace

This section is for Hacklet platform developers, who change the framework and applets side by side. Applet builders skip it.

A workspace is a folder that holds the framework checkout, the runtime checkout and an `applets/` folder of applet repositories, each its own git repository:

```
<workspace>/
  hacklet/    this repository
  runtime/    the app's repository
  applets/    applet repositories, at any depth; a repository holds one applet or several
```

```sh
(cd hacklet && npm install)                                           # the framework's own dependencies
node hacklet/scripts/link-framework.mjs applets/<repository>          # install a packed copy of hacklet/packages/hacklet into the repository
node hacklet/scripts/link-framework.mjs applets/<repository> --ensure # the same, only when the package's sources changed
node hacklet/scripts/link-framework.mjs applets/<repository> --unlink # npm ci, back to the npm versions
node hacklet/scripts/applet-servers.mjs applets/<repository> [--device <serial>] [--check | --stop]
```

`link-framework` replaces the npm copy of `hacklet` in the repository's `node_modules` with a packed copy of the checkout's `hacklet/packages/hacklet` without changing `package.json` or the lockfile; a debug build of the app runs it by itself for the applets it bundles when the package's sources changed. `publish` refuses tools and an SDK that differ from the lockfile, so run `--unlink` before publishing. `applet-servers` starts, checks or stops the computer-side backends an applet declares, and has nothing to do for servelets, which run on the phone.
