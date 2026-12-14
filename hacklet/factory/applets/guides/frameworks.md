# Frameworks

The UI of an applet is an ordinary web app. Hacklet loads its HTML file from the bundle into the UI WebView, and the app talks to Hacklet through `hacklet/sdk`. Any framework that builds to static HTML, JavaScript and CSS works. This guide covers the two ways `hacklet applet build` builds a UI, what it checks in the output, and a complete Vite and Vue applet.

The page side and the data layer do not change with the framework. `page.js` is always built by the tool from the page agent and the optional `build.page` module, which stays plain TypeScript (see [page modules](page-modules.md)), and the data layer in `src/data` uses no UI framework.

## Two templates

`hacklet applet create <dir> --id <id> --origin https://host` writes a working applet from one of two templates.

| Template | UI entry | What it uses |
| --- | --- | --- |
| `react` (the default) | `src/main.tsx` | React through `mount` and the hooks of `hacklet/sdk/react` |
| `vanilla` | `src/main.ts` | TypeScript without a framework, through `connect` from `hacklet/sdk` and `createRouter` from `hacklet/sdk/router` |

Both templates use `build.foreground: { entry }`, so the tool bundles the UI with esbuild and no other build tool is needed. Start from `vanilla` when you plan to bring another framework and want a small example of the client and router without React.

## The renderer seam

