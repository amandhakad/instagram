# Match the loading grid and keep controls legible

Problem ID: instagram-native-parity
Problem: Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
Spirit animal: 🦚 Peacock

- Goal. Match the loading grid and keep controls legible.
- Changes. Allow the wordmark to descend below its baseline. Align message cues, size the reel sheet to its options and identify Like and Save as reel actions.
- Decisions. Decision 0034. The V8 loader applied the same three-column layout to both wrapper and body. V11 showed filled outlines hiding their internal strokes and a transparent image exposing the ring gradient. Apply each layout once and keep an opaque avatar placeholder until decode. Use the same account's known picture when a row omits it.
- Verification. Typecheck, all 73 existing tests, applet check and build passed with the existing five-context warning. Device layout and picture delivery remain unverified. Applet info has no matching string in the applet or exposed override in the installed manifest.
