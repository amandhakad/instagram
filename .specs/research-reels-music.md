# Research: Reels, stories, gestures and music in the official app

Problem ID: instagram-reels-music · Problem: Native Reels, gestures and music playlists in the Instagram applet · Spirit animal: 🦜 Parrot

A behaviour reference for making the applet's Reels, stories, gestures, loaders and audio pages feel like the official Android app, followed by how the applet behaves today and where each piece lives in `src/`. Later work cites sections of this file by number.

## Method and limits

- Date: 2026-12-11. The official Instagram app for Android was version 458.0.0.58.163, signed in to the operator's test account. The phone uses gesture navigation, and its screen is 411 × 891 dp (2.625 px per dp). All sizes below are in dp and were measured from accessibility bounds, so they are exact for boxes and approximate for drawn shapes.
- Screen recording was unavailable, so every timing comes from screenshots taken at known delays after a gesture began, and is an estimate (± about 150 ms). Easing curves are inferred from frames and from how Android usually animates them, not measured.
- Not tested:
  - Rotation and landscape: auto-rotate is on, but rotating needs the phone moved.
  - "View fullscreen" from the long-press sheet.
  - Scrubbing the progress bar.
  - Creating a post past the gallery: the app asks for photo access, and the phone was not given it.
  - The camera: it asks for camera permission, and that was not granted either.
- Real actions taken, with the user's approval: likes on reels, a feed post, a story and a comment; one comment and one reply on a reel; one reel shared to a DM; one short DM. No post was published.
- The screenshots stay outside the repository. This record describes the official app in words and copies none of its artwork.

## 1. Reels

### 1.1 Layout

- The Reels tab is a page 812 tall on a near-black background. The black tab bar (48) stays visible below it, and the status bar (32) sits above it.
- The page fills the width. A video whose aspect ratio does not fill the page is centred, with near-black bars around it.
- **Header** (56, overlaid on the video):
  - Two text tabs, "Reels" (with a small chevron) and "Friends", followed by a stack of three small friend avatars.
  - The text is white, 18 to 20sp, and bold for the selected tab.
  - The header stays still while the pages move under it.
  - It **hides when paging forward** and **comes back when paging back**.
- **Right rail** (x 359, width 44, top at about y 444, from the page bottom up):
  - Like, Comment, Repost, Share (paper plane), Save, More (three short lines).
  - Each item is a 44 touch target with a 24 to 28 outline icon and a count (12sp, white, about 22 tall) under it. Items repeat every 66.
  - Counts use short forms: 31.2K, 4,576.
  - In some reels the More slot shows the audio's cover art instead: a rounded square about 28, which opens the audio page.
- **Bottom info block** (x 16, from y 740, width 359):
  - **Author row:** a 36 avatar (with the story ring when the author has a live story), the username (14sp bold, white, with a verified badge when it applies) and a Follow button.
  - **Follow button:** an outline 62 × 27, radius 8, with a 1 white border and the label "Follow" (13sp semibold). It is absent for accounts already followed.
  - **Audio row:** directly under the username, 13 tall, clipped to a width of about 153 (see 1.6). Some reels have no audio row.
  - **Caption:** one line (13 to 14sp, white), ending in "…" when cut. With no caption, a muted "See more" sits there instead. Tapping it expands the caption over a dark gradient.
- **Progress bar:** a thin line (1 to 2 tall) across the full width at the page bottom (y about 834), with a 10 touch band.
  - The played part is white over a translucent track.
  - It moves with its page when paging.
  - No thumb shows until it is touched.
- Text on the video is readable because of soft dark gradients at the top and bottom of the page. There is no solid scrim.

### 1.2 Paging

- The pager is vertical, one reel per page, with no gap between pages.
- During a drag the page follows the finger 1:1, and the next or previous reel shows below or above it.
- **Commit:**
  - A slow drag of 343 (42% of the page) committed to the next reel.
  - A short fling commits whatever the distance.
  - A slower drag under about a third of the page springs back.
  - A fair model is: commit when the drag passes about 30% of the page, or when the release speed is above about 1000 dp/s in the drag's direction.