Keep normalized records and action outcomes serializable. Page readers and stores own no components, DOM references or callbacks in their record values. A renderer subscribes, reads stable snapshots and sends user intents. Keep framework and language bindings out of the wire format. See [ordered delivery](protocol.md#ordered-delivery) when implementing a binding.

Both templates write the same page module (`src/page.ts`, `src/page`), shared types (`src/shared`) and data layer (`src/data`), and differ only in the renderer (`src/ui` and, for React, `src/screens`). `src/view/renderer.ts` names the one input a renderer takes, `{ hacklet, router, data }`, and `src/main.ts` calls it ([patterns](getting-started.md#project-layout)). To use another framework, replace `src/ui` and `src/screens` with a renderer of that type and leave everything else as it is. `check` refuses a UI framework import in `src/data`, `src/shared`, `src/page` or `src/page.ts` (`DATA_LAYER_INVALID`), so the seam stays real.

A renderer subscribes to the stores it draws (`subscribe` and `getSnapshot`, the shape React's `useSyncExternalStore` and most frameworks' external stores take) and to the router. Stores that share the data layer's scheduler change together once per frame, so a renderer draws at most once per frame.

## Two ways to build the UI

The `build` section of `applet.json` names how the UI is built. It never enters the bundled manifest.

### A source entry

```json
"build": { "foreground": { "entry": "src/main.tsx" }, "page": "src/page.ts" }
```

The tool bundles `entry` with esbuild into `foreground.js`, as a classic script (format `iife`, target ES2022, the automatic JSX runtime). CSS that the code imports becomes `foreground.css`. Imported `.svg`, `.png` and `.woff2` files are written as `assets/<name>-<hash>`, and the applet's own `assets/` directory is copied into the bundle as it is. The tool then writes the HTML file that `foreground.entry` names, with a `<div id="root">`, the CSS and the script. You do not write an HTML file in this mode.

Because the script is classic, top-level `await` does not work. Wrap startup in an async function, as both templates do. Other file types, such as `.jpg` or `.ttf`, need a file in `assets/` referenced by a relative URL.

### A project build command

```json
"build": { "foreground": { "command": "npx vite build", "dir": "web" } }
```

The tool runs `command` in the applet directory through the shell, then takes every file in `dir` as the UI. `dir` must exist after the command runs, stay inside the applet directory and not be inside `backend/`. The HTML file that `foreground.entry` names (usually `index.html`) must be at the top of `dir`. Use this form for Vite, a framework's own CLI, or a project you already have.

Pick an output directory other than `dist/`. `hacklet applet build` writes its own output to `dist/` and refuses to replace a directory it did not create. Add the output directory to `.gitignore`.

### Type checking

`hacklet applet check` type checks the applet. When `build.check` is declared, that command runs instead of `tsc`, for example `"check": "npx vue-tsc --noEmit"`. Otherwise `tsc -p tsconfig.json --noEmit` runs when the applet has a `tsconfig.json`, and no type check runs when it has neither. `check` does not run the foreground build command; `build` runs `check` first and then the command.

## What the build checks

`hacklet applet build` refuses a UI that Hacklet could not serve. Each check fails with a message that names the file.

| Check | Rule |
| --- | --- |
| Relative URLs | The build refuses a built file that references a path starting with `/`: an HTML `src`, `href` or `srcset` entry, a CSS `url(/…)` or a JS import specifier. The check reads the built text, so a URL assembled at run time escapes it. Hacklet serves the UI from a revision directory, so every URL must be relative. A Vite project sets `base: "./"`. |
| File names | Every path segment uses only `A-Z a-z 0-9 . _ -`, does not start with a dot, and is at most 256 characters. A build that writes `.vite/` or other dot directories into the output fails. |
| No symlinks | The output directory may not contain symbolic links. |
| Reserved names | The UI may not write `page.js` or `bundle.json`, and no two files may share a path. |
| Required files | The bundle must contain the HTML file that `foreground.entry` names (usually `index.html`) and `page.js`. |
| Size | The import file that `dev install` and the APK carry must stay under 64 MiB, with binary files encoded as base64. |

Run `npx hacklet applet build .` and read `dist/revision/` to see exactly what Hacklet will load.

## Routing

Hacklet decides which screen shows from the website's URL in each context, not from the UI's own URL. The UI document always stays at its HTML file. Render screens from `hacklet/sdk/router` (`router.screen()` returns `{ key, id, params, context, overlay }`) or from `useRouter` in React. A framework router that reads or writes `location.pathname` or the hash does not see the website's navigation and breaks Back, so do not use one for screens. If a component library needs a router instance, give it an in-memory history.

State that should survive Hacklet recreating the UI goes through `hacklet.save({ app })` and comes back in `hacklet.saved`, and the router saves its own state. See [navigation](navigation.md).

## Components, styles and assets

- Any component library that runs in a browser bundle works. Check that it renders well at phone width and respects the system color scheme, and follow [native feel](native-feel.md#design) for the rest.
- Import CSS from the code, or use a CSS framework that runs at build time. In the source entry mode, imported CSS ends up in `foreground.css`.
- Ship fonts, icons and images inside the bundle so the applet does not depend on a third-party server. In Vite, files in `public/` are copied to the output directory and imported files are hashed into `assets/`.
- Keep the UI small. Every file is in the import file, and the first layout should not wait on large scripts.

## Vite and Vue

This applet is the `vanilla` template with its renderer replaced by Vue. The page module, the shared types and the data layer stay exactly as `create` wrote them; only `src/ui` changes, as [the renderer seam](#the-renderer-seam) promises.

```sh
npx hacklet applet create hn-vue --id hn-vue --origin https://news.ycombinator.com --template vanilla
cd hn-vue
npm install --save-exact vue
npm install --save-exact --save-dev vite @vitejs/plugin-vue vue-tsc
```

```text
hn-vue/
  applet.json
  vite.config.js
  index.html
  src/main.ts            unchanged: connect, router, data layer, render
  src/page.ts, src/page/, src/shared/, src/data/, src/view/   unchanged
  src/ui/app.ts          the Vue renderer
  src/ui/App.vue         the app and its home screen
  src/env.d.ts           lets TypeScript import .vue files
```

`applet.json` keeps the page module and builds the UI with Vite:

```json
"build": {
  "foreground": { "command": "npx vite build", "dir": "web" },
  "page": "src/page.ts",
  "check": "npx vue-tsc --noEmit"
}
```

`vite.config.js` makes every URL relative and writes to `web/`:

```js
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  base: "./",
  plugins: [vue()],
  build: { outDir: "web", emptyOutDir: true },
});
```

`index.html` is Vite's entry. Vite rewrites the script path relative to `base` in the built file:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <title>HN Vue</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

`src/ui/app.ts` is the renderer. It takes the same input as every renderer and reports the first painted frame:

```ts
import { createApp } from "vue";
import type { Renderer } from "../view/renderer";
import App from "./App.vue";

export const render: Renderer = (root, input) => {
  const app = createApp(App, { ...input });
  app.mount(root);
  requestAnimationFrame(() => requestAnimationFrame(() => input.hacklet.ready()));
  return () => app.unmount();
};
```

`src/ui/App.vue` follows the router and the links feed store, and draws the home screen when the router picks it. Any other URL shows the website itself:

```vue
<script setup lang="ts">
import { onUnmounted, shallowRef } from "vue";
import type { RendererInput } from "../view/renderer";

const props = defineProps<RendererInput>();
const screen = shallowRef(props.router.screen());
const links = shallowRef(props.data.links.getSnapshot());
const stops = [
  props.router.subscribe(() => { screen.value = props.router.screen(); }),
  props.data.links.subscribe(() => { links.value = props.data.links.getSnapshot(); }),
];
onUnmounted(() => { for (const stop of stops) stop(); });

// The destination's route decides what shows: a URL without a screen shows the website.
const open = (url: string) => props.router.navigate({ url });
</script>

<template>
  <main v-if="screen?.id === 'home'" class="screen">
    <p v-if="links.items.length === 0 && links.status === 'error'" role="alert" class="notice">This page couldn't be read.</p>
    <p v-else-if="links.items.length === 0" role="status" class="notice">{{ links.status === "ready" ? "No links on this page." : "Loading…" }}</p>
    <ul v-else class="links">
      <li v-for="(link, i) in links.items" :key="links.keys[i]">
        <button type="button" @click="open(link.url)">{{ link.text || link.url }}</button>
      </li>
    </ul>
  </main>
</template>
```

`src/env.d.ts` declares `.vue` files for TypeScript:

```ts
declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<object, object, unknown>;
  export default component;
}
```

Build and install it:

```sh
npx hacklet applet build .
npx hacklet applet dev install . --device <serial> --application hacklet.nirvana.computer.dev
```

A larger Vue applet keeps one `.vue` file per screen in `src/screens` and a shared component per row. The feed stores, presentation and writes stay in `src/data`, which `check` keeps free of Vue. The full API is in the [SDK reference](sdk-reference.md).

## Debugging the UI

On a debuggable Hacklet build, the UI WebView and the website WebViews appear in Chrome's remote inspector at `chrome://inspect`. Open the UI to read its console and inspect its layout, and open a website page to try locators against the live page. When the applet's websites run on GeckoView, inspect them from desktop Firefox's `about:debugging` over USB instead.
