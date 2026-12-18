# Align the player as the pager settles

Problem ID: instagram-native-parity
Problem: Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
Spirit animal: 🦚 Peacock

- Goal. Align the player as the pager settles.
- Changes. Move the hidden player at most one viewport when a swipe reaches an unmounted reel. Log alignment and target time separately. Settle when the matched mutation arrives.
- Decisions. Decision 0028. V5 recorded a median of 6135 ms with navigation and 1351 ms when aligned. A tab URL can include a code without an article. Match the player by its own permalink or an exact video source from the clips answer, reject conflicting evidence and reserve the singular reel route for fallback. Keep the guarded click and mutation confirmation of decision 0024. A pager already serializes its writes, so it needs no extra toggle delay.
- Verification. Typecheck, all 73 existing tests, applet check and build passed with the existing five-context warning. A synthetic document accepted a unique video file and refused a shared one. Live controls, Back and the 1.2 second goal need a phone.
