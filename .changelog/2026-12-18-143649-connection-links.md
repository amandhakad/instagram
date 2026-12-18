# Recognize followers without profile picture descriptions

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

- Goal. Keep real connection rows visible when the only readable identifier is the account link.
- Changes. The reader accepts a profile URL with the same visible username, deduplicates users and prefers a full person row. It stops before suggestions. The readiness check can stop at the first row and the list skips document processing when a usable response already arrived.
- Decisions. Decision 0111 keeps fallback links read-only and discards responses that list only the profile itself.
- Verification. Typecheck, all 73 tests, check, build and whitespace passed with the existing five-context warning. Synthetic lists with 49 full avatars and 49 decorative avatars plus visible links both passed. The second list excluded a duplicate, header and suggestion. Live account coverage remains unverified.
