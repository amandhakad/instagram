# Read chat notices and shared-video thumbnails

- Goal. A chat showed every message as "Message · Open in website" when it held a shared video and two unavailable shares. Show what Instagram shows.
- Changes. `readMessage` in `src/adapter/read.ts` reads text from `div[dir=auto]` or `span[dir=auto]`, skipping the bubble's hidden label, and takes the first image whose source passes `imageUrl` instead of the first image. The spec's Chat row records the message markup.
- Decisions. A routine reader fix; no new decision. The fallback stays for bubbles with neither text nor a CDN image.
- Verification. Inspected the live chat on Moksha Dev 0.7.2 (emulator, Instagram signed in) through Chrome's remote inspector, read-only. After the fix the shared video shows its thumbnail and both notices show "Message unavailable"; a text-only chat still shows both sides' messages. Typecheck, 73 tests, applet check, build and whitespace passed with the five-context warning. Not checked: voice messages, replies, group sender names, dark mode.
