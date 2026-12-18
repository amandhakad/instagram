# Build separate connection, renderer and viewer modules

Problem ID: instagram-native-parity
Problem: Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
Spirit animal: 🦚 Peacock

- Goal. Start the connection and feed ahead of React and defer non-Home code.
- Changes. Package relative modules and a shared stylesheet through the project command. Keep the icon, referrer policy and shell readiness. Report module load times.
- Decisions. Decision 0059. The entry build inlines dynamic imports. The installed kit also supports a project command and relative module files. Use the compiler already shipped by the SDK. Connect and open the Home watch independently of the React renderer. Keep readiness tied to the rendered shell. Count every static dependency of both stages when judging the interactive budget.
- Verification. Typecheck, 73 existing tests, applet check and build passed with the existing context warning. The packaged renderer and 20 viewer exports linked in Node. Raw JavaScript measured 127264 bytes for the connection, 445779 through interactive Home and 539459 overall. Interactive Home exceeds 350 KiB. Verify module serving and startup on the released host.
