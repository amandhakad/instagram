---
name: hacklet-customize-applet
description: Change an existing Hacklet applet's screens, routes, feeds, commands or data while preserving its identity, data and explicit choices.
---

# Change an existing applet

1. Read [instructions](../../AGENTS.md), local records and the affected code. Preserve identity, origins, user decisions, account data and unrelated features. Write a short before-and-after journey including Back.
2. Trace one record from its [source](../../guides/page-modules.md#choosing-a-source) through [stores](../../guides/services-and-data.md#feed-stores) to every rendering and pending action. Find which layer owns the defect. A slow page should not block the first frame. A fast animation cannot fix a stale owner.
3. Change the owning layer. Prefer DOM evidence for new fields. Preserve working passive feeds. Define complete versus partial replacement and current versus retired work. Test a late update, an explicit empty, a scope switch and re-entry. Keep old private data offscreen even if storage cleanup fails.
4. For input or [write changes](../../guides/interactions.md#writes), cover cancellation, duplicate taps, stale menus, account switches, lost replies and restart. Avoid changing stored schemas unless the migration preserves existing user work.
5. Compare the original journey and adjacent routes under the same conditions. For visible changes run [polish](../hacklet-polish-applet/SKILL.md). Finish with [verification](../hacklet-verify-applet/SKILL.md), records and a scoped commit. Use [publishing](../../guides/publishing.md) only for a requested release.