- **Settle:** the snap is fast, about 200 to 250 ms, and decelerates (as Android's default pager does). The newly settled reel starts playing as it lands.
- **Playback:**
  - Only the reel that has settled plays. The one leaving pauses as soon as the new one settles.
  - The next reel is buffered while it peeks, so it starts with no spinner.
  - Leaving the tab pauses the reel, and coming back resumes it in place.
- **Pull at the top:** pulling down on the first reel refreshes, through a swipe-to-refresh container.

### 1.3 Tap, sound and long-press

- **Single tap:** pauses at once. A centred Play button appears: a 64 translucent dark circle holding a white triangle, centred about 24 below the page centre. A sound toggle (a 37 circle, "Turn sound off" or "Turn sound on") sits 12 above it.
  - Tapping Play, or tapping the video again, resumes playback and hides both buttons.
  - Sound is turned on and off only from this pause overlay. The setting carries over to later reels.
  - Sound is on by default when the phone's media volume is up. The feed shows a 26 mute badge at the bottom right of each video instead.
- **Double tap:** likes; see 1.4.
- **Long press:**
  - Opens a dark sheet over a scrim. The video **keeps playing** behind it, and the sheet stays after the finger lifts.
  - **Sheet:** top at y 650, 241 tall, top corners radius about 20, with a drag handle (a 32 × 4 bar in a 24 tall area).
  - **Rows**, about 50 apart, each with a 24 icon at x 32 and 15sp text at x 77:
    - View fullscreen.
    - Speed, with a segmented control 173 × 36 offering .5x, 1x, 1.5x and 2x. Each segment is 42 × 30, and the selected one is a darker pill.
    - Auto scroll, a switch.
    - Closed captions.
- **Auto scroll:**
  - The switch track turns black with a white thumb, and the sheet stays open.
  - From then on each reel moves to the next by itself when its video ends, with the same snap animation as a swipe.
  - The header was hidden after these automatic advances.
  - The setting outlives the sheet; turn it off from the same sheet.

### 1.4 Double-tap like

- A large heart (about 90 wide, filled with an orange-to-red gradient, slightly tilted) appears **at the tap point**, not at the centre.
- **Timing:**
  - It pops in with an overshoot (about 0 to 1.15 to 1 over roughly 250 ms).
  - It holds briefly, then shrinks and fades. By about 1.3 s it is a small pink heart, and it is gone by about 1.7 s.
  - The whole effect lasts about 1 to 1.3 s.
- At the same moment the rail heart fills red, and the count goes up by one. A short bounce is likely but was not caught.
- A double tap on a reel already liked shows the heart again and **does not unlike**. Only the rail heart unlikes.
- The feed double tap (section 3.8) looks the same: a pink gradient heart of about 80 at the tap point.

### 1.5 More sheet

- A light sheet that opens nearly full height (top at about y 65), with a drag handle and top corners radius about 20.
- **Sections**, top to bottom, separated by thin dividers:
  - "About this reel" with a chevron.
  - A short AI summary, and an "Ask Meta AI" field.
  - **The audio row:** a 34 cover thumbnail, "Original audio • author" or "artist • title", and a second line "Audio". It opens the audio page.
  - Remix and sequence; Use as reference; Playback.
  - Why you're seeing this post; Interested; Not interested; Report (red).
- **Dismiss:**
  - A slow drag down of 267 (about 33%) sprang back.
  - A quick flick of about 190 dismissed it.
  - The scrim lightens as the sheet moves down.
- Confirmations appear as a dark rounded toast near the bottom.

### 1.6 Audio row marquee

- The audio row is a fixed icon followed by scrolling text:
  - The icon is a 12 music note, or a small trend arrow for trending audio.
  - The text is "artist · title" for licensed music, or "author · Original audio". It is 12 to 13sp, white, and regular weight.
- When the text is wider than the clip (about 153), it scrolls left at a constant speed of about 24 dp/s. Behind the end of the text comes a gap of about 24 to 32, then the text again, so the loop is continuous.
- The scroll runs only while the reel is playing, and stops with it when the reel pauses.
- Short text does not scroll.
- Tapping the row opens the audio page.

### 1.7 Audio page

- A pushed light screen with the tab bar hidden. Back returns to the same reel at the same position, and the reel is still muted or unmuted as before.
- **Top bar** (56): Back on the left, a "Trending" chip with an up-right arrow in the middle when the audio is trending, and ⋯ on the right.
- **Header block:**
  - An 82 cover, radius 8. The song preview **starts playing by itself** when the page opens, and the cover shows a pause overlay with a countdown of the time left in the preview.
  - The title: 16sp bold.
  - The artist row: a 22 avatar, the name, and a verified badge.
  - The meta row: the preview length (for example 0:31), "·", the number of reels (for example 551K reels), and a small streaming-service "Add" chip (63 × 24).
  - Two 40 circular buttons: Save audio and Share.
- **"Use audio":** a full-width button 32 tall, radius 8, in blue. It opens the camera with the audio attached.
- **Grid:**
  - Three columns of tiles 136 × 181 (a 3:4 ratio), with 2 gaps.
  - Each tile has a 12 play icon and a view count at the bottom left, inset 8.
  - Tiles load behind a shimmer container.
  - Tapping a tile opens that reel in a reel pager scoped to this audio.
- **The music-playlist angle:**
  - The applet already learns "artist · title" from `music_info`.
  - The audio page is the official way to move through reels that share a song.
  - A playlist of audio pages can be built from it: each with its cover, title, artist, length and reel grid.

### 1.8 Comments sheet

- A dark sheet that opens at **half height** (top at y 376, 516 tall), covering the tab bar. It has no title, only a drag handle (32 × 4 in a 26 tall area).
- The reel **shrinks into the space above the sheet** instead of being covered. It becomes a 249 × 416 card with radius about 12, keeps playing, and shows a small mute icon. It grows back to full size when the sheet closes. Both animate together, in about 250 to 300 ms.
- **Comment rows:**
  - A 36 avatar at x 16, with the story ring when the author has one.
  - The username (13sp bold) followed by a muted time (for example "2d").
  - The text (14sp, white). Under it, muted actions: "Reply" and "See translation".
  - A 56 wide like column on the right: an outline heart with the like count under it.
  - "View N more replies" rows with a short line before them.
  - Replies are indented, with a 28 avatar at x 60.
- **Composer:**
  - Pinned to the bottom.
  - A row of eight quick emoji above it.
  - Your 40 avatar, then a 36 tall pill field ("Join the conversation…") with a GIF button inside its right end.
- **Snap points:**
  - The sheet opens at half height.
  - Dragging up snaps to full (top at y 32).
  - Dragging down past about a third closes it, with the same feel as 1.5.
- **Keyboard:**
  - Focusing the field opens the keyboard, lifts the composer and emoji row above it, and keeps the sheet at full height.
  - Typing turns the GIF button into a blue 46 × 28 pill with an up arrow (Post).
- **Posting:**
  - The new comment appears at the top at once, on a slightly lighter highlighted row labelled "Posting…".
  - The field clears and the keyboard stays open.
  - Once posted, the row reads "1s · Reply · Edit".
- **Reply:**
  - Tapping Reply shows a "Replying to user" bar with a 48 ✕ above the emoji row, and prefills the field with "@user ".
  - The avatar slot becomes a camera icon.
  - The reply appears indented under its parent at once. The mention is tinted blue, and the row is labelled "Posting…".
- **Liking a comment:** the heart fills red, and the count goes up at once with a small bounce. A long press on a comment's like count lists the people who liked it.
- **Back:** the first press closes the keyboard, and the second closes the sheet.

### 1.9 Share sheet

- A light sheet that opens at about half height (top at about y 340), with a drag handle. A muted line at the top notes that shared links are unique to the sender.
- **Top row:** a search pill 44 tall, and a "New group" button 44.
- **Recipient grid:**
  - Three columns of cells 137 × 128.
  - Each cell has an 84 avatar and a name of up to two lines (12 to 13sp), with a verified badge when it applies.
  - The grid scrolls, and dragging it up raises the sheet to full height.
- **Action row:** a fixed bottom row of 52 circles with labels that scrolls sideways: Add to story, an AI assistant, other apps, Copy link, Share (system), and more.
- **Selecting a recipient:**
  - A blue check badge appears on the avatar.
  - The action row gives way to a composer: a "Write a message…" field 48 tall, and a full-width blue Send button (379 × 44, x 16, radius 8).
  - Several recipients can be selected.
- **Send:**
  - The sheet closes at once and the reel keeps playing. No toast was seen.
  - In the DM thread the reel appears as a right-aligned card (178 × 322, radius 16): the author's avatar and name on top, a play icon in the centre, and a small reel badge. A forward and a remix button sit beside the card.

### 1.10 Rotation and landscape

- Not tested (see Method).
- What is known: the long-press sheet's first item, "View fullscreen", is the way into landscape; the Reels page itself stays portrait.
- Treat landscape as an open question until it is observed.

## 2. Stories

- **Opening:**
  - Tapping a tray avatar opens the viewer, fully open within about 1 s. The growth out of the ring is inferred, because no frame caught it mid-way.
  - The tab bar hides, and the ring turns grey ("seen") once its user's stories have all been viewed.
  - The tray keeps its scroll position after the viewer closes.
- **Layout:**
  - Black background, with the status bar kept.
  - The media sits in a rounded card from y 64 to y 795 (731 tall, radius about 8).
  - Under it is a 64 tall footer: a "Send message" pill (307 × 48, radius 24, 1 light border), then Like (40) and Share (40).
- **Header:**
  - The progress segments run across the top of the card, one per story, each 2 tall with 4 gaps. The played part is white over a translucent track.
  - Below them: a 32 avatar at x 12, the username (14sp bold) with a verified badge, a muted time ("21h"), and a second line holding the audio or the source when there is one (for example "♪ author · Original audio", or "Watch full reel ›").
  - ⋯ (48) at the right.
- **Tap zones:**
  - A tap on the right part of the card (about the right two thirds) goes to the next story.
  - A tap on the left third goes back one story.
  - At the last story of a user, a right tap goes to the next user.
- **Hold:**
  - Pressing and holding pauses the story and its progress, and releasing resumes it.
  - On this build the header and footer did not hide during a 3.5 s hold.
- **Swipe between users:**
  - A horizontal fling moves to the next or previous user with a **cube** turn, done in under about 400 ms.
  - A slow drag under about half the width springs back.
- **Swipe down:**
  - The card follows the finger down and shrinks slightly (to about 95%), with its corners rounding over a dark background.
  - Releasing past about a quarter of the screen closes the viewer back to the tray.
- **Swipe up:** opens the reply or interaction surface when the story allows it (not exercised beyond the reply bar).
- **Reply bar:**
  - Tapping "Send message" pauses the story and dims the media to black.
  - It shows a 3 × 2 grid of large quick-reaction emoji over the dimmed media.
  - It lifts the field above the keyboard, with a microphone icon inside the field.
- **Like:** the footer heart fills red at once ("Liked Story"). There is no floating heart.
- **Timing:** a photo story lasts about 5 s; a video story lasts as long as the video, up to its own length. Each finished story moves on by itself, and the last one goes to the next user.

## 3. Other gestures

1. **Tabs pager:**
   - The main tabs live in a horizontal pager.
   - A drag left from Home pages to Reels, with the pages side by side and following the finger. The tab bar's selected pill moves to the new tab.
   - A drag right from Home opens the camera, which is the container to the left. Its top bar has Back to Home, and its bottom has a POST · STORY · INSTANTS · REEL mode picker, a 76 shutter, a gallery thumbnail and a flip button.
   - Messages is a tab of its own: there is no right-hand Messages panel on Home.
2. **Feed carousel:**
   - The pages sit edge to edge and follow the finger 1:1, then snap to the next or previous page.
   - A "n/N" counter pill sits at the top right of the media (dark translucent, about 35 × 22, radius 11).
   - Dots appear under the media.
   - The first page shows no previous page.
3. **Pinch zoom:**
   - Pinching a feed image or video lifts it out of the page over a dimmed screen. It follows the scale and position of both fingers.
   - On release it springs back to its place, in about 250 ms.
   - It is a peek, not a persistent zoom.
4. **Pull to refresh:**
   - The list moves down under the fixed top bar, with heavy damping (a finger movement of 267 moved the list about 137).
   - A thin grey ring spinner (about 30) spins in the gap that opens.
   - On release the content stays held open while loading, then slides back, and new items replace the old.
   - The story tray reorders.
5. **Swipe back:**
   - Gesture navigation's edge swipe acts as system Back when the finger lifts. The page does not follow the finger.
   - Back pops the pushed screen at once, with a short slide and fade.
6. **Sheets:** every sheet has a handle and follows the finger. It springs back from a slow, short drag and closes on a flick or past about a third of its height (sections 1.5 and 1.8).
7. **Tab re-tap:**
   - Re-tapping Home scrolls the feed to the top and refreshes it.
   - Switching to a tab keeps where that tab last was.
8. **Feed double tap:** likes the post in place, with the heart of 1.4 at the tap point. The official feed has no full-screen photo viewer, so a single tap does not open one; its exact single-tap effect was not tested.

## 4. Loaders and transitions

- **Image placeholders:**
  - While a feed image loads, its box is drawn at its final size, filled with a light grey gradient that fades downward, with the post header already shown.
  - Story avatars show a plain light grey circle inside their ring.
  - Images appear with a short fade, about 150 ms.
- **Shimmer:** used for whole grids that are still loading (the audio page, profile grids). It is a slow light sweep over grey blocks.
- **Spinners:** a thin grey ring (about 30) for pull to refresh and for more items at the bottom of a list. The ring spins and its gap varies.
- **Push:**
  - A pushed screen such as a profile slides in from the right (inferred; no frame caught it mid-way), over the previous screen, in about 250 to 300 ms with deceleration.
  - The profile appeared complete within 0.8 s, from cache, with no skeleton.
- **Pop:** the reverse, slightly faster.
- **Like bounce:**
  - The heart icon scales up to about 1.2 and back over about 200 ms when tapped.
  - It changes from outline to red fill.
  - The count changes at the same instant.
- **Video start:** no spinner was seen on reels or feed videos during this session. Expect a poster frame first; that part is inferred.

## 5. Posting and messaging

- **Create a post:**
  - The ＋ button in the Home top bar opens "New post".
  - **Top bar:** Cancel (✕), the title "New post", and Next (blue text).
  - **Body:** a square preview (411), a "Recents" album picker with a chevron, and a 4 column gallery grid (101 tiles, with a camera tile first).
  - At the bottom, a floating pill switches between POST · STORY · INSTANTS · REEL.
  - Without photo access, the preview area says the app needs that access and offers "Turn on".
  - The flow was stopped here. Sharing a post goes through the website in the applet anyway (decision-0010).
- **Comment and reply:** see 1.8.
- **Like a comment:** see 1.8.
- **DM thread:**
  - **Header** (56): Back, a 36 avatar, and the name and handle on two lines.
  - **Composer:** a 50 tall pill with a lightly blurred background and the hint "Message…". The send button is a purple paper plane in a 52 × 36 pill.
  - **Sending:** the message appears at once as a purple pill bubble on the right (about 37 tall, radius 18). The field clears, the keyboard stays open, and the send button dims until there is new text.
  - The inbox row then reads "Sent just now".
- **Sharing a reel to a DM:** see 1.9.

## 6. The applet today

- **Session:**
  - The Hacklet applet (a development build) was signed in.
  - Home, the story tray and the feed loaded with the operator's account data.
  - Nothing was signed in or out.
- **Home:**
  - A custom screen:
    - A script wordmark, a heart and the Hacklet menu.
    - A story tray with 66 avatars and orange rings, unlike the official tray's 85 avatars with gradient rings.
    - "For you / Following / Favorites" tabs, and posts.
  - The tab bar's order and icons match the official app, except that Messages uses a different icon.
  - On opening, Home **first drew an older cached feed and then swapped the content in place**, with no transition: the first post and the tray both changed under the reader.
- **Reels tab:**
  - It leaves the applet for the website (decision-0006).
  - The page loads instagram.com and **first shows the website's own Home** (its tray, a feed post and a "Use the app" bar) with a loading bar, then redirects to Reels. This is the "website Home" seen in an earlier visit.
  - The website then sits below Hacklet's website chrome: a title row with Done (56) and a blue notice, "This page opens on the website. Done takes you back to Instagram." Together they take **144 dp from the top**.
  - The website's own bottom nav replaces the applet's, in a different order (Home, Search, Reels, Messages, Profile).
  - In the website's reel pager:
    - A drag follows the finger, but a drag of 267 dp sprang back.
    - A tap showed no pause overlay.
    - There is no audio row, no audio page, no long-press sheet and no Auto scroll.
    - The video is muted by default.
- **Stories:**
  - Tapping a tray avatar also leaves for the website, with the same 144 dp of chrome.
  - The website's story is an inset card with ✕, mute and ⋯ in its header.
  - There is no growth from the ring.
  - A horizontal swipe changes user with a slide and fade instead of a cube.
  - A swipe down did not close the viewer.
- **Feed double tap:** **opens the media viewer instead of liking.**
  - The first tap opens the viewer, because the whole media box is a button.
  - The viewer keeps the applet's tab bar visible.
  - Its Close button is at the top left (x 8, y 40), where an on-screen overlay can cover it.
  - A swipe down does not dismiss it; only Back or Close do.
- **Feed carousel:** prev and next buttons and dots, with no swipe.
- **Pull to refresh:** a floating white circle with a refresh arrow comes down over the content, and the list does not move. The official app moves the list down and shows a thin ring in the gap.
- **Avatars:** post headers often show a grey circle with the first letter instead of the profile picture, because the image host refuses the applet's requests. The official app always shows the picture.

### 6.1 Bugs and gaps, by priority

1. **Reels are on the website.** They come with the website's Home flash, 144 dp of chrome, a second bottom nav, failing pages, and no pause overlay, audio row, audio page, long-press sheet or Auto scroll. This is the main gap for this problem.
2. **Stories are on the website.** There is no growth from the ring, no cube between users, and no swipe down to close.
3. **The feed double tap opens the viewer instead of liking in place.** The viewer cannot be dismissed with a swipe down, keeps the tab bar, and its Close button can be covered.
4. **Feed carousels have no swipe** and use buttons instead.
5. **No pinch zoom** on feed media.
6. **Comments are a full screen, not a half-height sheet** that shrinks the reel. There is no share sheet either: Share opens the website.
7. **Home shows stale content and then swaps it** without a transition.
8. **Pull to refresh does not move the list,** unlike the official app.
9. **Smaller tray:** the avatars are 66 instead of 85, with flat orange rings instead of gradient rings.
10. **Audio is reduced to a subtitle string.** There are no audio fields (id, title, artist, cover, length, reel count) and no audio route.

## 7. Where things live in `src/`

| Topic | Where | State |
| --- | --- | --- |
| Reels route | `routes.ts:15` puts `/reels/*` and `/stories/*` in `WEBSITE`; `routes.ts:37,39` send `/reel/:code` to the post screen; `app.tsx:98-100` sends the Reels tab to `/reels/` with `viewWebsite` | Website, no reel screen |
| Reel pager, progress, mute, rail, info block | none | Missing |
| Audio row, audio page, playlist | `adapter/normalize.ts:311-313` folds `music_info` into one subtitle string, and a location replaces it (`:326`); `adapter/read.ts:159` is the page fallback | Missing (only a string) |
| Website players | `page/quiet.ts:9,16` leaves the website's players alone; `main.tsx:11-13` matches viewer paths for Done | Website |
| Media viewer | `screens/media.tsx`: a scroll-snap track (`theme.css:248,250`); `<video controls loop>` (:81); double tap timed by hand with `DOUBLE_TAP_MS = 300` (:10, 40-49), likes but never unlikes; Close at :52 | Exists, no swipe to dismiss |
| Heart burst | `.viewer-heart` in `theme.css:256-258`: 96 px, 0.8 s ease-out, 0.4 to 1.1 to 1 scale then fade | Exists in the viewer only |
| Feed post media | `components/post.tsx:119`: the media box is a button that opens the viewer (`data-viewer-source`) | Opens the viewer; no feed double tap |
| Feed video | `components/post.tsx:50-72`: a play badge, pause below 0.4 visibility, `preload="none"`; `ui/video.ts` plays one at a time; the play badge (:126) opens the website | Exists |
| Carousel | `components/post.tsx:130-137`, `theme.css:145-152`: buttons and dots | No swipe |
| Story tray | `screens/home.tsx:100-119`; Avatar and ring at `components/ui.tsx:57-67`; `theme.css:120-130` | Exists |
| Story viewer | `adapter/pages.ts:140-147` `openStory`, with the fallback in `ui/stories.ts:14-29` | Website |
| Pull to refresh | `ui/pull.tsx`: trigger 72, max 112, damping 0.5, `END_MS` 150; `theme.css:66-75` | Exists, list does not move |
| Long press | `ui/press.ts` treats a hold of 500 ms or more as no action | No long-press actions |
| Pinch zoom, edge back, bottom sheets, like bounce, image fade-in | none | Missing |
| Skeleton | `components/ui.tsx:77-80`, `theme.css:226-244`: `skeleton-in .2s .12s`, shimmer 1.4 s linear over a 300% gradient, #efefef / #f8f8f8 (dark #1f1f1f / #2c2c2c) | Exists |
| Spinner | `theme.css:63-64`: 24 px, 2.5 px border, 0.8 s; used for loading more (`components/more.tsx:48`) | Exists |
| Push and pop | the SDK's ScreenStack (`app.tsx:66`, `.stage` at `theme.css:57`); viewer growth from `data-viewer-source` | Exists |
| Tab re-tap | `app.tsx:105`: Profile scrolls to the top; Search and Messages reset; Home does nothing | Partial |
| Comments | `screens/comments.tsx`, a full screen | Not a sheet |
| Share, More | `components/post.tsx:114,145` open the website | Website |
| DM | `screens/messages.tsx:51,77-90`; `sendMessage` at `adapter/pages.ts:209` | Exists |
| Create | `screens/home.tsx:58-75` calls `openCreate` (decision-0010) | Website |
