# Start the renderer and embedded feed sooner

Problem ID: instagram-native-parity
Problem: Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness
Spirit animal: 🦚 Peacock

- Goal. Reduce startup work without delaying the Home watch or persisting a personalized feed.
- Changes. Renderer loading overlaps connection. Music setup moves to the viewer module. A parser observer reads new timeline scripts until the first usable feed or interactive state. The normal document and response readers remain available. Interactive Home now needs 433,769 JavaScript bytes.
- Decisions. Decision 0084 applies to this change.
- Verification. Typecheck, existing tests, applet check, build and whitespace checks passed locally. The five-context warning remains. No device checks ran. Compare app.boot, app.chunk, app.home.delivery and app.first.data delivery_ms and visit_ms on cold opens. The prior summary did not report each interval. First-post latency, network waits and startup contention need live measurement.
