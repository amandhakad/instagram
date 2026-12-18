# Name fields and settle the review sheet

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Make the fields and hearts identifiable and keep review controls aligned after a website visit.
- Changes. Link labels to the caption and three message fields. Add text to the media heart, show Check on unresolved comment hearts and exclude the reel count from its name. Reopen the review panel at its final height.
- Decisions. Decision 0121 removes the opening transform for fixed sheets. Other sheets retain their drag and entry behavior.
- Verification. Typecheck, 73 existing tests, applet check, build and whitespace passed. The five-context warning remains. Android accessibility output and hit testing after return still need a phone run.
