# Generic phone wording in specs

- Goal — The applet targets Android phones in general, so the specs should not name one phone model.
- Changes — Verification entries in `.specs/` now say "an Android phone" where they named the developer's test phone model. Android version, WebView version and screen measurements stay where a result depends on them.
- Decisions — The user asked to remove phone model names from documents people read. Dated change records keep their original wording as history.
- Verification — A search of `.specs/` for the brand and model names finds none. Documentation only; no build or device check needed.
