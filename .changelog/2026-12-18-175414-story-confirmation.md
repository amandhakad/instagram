# Confirm the Story heart and keep uncertain likes visible

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Confirm a Story like when Instagram changes the heart without a recognized response. Keep a way to check an uncertain outcome inside the viewer.
- Changes. Wait for the requested state or a matched response. Read the exact item's heart again after 400 ms. Check the account and document. Keep Needs checking in the dialog after the notice expires. Tapping an uncertain heart opens review.
- Decisions. Decision 0134 gives Instagram's matched answer priority. The reload flag describes preparation only. Never repeat a possible tap.
- Verification. Synthetic Like and Unlike confirmed. Reversion, ambiguity, item, owner and document changes and a lost reply stayed uncertain. A refusal took priority. Each case used one simulated click. A component check opened review after the notice expired. Typecheck, 73 tests, applet check, build and whitespace passed with the five-context warning. No live write or device check.
