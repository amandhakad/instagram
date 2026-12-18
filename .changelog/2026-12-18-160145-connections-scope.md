# Keep Following rows separate

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Prevent previous-tab rows, duplicate accounts and suggestions from inflating Following.
- Changes. Use the matching response root and replace provisional DOM rows. Ignore explicitly suggested people and stop at wrapped suggestion headings. Deduplicate identities across pages.
- Decisions. Decision 0122 keeps legitimate people even when the header total is stale. Two extra rows matched the size of the previous list, but the phone evidence cannot prove where they came from.
- Verification. Typecheck, 73 existing tests, applet check, build and whitespace passed. The five-context warning remains. Synthetic checks kept 49 unique links before a wrapped heading and excluded a flagged suggestion. Recheck both tab orders on the phone.
