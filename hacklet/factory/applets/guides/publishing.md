# Publishing

Publish an applet so people can add it to Hacklet from its GitHub repository and receive its updates. On the release channel, GitHub Actions rebuilds each new version that reaches `main` from your sources and publishes the GitHub Release only when the rebuild is identical to the build you committed. Builds installed from a branch or from a file are not rebuilt: Hacklet installs the committed build as it is, after checking it against its release record.

## What a release is

| Part | What it is |
| --- | --- |
| Version | `version` in the applet's `package.json`: `MAJOR.MINOR.PATCH` with an optional `-prerelease`, such as `1.2.0` or `1.3.0-beta.1`. Build metadata (`+...`) is refused. It is yours to choose and independent of the `hacklet` version and of the app's version; it must rise with every release |
| Published build | `published/applet-<id>.bundle.json` and `published/applet-<id>.release.json` inside the applet, committed with the sources |
| Tag | An annotated git tag on the commit that holds the published build, created by the release workflow |
| GitHub Release | The release CI creates with the tag, with the bundle, the release record and, for a public repository, build provenance attestations |

The release record names the applet, its version, the bundle's SHA-256 and size, the compatibility values, the origins and capabilities Hacklet shows before installing, the toolchain that built it (the `hacklet` version, as `tools` and `sdk`, and the Node version), and `builtAt`. Records written by older tools also name a commit of the framework (`genesisCommit`); they stay valid. Leave both files exactly as `publish` wrote them.

A repository holds applets in one of two layouts:

| Layout | Applets | Tag |
| --- | --- | --- |
| Single-applet | `applet.json` at the repository root | `v<version>`, such as `v1.2.0` |
| Multi-applet | Each immediate subdirectory with `applet.json`, named after its applet id | `<id>/v<version>`, such as `notes/v1.2.0` |

A root `applet.json` makes the repository single-applet, and subdirectories are then ignored. `npx hacklet applet applets <repository>` lists the applets with their versions, published builds and last tags, and warns about a directory not named after its applet id.

## Publish a version

A release is rebuilt from the applet repository alone: its committed sources and `package-lock.json`, the tools version and the Node version in the record. So the tools must come from npm, installed by that lockfile:

- Each applet's `package.json` names `hacklet` at an exact version. In a multi-applet repository the root `package.json` also names `hacklet` at that version, so `npx hacklet` resolves there, and lists the applet directories in `workspaces`.
- `package-lock.json` at the repository root is committed. Install with `npm ci` and run the tools with `npx hacklet applet`.

`publish`, `publish --verify` and `release` refuse tools or an SDK that are not installed packages, such as a linked or workspace copy, because the record could not name a published version. `publish` and `release` also refuse a missing, untracked or changed `package-lock.json`.

Run these from the applet directory unless noted. Pass `--servelets <directory>` to `publish` and `release` when an applet has a local service whose servelet is not in a `servelets/` directory of an ancestor.

1. Raise the version: `npm version <patch|minor|major> --no-git-tag-version`. Use a prerelease such as `npm version prerelease --preid beta --no-git-tag-version` for a test release.
2. Write the published build: `npx hacklet applet publish .`. It runs `check`, refuses a version that is not semver or a dependency range that is not an exact version, then builds a release bundle and writes both files into `published/`.
3. Optionally rebuild and compare before committing: `npx hacklet applet publish . --verify`. CI runs the same comparison.
4. Commit the version change and `published/` together.
5. Check the release: `npx hacklet applet release . --dry-run`. It refuses uncommitted changes, a published build that is missing, out of date or ignored by git, an existing tag, a version not higher than the last tag of this applet, and a record written by another tools version. It then rebuilds the applet as CI will and refuses a build that differs from `published/`, such as one written before a later source change, and shows the tag without creating it.
6. Bring the commit to `main`, usually by merging a pull request from your development branch. On that push, the release workflow finds each applet whose tag does not exist yet, rebuilds it, creates the tag on the pushed commit and publishes the GitHub Release. A push that raises no version releases nothing. You create and push no tag yourself.

To move to a newer `hacklet`, raise it in the `package.json` files, run `npm install`, commit the lockfile, then publish each applet again. The app accepts a bundle by its contract numbers, not by the `hacklet` version, so a newer `hacklet` that builds the same numbers needs no app update.

## Set up a repository

`npx hacklet applet create <directory> --origin <https://host> --ci` writes these files into a new applet, with the reusable workflows pinned to the release tag of the `hacklet` version the tools come from (`hacklet-v<version>`). For an existing applet, copy the templates from [templates/github](../templates/github/) into the repository:

| Template | Copy to |
| --- | --- |
| `hacklet-check.yml` | `.github/workflows/hacklet-check.yml` |
| `hacklet-release.yml` | `.github/workflows/hacklet-release.yml` |
| `dependabot.yml` | `.github/dependabot.yml` |
| `gitattributes` | `.gitattributes` |

