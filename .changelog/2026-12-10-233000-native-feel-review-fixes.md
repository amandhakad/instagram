# Native feel review fixes

Problem ID: `applet-revamp` · Problem: Revamp every applet with the native-feel guidance · Spirit animal: 🦩 Flamingo

- Goal: fix the code review's findings on the native-feel rebuild before testers use it.
- Changes: direct messages go through the data layer's writes with dry run and a chat proven by id; a comment proves its post by the article's permalink; the DOM's first page and the tapped pages join one list state ordered by content; the own account comes from the user id; ids keep every digit; reads are no longer taken for writes; activity and private profiles stay off the disk; covered screens keep their stores; a like or save scrolls a post back before failing; unfollow confirms only when asked; story rings the page dropped open the story's page; Home shows Sign in when signed out; the image host check is anchored; smaller fixes to load-more, search, videos and write ids.
- Verification: `check` (no warnings), `typecheck`, `test` (41 tests) and `build` pass. Not checked on a device.
