# Update the current parity checks

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Keep the current behavior and acceptance checks together after the eighth phone run.
- Changes. Update the command inventory, write evidence, paging limits, grid retention, media selection, accessibility and list ownership. Include checks for returning from the background with and without a page reload.
- Decisions. Keep the previous baselines separate from this revision. A matching heart is website evidence with a possible late rollback. A saved offset depends on the new feed having enough content.
- Verification. Typecheck, 73 existing tests, applet check, build and whitespace passed. The five-context warning remains. No device or live write was used. Frame pacing, idle cost, write latency and the reported blank return need a new phone trace.
