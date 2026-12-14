---
name: hacklet-polish-applet
description: Audit an existing Hacklet applet against the native feel bar on a device, fix what falls short in order of impact, and record the acceptance bar.
---

# Polish an applet

Read [instructions](../../AGENTS.md), [native feel](../../guides/native-feel.md), [UI kit](../../guides/ui-kit.md) and [budgets](../../guides/performance.md#budgets). Pick a specific journey and keep the first recording or counts for comparison.

## Read the screen as a user

- Check hierarchy at a glance. Put the primary action where a thumb reaches it. Align text, crops and baselines. Test short, missing and long content, dark surfaces, large type, the keyboard and the shell corner.
- Slow the transition down. A pressed row should answer immediately. Push and Back should travel in opposite directions. Tabs change peers, sheets rise from their source, and cancellation restores focus. Animate transform and opacity. Remove nonessential travel under reduced motion.
- Match the skeleton to real geometry. Reserve image dimensions and use a fallback. Delay decorative progress so a fast read never flashes. Keep good rows on refresh. Verify failure clears busy state and leaves an accessible retry.

## Stress the actual interaction

- Fling while rows arrive. Reverse direction and open a row immediately. Test horizontal, vertical and diagonal drags, extra contact, cancellation, long press and keyboard activation. Check a nested control never triggers its parent.
- Scroll a carousel out of the mounted window and back. Its selection belongs to the item. Check the last slide and arrow buttons. In a chat, append while reading history, prepend older rows and jump to the tail. Check the same visible row before and after.
- Repeat tab switches, dismiss a sheet during entry and interrupt a transition with Back. No invisible layer should intercept touches. Pause hidden animation and video. Keep timers, observers, mounted media and stored positions bounded.

Fix wrong targets, lost work and blocked navigation first. Change one performance variable at a time. Repeat the same input with [measurement controls](../../guides/verification.md#measuring-a-change). Report regressions and unresolved cases. Use [verification](../hacklet-verify-applet/SKILL.md) for the final evidence.
