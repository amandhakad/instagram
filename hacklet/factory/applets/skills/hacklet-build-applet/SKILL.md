---
name: hacklet-build-applet
description: Build a new Hacklet applet from a website address and a product request, using the current SDK and the factory guides.
---

# Build a Hacklet applet

1. Read [instructions](../../AGENTS.md) and [product scope](../../guides/product-scope.md). Map entry, list, detail, creation, return and failure journeys. Record what the website handles, what the applet draws, and which actions need a verified owner. Preserve user choices and keep protected fields on the website.
2. Follow [setup](../../guides/getting-started.md) and [navigation](../../guides/navigation.md). Establish canonical origins, route inventory, destination skeletons, explicit presentation policy and Back. Build one complete read journey first.
3. For each [source](../../guides/page-modules.md#choosing-a-source), identify scope, row placement, entity key, completeness evidence and pagination. Keep [stores](../../guides/services-and-data.md#feed-stores) framework-free. Use memory by default. Separate the public record from viewer-specific state.
4. Establish typography, spacing, surfaces and motion with the [UI kit](../../guides/ui-kit.md). Build the empty, pending, stale and failed states alongside the populated layout. Prove a long list can scroll while the page updates. Expand to the remaining routes.
5. Implement [writes](../../guides/interactions.md#writes) with one receipt per decision and explicit recovery. Verify refusal and uncertainty without live effects first. Hand unverified controls to the website.
6. Run [polish](../hacklet-polish-applet/SKILL.md) and [verification](../hacklet-verify-applet/SKILL.md). Keep [records](../../guides/applet-records.md) current and commit the implementation. Follow [publishing](../../guides/publishing.md) only for a requested release.
