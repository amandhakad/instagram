# Keep distinct connections on small lists

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Run 9 showed 20 Following rows against 21 in the header. Run 8 had mixed two extra rows into the list.
- Changes. Honor the next page even on small lists. Keep each distinct username, omit ambiguous follow controls and mount up to 32 completed rows together. Log incoming and displayed counts.
- Decisions. Decision 0130 keeps the list boundaries and suggestion filters. The header count never supplies rows.
- Verification. A synthetic 20 plus one page sequence yielded 21 members after case folding, suggestion and self filtering. Two distinct names survived an ID collision. Typecheck, all 73 tests, check, build and whitespace check passed with the existing context warning. Only a phone run can confirm the site's returned count.
