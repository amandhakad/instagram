# Applet agent skills

Read [../AGENTS.md](../AGENTS.md) first. These skills cover applet work, not Hacklet platform internals. Any coding agent can read a `SKILL.md` as plain instructions; installing it into an agent's skill registry is optional.

| Skill | Use when |
| --- | --- |
| [hacklet-build-applet](hacklet-build-applet/SKILL.md) | Creating an applet, or adding a context, route, screen or service to one |
| [hacklet-customize-applet](hacklet-customize-applet/SKILL.md) | Changing an applet's appearance or behavior, repairing feeds, normalizers, commands and routes, adding records or backend features |
| [hacklet-polish-applet](hacklet-polish-applet/SKILL.md) | Making an existing applet feel native: audit it against the [native feel](../guides/native-feel.md) bar on a device and fix what falls short |
| [hacklet-verify-applet](hacklet-verify-applet/SKILL.md) | Checking a change, verifying writes at their levels, measuring performance against its budgets, diagnosing a failure, or preparing a handoff |

Choose build or customize for implementation. Use polish to improve an interaction, and verify for evidence or a report-only request. For sign-in, the user controls the website. Read [website features](../guides/interactions.md#website-features) when a journey crosses the shell boundary.
