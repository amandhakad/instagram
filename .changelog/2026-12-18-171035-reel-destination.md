# Reach the watched reel after a swipe

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Make Like, Save and Follow work when the hidden tab still shows the first reel.
- Changes. Check the route and the mounted control. On a miss, use the individual page with the earlier navigation budget. Show pending status on the rail. Record destination readiness and duration. Keep the existing guarded click and tab return.
- Decisions. Decision 0126 allows navigation before dispatch. An uncertain click stays on the target for review.
- Verification. Typecheck, 73 tests, applet check, build and whitespace passed with the context warning. A simulated stale tab opened the watched permalink for all three actions and stayed there on uncertainty. Real controls, Back, delivery and latency remain unverified.
