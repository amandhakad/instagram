# Recognize comment mutations and count unique reviews

Problem ID: instagram-native-parity
Problem: Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
Spirit animal: 🦚 Peacock

- Goal. Confirm comment hearts only with evidence for that operation and avoid duplicate entries for one review.
- Changes. The page reads comment identifiers from links and attributes and recognizes additional website and GraphQL responses. A new identifier must belong to the original row. The review sheet and count share one list keyed by action and target. Numbered rows distinguish separate receipts on the same post.
- Decisions. Decision 0074 applies to this change.
- Verification. Typecheck, existing tests, applet check, build and whitespace checks passed locally. The five-context warning remains. No device checks ran. Check app.comment.evidence for numeric identifiers, named answers and matches, then compare app.review row counts. Live mutation shapes and the reported duplicate remain unverified.
