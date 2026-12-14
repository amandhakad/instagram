---
name: hacklet-verify-applet
description: Verify a Hacklet applet against its current spec on a device and report the evidence for each requirement.
---

# Verify an applet

Read [instructions](../../AGENTS.md), the current spec, [verification](../../guides/verification.md) and [budgets](../../guides/performance.md#budgets). Respect report-only scope.

1. Record revision, SDK, runtime, device, mode and the intended journeys. Run the existing static checks, tests, applet check and build. Use temporary probes where appropriate. Never change test files without an explicit request.
2. Use the authorized device and developer install. Confirm the installed revision and launch from the Library. Leave sign-in to the user. Keep private content out of evidence. Avoid changing settings or performing live writes without specific authorization.
3. Walk loading → content → detail → Back, then interrupt it. Test refresh while reading, repeated taps, nested scrolling, a cancelled drag, keyboard navigation, reduced motion and re-entry. Check empty and failed states. Verify sign-out and owner replacement with safe fixtures when unavailable live.
4. For [writes](../../guides/verification.md#writes), record which level was actually proved. Exercise ambiguous evidence, refusal, delayed confirmation and restart without replaying effects. Check updates after a scope change never modify the new owner.
5. Separate startup, tap feedback, frame pacing, delivery and idle cost. Record numerator, denominator and sample conditions. Restore the normal bundle after any disposable sample. Verify its revision.
6. Report each journey with build, expected behavior, observed behavior, evidence type and gaps. Keep synthetic, live and untested claims separate. Record changes under [applet records](../../guides/applet-records.md).
