# Measure swipes against the mounted player

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Avoid overshooting the requested player after several swipes when the route stays on the first reel.
- Changes. Use media evidence at the viewport center for distance. Fall back to a single swipe when its identity is unavailable. Reject stale articles on individual pages and allow a matching standalone rail.
- Decisions. Decision 0123 separates hints for movement from the proof needed for a click. A player never becomes a target based on its position.
- Verification. Typecheck, 73 existing tests, applet check, build and whitespace passed. The five-context warning remains. Synthetic pages covered a stale URL, adjacent reels by the same author in both directions, a stale article and an individual rail. Live timing remains unverified.
