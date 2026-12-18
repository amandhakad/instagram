# Keep account documents separate and remove private log details

Problem ID: instagram-native-parity
Problem: Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
Spirit animal: 🦚 Peacock

- Goal. Keep drafts and settings available on an account conflict without exposing someone else's documents.
- Changes. A confirmed username conflict selects a separate document key for the numeric id. Notifications recognize that key. A rename skips an occupied destination and keeps its source intact. The account index records the key choice. Navigation and two page readers log fixed codes without URLs or exceptions.
- Decisions. Decision 0071 preserves revision checks and verifies copied documents. The index and document formats keep their current versions.
- Verification. Typecheck, 73 tests, applet check, build and diff checks passed. Synthetic storage checks covered legacy copies, a partial rename, repeated selection and draft isolation. Reviewed logging calls. Interactive Home used 436,737 JavaScript bytes. The five-context warning remains. No device checks ran.
