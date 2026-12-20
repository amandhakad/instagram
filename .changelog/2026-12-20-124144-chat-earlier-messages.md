# Load earlier chat messages on scrolling up

- Goal. A chat showed only the messages Instagram had mounted, often the last three, and older ones flashed and vanished. Scrolling up should load earlier messages.
- Changes. A `span` join keeps the messages Instagram unmounts. `loadMore` takes `list: "messages"` and scrolls Instagram's chat to its oldest end until an earlier message mounts. The chat screen asks through `useLoadMore` near its top after a touch, keeps the visible messages in place as rows join above, and drops pull refresh. Chats keep up to 300 messages.
- Decisions. Decision 0135.
- Verification. On Moksha Dev 0.7.2 (emulator, signed in), seven rounds of swipes in one chat loaded 210 messages and the newest stayed at the bottom; swipes at the top had reloaded the chat before pull refresh was removed. Typecheck, 73 tests, applet check, build and whitespace passed with the five-context warning. Not checked: the end of a conversation, group chats, a new message arriving while scrolled up, chats past 300 messages and dark mode.