In both workflows, replace `<hacklet-ref>` with the release tag of the `hacklet` version you install (`hacklet-v` followed by the version, such as `hacklet-v0.0.1`) or the full sha of a commit of the framework repository (`nirvanacp/hacklet`) on GitHub; the reusable workflows live there. A sha cannot move; a tag is easier to read and release tags never move. When an applet has a local service, also pass `servelets-repository`, `servelets-ref` (the full commit sha of the servelets to build) and `go-version` (the exact Go version from `go version` that built them): the servelet's WebAssembly module must rebuild byte for byte. The workflows run `npm ci`, so commit `package-lock.json` first. The check workflow runs on pull requests and on pushes to `main` and `develop`; the release workflow runs on pushes to `main` and from **Run workflow** on `main`, and releases each applet whose tag `v<version>` or `<id>/v<version>` does not exist yet. It creates the tag and publishes the release in the same run, because a tag that a workflow pushes starts no other workflow. Its `tags` job needs no installed tools; the reusable workflow it calls takes the tag as its `tag` input. `.gitattributes` keeps published builds byte for byte, so a checkout on another system never changes a bundle's hash. Make sure no `.gitignore` rule covers `published/`.

The repository must be public: Hacklet reads releases without an account.

The check workflow builds the sources of every pull request, including pull requests from forks, and so runs their `package.json` scripts and build code. It runs with read-only repository access and no secrets, so this is safe while the repository has none. If you add secrets to the repository, keep them out of this workflow.

## Best practices

- Turn on immutable releases in the repository settings, so a published release's assets and tag cannot change.
- Add a tag ruleset that protects `v*` and `*/v*` from updates and deletion.
- Keep every action pinned to a full commit sha and let Dependabot propose updates.
- Keep exact dependency versions. `publish` refuses ranges such as `^1.2.0`.
- Never move, delete and recreate, or reuse a tag. Hacklet refuses a release whose build changed after a user installed it.
- To withdraw a bad release, delete the GitHub Release and publish a higher patch version. Users who installed it see that it was withdrawn and are offered the new version.
- Give the applet a prefixed id, such as `yourname-notes`, so it does not collide with another publisher's applet. Never change an id after release: the id keys the user's stored data.
- Run `publish` again after every change to sources or dependencies, before merging to `main`. The check workflow fails when the committed build is not the build the sources produce.

## How people install

In Hacklet, the user opens **Add applet** from the Hacklet menu on the launcher and enters the repository as `owner/name` or a GitHub URL. A URL can point at a folder on a branch (`/tree/<branch>/<path>`) or a release (`/releases/tag/<tag>`).

- **Release channel**: Hacklet lists the applets that have GitHub Releases with a release record and offers the newest stable version that this Hacklet supports. Prereleases appear only when the user turns on **Show prereleases**. A `/releases/tag/<tag>` link offers only that release, and Hacklet reports when the tag has no applet release.
- **Branch channel**: a `/tree/<branch>` link, or a repository with no qualifying release, offers the committed `published/` build on that branch (the default branch when none is named), pinned to its commit.

Before installing, Hacklet shows the name, version, source, origins and capabilities, and asks again when the install would update, downgrade or replace another applet with the same id. Choosing the build that is already installed offers to reinstall it, which only records the new source. Replacing another publisher's applet asks whether to keep or erase its stored data; with erase, Hacklet installs the new build only after the old data is deleted, even if the app restarts its screen in between. While an applet's data is being erased, for a replacement or a removal, it cannot be opened, installed or removed.

Hacklet checks for updates when the launcher opens, at most every six hours, and on **Check for updates** in the Hacklet menu. It offers the newest release newer than the installed one that this Hacklet supports, and reports any applet it could not check without stopping the others. An update shows as a badge on the applet and installs only after the user reviews it. Hacklet reads up to the newest 1000 releases of a repository, so it reports a release as withdrawn only when it read the whole list. A `/releases/tag/<tag>` link reads that release directly. A user can also install a downloaded `applet-<id>.bundle.json`, together with its `.release.json`, through **Add from file** in the same dialog, or by opening the file with Hacklet from another app. **Install another version** on the repository screen installs an older release.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `PUBLISH_MISMATCH` from `publish --verify`, `release` or the check workflow | The listed fields differ between the committed build and a rebuild. Run `npm ci`, then `publish` again and commit. A changed line ending in `published/` means `.gitattributes` is missing. `publish --verify` does not compare the Node version; the check workflow runs the recorded one |
| `publish` says the tools or the SDK are not an installed package | Run `npm ci` in the applet repository and use `npx hacklet applet`, not a linked or workspace copy of the tools |
| `publish` says `package-lock.json` is not committed or has changes | Run `npm install` at the repository root and commit `package-lock.json` |
| `release` or the check workflow says the record was made with other tools | The installed `hacklet` differs from the record. Run `npm ci` from the committed lockfile, or publish again with the current tools and commit |
| The check workflow says the record names another Node version | CI runs the Node version in the record. Publish again with the Node version the tools' `engines` names |
| The release workflow says a tag already exists on another commit | The version was released from an earlier commit. Raise the version, publish, commit and merge to `main` again |
| The release workflow failed after it created the tag | Rerun the failed jobs of that run. A new run skips an applet whose tag exists |
| The check workflow cannot check out the servelets | `servelets-ref` is not a commit of `servelets-repository` on GitHub |
| Hacklet shows "GitHub rate limit reached" | Hacklet reads GitHub without an account. Try again after the time it shows |
| Hacklet shows that a version needs a newer Hacklet | The release was built for contract numbers newer than the user's app. Users update the app; you can also keep an older release available |
