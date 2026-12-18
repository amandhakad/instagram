# Return playback to the revealed website

Problem ID: instagram-native-parity
Problem: Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
Spirit animal: 🦚 Peacock

- Goal. Let the website advance its own viewer while it is visible.
- Changes. Remember reveal state per document, reconcile the initial route and document changes, and direct the cover command to the previous website context. Correct the current descriptions of sampling and player count.
- Decisions. Decision 0060. A review of decision 0051 found that the play listener always treated the website as covered. Track the actual revealed context across navigation. Honor a reveal that arrives before document parsing finishes. Leave Instagram in control of its viewer while revealed and silence the previous context on cover.
- Verification. Typecheck, 73 existing tests, applet check and build passed with the existing context warning. Synthetic Reels and story events covered an early reveal, playback after three touch windows and a second cover. Check command delivery on real website navigations and ensure the hidden player stays paused.
