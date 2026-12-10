# Applet agent skills

Read [../AGENTS.md](../AGENTS.md) first. These skills cover applet work, not Genesis platform internals. Any coding agent can read a `SKILL.md` as plain instructions; installing it into an agent's skill registry is optional.

| Skill | Use when |
| --- | --- |
| [genesis-build-applet](genesis-build-applet/SKILL.md) | Creating an applet, or adding a context, route, screen or service to one |
| [genesis-customize-applet](genesis-customize-applet/SKILL.md) | Changing an applet's appearance or behavior, repairing feeds, normalizers, commands and routes, adding records or backend features |
| [genesis-polish-applet](genesis-polish-applet/SKILL.md) | Making an existing applet feel native: audit it against the [native feel](../guides/native-feel.md) bar on a device and fix what falls short |
| [genesis-verify-applet](genesis-verify-applet/SKILL.md) | Checking a change, verifying writes at their levels, measuring performance against its budgets, diagnosing a failure, or preparing a handoff |
| [genesis-test-accounts](genesis-test-accounts/SKILL.md) | A journey needs a signed-in website session and the device is signed out; sign in with the operator's test accounts, through the site's own form or an OAuth provider such as Google, including several accounts on one site, through scripts, without reading the values |

The first three use [product scope](../guides/product-scope.md): building establishes the app and its journeys, customizing preserves them while making the requested change, and verifying checks the delivered app against them. When a request or the website involves attachments, saving, sharing, other apps, fullscreen, sign-in windows, dialogs or location, each of them also uses [website features](../guides/interactions.md#website-features). Read only the guides a task needs; they all travel with this kit.
