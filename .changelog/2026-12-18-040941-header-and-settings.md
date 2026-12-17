# Keep Home and Settings controls legible

Problem ID: instagram-native-parity
Problem: Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
Spirit animal: 🦚 Peacock

- Goal. Keep New posts clear of the wordmark and give the notification controls readable labels and consistent spacing.
- Changes. Anchor the pill to the header and remove upward travel during entry. Apply padding inside the centered Settings text blocks. Name each native switch explicitly and keep the enclosing label clickable.
- Decisions. Decision 0047. The centered column overrides horizontal margins. Padding survives that rule. The header itself supplies the offset when text or orientation changes.
- Verification. Typecheck, 73 tests, applet check and build passed with the existing context warning. Static inspection covered the CSS cascade and input markup. Verify announcements, layout during entry, large type and Back on a phone.
