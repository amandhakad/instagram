# Hidden page video retry loop

Problem ID: `applet-revamp` · Problem: Revamp every applet with the native-feel guidance · Spirit animal: 🦩 Flamingo

- Goal: stop the idle Instagram applet from keeping the phone busy.
- Changes: the hidden page no longer blocks `media`, only images and fonts. Once the feed loaded more posts at start, Instagram's player fetched the video segments of the posts around it, and each cancelled fetch was sent again at once, about 130 failed requests a second. That kept about one core busy in the app and one in the page while the applet sat idle. Instagram now fetches the opening segments once, as it did before the native-feel work.
- Verification: `check` (no warnings), `typecheck`, `test` and `build` pass. On a phone, the hidden home page went from about 650 requests in 5 s to 2, and the app and page processes from about 100% + 100% CPU to about 40% + 65%.
