# Order chat bubbles and inset the comment button

Problem ID: instagram-native-parity
Problem: Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
Spirit animal: 🦚 Peacock

- Goal. Keep older chat messages readable in chronological order and the comment action reachable outside the shell corner.
- Changes. The message reader sorts bubbles by measured top position when every bubble has layout. Equal positions preserve source order. The comment composer reserves 44 pixels beyond its Post button and scrolls to a newly submitted pending row. Keyboard submission still works.
- Decisions. Decision 0083 applies to this change.
- Verification. Typecheck, existing tests, applet check, build and whitespace checks passed locally. The five-context warning remains. No device checks ran. Compare older groups with the website in both directions and verify repeated identical messages. Check the Post target in portrait and landscape with the keyboard open. Shell placement and live delivery need phone verification.
