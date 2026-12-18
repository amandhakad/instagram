# Keep tabs and write reviews clear of sheets and viewers

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Keep tabs and write reviews clear of sheets and viewers.
- Changes. Sheets render above the app. Only the front dialog accepts input. Back restores focus. The review button takes a row above the tabs. Caption links have larger targets. Toggles and the message field have text labels. The own profile root omits Back.
- Decisions. Decision 0101 keeps the screen stack in place under each sheet. The sheet includes the comment composer in its dialog.
- Verification. Typecheck, all 73 existing tests, applet check, build and whitespace checks passed with the existing five-context warning. Check the keyboard, wrapped links, focus restoration and Android accessibility names on the phone. No device checks ran.
