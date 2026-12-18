# Record phone fixes, startup size and verification gaps

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Give the next phone pass a current account of what to test and which results still need measurement.
- Changes. Updated the loading, toggle, editor, paging, profile, media and startup descriptions. Recorded the raw interactive bundle and the gap against 350 KiB. Added phone checks for delayed delivery, long lists, Back, accessibility, CPU, memory, frames and authorized writes.
- Decisions. Decisions 0104 through 0113 govern this pass. Personalized Home replay and session thumbnails need safe runtime support.
- Verification. Typecheck, all 73 tests, applet check, build and whitespace passed with the existing five-context warning. The built interactive graph measured 428,024 bytes across eight JavaScript modules. Synthetic probes passed. Device journeys, real write outcomes and hardware performance remain unverified.
