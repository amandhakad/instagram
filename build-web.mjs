import { cp, lstat, mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename } from "node:path";
import manifest from "./applet.json" with { type: "json" };

// Use the exact compiler the installed kit uses for its source-entry builds.
const { build } = createRequire(import.meta.resolve("hacklet/sdk"))("esbuild");
const outdir = manifest.build.foreground.dir;
const result = await build({
  entryPoints: ["src/main.tsx"], outdir, write: false, metafile: true, bundle: true, splitting: true,
  format: "esm", target: "es2022", jsx: "automatic", minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
// Hint the interactive graph while the WebView parses the shell. Optional routes stay lazy.
const preload = new Set();
function collect(path) {
  if (preload.has(path)) return;
  preload.add(path);
  for (const item of result.metafile.outputs[path].imports) {
    if (item.kind === "import-statement" && !item.external) collect(item.path);
  }
}
for (const [path, output] of Object.entries(result.metafile.outputs)) {
  if (output.entryPoint === "src/view/react.tsx" && path.endsWith(".js")) collect(path);
}
await mkdir(outdir, { recursive: true });
if (!(await lstat(outdir)).isDirectory()) throw Error("Expected a foreground output directory");
// The kit packages every file in the directory. Remove obsolete generated chunks only.
for (const entry of await readdir(outdir, { withFileTypes: true })) {
  if (entry.isSymbolicLink()) throw Error("Unexpected link in the foreground build");
  if (entry.isFile() && /^(chunk|react|viewers|extras|dispatch)-[A-Z0-9]{8}\.js$/.test(entry.name)) {
    await unlink(outdir + "/" + entry.name);
  }
}
for (const file of result.outputFiles) {
  // esbuild puts every imported style into main.css, including lazy routes.
  if (file.path.endsWith(".css") && basename(file.path) !== "main.css") continue;
  await writeFile(file.path, file.contents);
}
await cp("assets", outdir + "/assets", { recursive: true });
await writeFile(outdir + "/" + manifest.foreground.entry, `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<title>Instagram</title>
<style>:root{--hacklet-accent:${manifest.shell.accent}}</style>
<link rel="stylesheet" href="./main.css">
${[...preload].map(path => `<link rel="modulepreload" href="./${basename(path)}">`).join("\n")}
</head>
<body>
<div id="root"></div>
<script type="module" src="./main.js"></script>
</body>
</html>
`);
