# Current specification

Problem ID: instagram-applet · Problem: Instagram applet with PRD feature parity · Spirit animal: 🦩 Flamingo

## Identity

Name Instagram, id `instagram`, origin https://www\.instagram\.com. Created 2026-11-13T14:17:46+05:30. Template `react`: the UI is React, through `mount` and the hooks of `hacklet/sdk/react`.

| Version | Value |
| --- | --- |
| Manifest schema | 6 |
| Bundle format | 3 |
| Protocol | 3 (a bundle built before it shows "Needs update" until rebuilt) |
| Page control API (`adapterApi`) | 1 |
| Applet version | 0.5.0 |
| SDK and tools | `hacklet` 0.0.3 |
| Kit | 0.0.3 (see `hacklet/kit.json`) |

## Product scope

### Request

The user asked for an Instagram applet built from the PRD "Photo and Video Social App (Instagram Feature Parity)" and its 55-screen wireframe set, both local and untracked at the Hacklet checkout root. It must be built in full, tested on an emulator (never the connected phone), and signed in with the operator's instagram.com test account.

The user chose **website-backed scope** (decision-0002). The applet draws custom screens for everything the instagram.com mobile website shows and acts through the website's own controls. Flows the website owns, or that Hacklet forbids an applet to rebuild, show the website in the same session: sign-in, sign-up, password, camera and upload, editors, Live, calls and settings changes. PRD features that instagram.com does not offer are listed as **not possible** and are not mocked.

### Design reference

The wireframes are the visual reference.

- Tokens: background `#FFFFFF`, surface `#F5F5F5`, field `#EFEFEF`, border `#DBDBDB`, text `#0F0F0F`, muted `#6B6B6B`, action blue `#2457D6`, story ring `#E8503A`, Close Friends `#1E9E5A`, like `#E0245E`, and dark `#000000` for Reels and Stories.
- Type: Inter-like system type. Username 14/700, body 14/400, meta 12–13 muted, titles 16/700, profile name 18/800.
- Radii: buttons 8, cards and inputs 12, sheets 16, chips full.
- Navigation: five bottom tabs: Home, Reels, Messages (center, unread badge), Search, Profile (avatar). Create "+" sits at the top left. The heart at the top right of Home opens Notifications, and the wordmark opens the feed switcher.

Hacklet adaptations:

- The shell's menu button owns the top-right 44 dp corner. Top-right icons sit to its left.
- The wireframes' back arrows call the router's Back.
- The placeholder wordmark "frame" becomes the text "Instagram".
- The launcher icon is Instagram's favicon tile, full bleed (decision-0016); no other Instagram artwork is copied.

### Feature map

Delivery is **Applet** (a custom screen over website data, with actions through the website's controls), **Website** (instagram.com in the same session) or **Not possible** (instagram.com has no such feature). The Applet column lists what is built; **Not built** lists planned applet work that is not done and shows the website today.

| PRD area | Applet | Not built | Website | Not possible on instagram.com |
| --- | --- | --- | --- | --- |
| 1 Onboarding | Signed-in detection, sign-in prompt, account switcher | | Log in, sign up, forgot password, profile setup, sign in to another account | Teen Account creation flow |
| 2 Home | Share and More sheets, top bar, stories tray, post cards (finger-tracked carousel, pinch zoom, muted playback after input with sound control, likes, caption with more, comment count, time), double-tap like with a heart at the finger, like with a bounce, save, For you / Following / Favorites tabs, load more, a reload merged in place with a New posts pill, tapping Home again scrolls up and refreshes (decisions 0018, 0019), View website when an Instagram prompt blocks loading (decision-0137) | "Caught up" marker, wordmark switcher (tabs instead) | Instagram recipients, report, playback without a media URL | GIF comments |
| 3 Stories | Stories tray (85 dp rings, seen state), native story viewer (bars, tap thirds, hold, cube swipe between people, swipe down to close, video that starts muted with a sound toggle), replies, reactions and like through the story page (decision-0020), Your story ring | | Camera, editor and highlight replies | |
| 4 Reels | Native Reels pager (decision-0021): vertical paging, tap to pause, double-tap like, long-press options (speed, auto scroll, captions, full screen), like, comment sheet, share (copy link, Android share), save, follow, caption, song chip, audio page with its reels grid; profile reels open the pager | Repost | Sending to a person in Direct, Use audio (camera) | Remix, Series, Friends tab |
| 5 Creation | Create sheet, JPEG picker, preview and caption draft | | Editing and final Share | Reel timeline editor, Live from the web |
| 6 Explore | Explore grid, account search, hashtag suggestions, keyword and hashtag grids, load more | Place pages | QR scan | Map, Audio and Places tabs |
| 7 Profiles | Profile menus, sharing, linked highlights, own and other profile header, Posts / Reels / Tagged / Saved (own) grids, follow and unfollow, Message, followers and following with row follow, post screen, comments screen with posting | Saved collections | Edit profile, close friends, archive | Reposts tab, grid reorder |
| 8 Notifications | Activity rows grouped by period, Follow Back | | Notification settings | |
| 9 Messages | Inbox, chat (text, shared posts, images), send text, unread badge and read-only requests | Notes tray | New chat, chat details, media, voice, calls | Instants, Blend, games, scheduled messages |
| 10 Shopping and business | | | Professional dashboard, insights | Plus, gifts |
| 11 Settings and safety | Profile menu sheet | | Settings, Accounts Center, privacy, report | Family Center supervision |
| 4b Music (added, not in the PRD) | Music chip on posts, the media viewer and Reels, add the song to a Spotify or YouTube Music playlist (or Liked Songs) through that service's own page (decision-0017) |  | The service's sign-in; Open on a playlist | Instagram's original audio (not a released song) |
| 12 Cross-cutting | Layout skeletons with one shimmer, delayed loaders and a top hairline, fade-in pictures, a centred column on wide and rotated screens (decision-0019), stale copies, inline errors, empty states, light and dark themes, labels | Toasts with Undo | Uploads | Ranking, moderation |

### Core journeys

Status is implementation status. Evidence is in **Verification**.

| Journey | Expected result | Status |
| --- | --- | --- |
| Launch signed out | Instagram's sign-in as the website; Home after signing in | built |
| Home: scroll, open a post, Back | Feed returns | built |
| Like, double-tap like, save | The website's state changes; the icon follows it; failure restores the previous state. On a feed post Instagram has taken off its page, Like and Save open the post's page | built |
| Comments on a post | A sheet over the post at half height, drags to full; Reply selects the parent, with an explicit mention fallback; a comment shows "Posting…" then posted, or Retry; a heart likes a comment; posting goes through the website's box | built, sheet not yet verified on a device |
| Feed tabs | The matching instagram.com feed; an empty one says so | built |
| Story ring | The native story viewer grows from the ring and plays the person's stories, then the next people's; Back or a swipe down shrinks it into the ring | built, not yet verified on a device |
| Feed gestures | Carousel swipe, double tap heart, pinch zoom, media viewer swipe down | built, not yet verified on a device |
| Reels tab | The native pager (decision-0021): swipe up and down, only the settled reel plays, the tab bar turns dark; Back goes Home | built, not yet verified on a device |
| Reel link, profile reels | The pager at that reel, paging through the source's reels; Back returns | built, not yet verified on a device |
| Reel: like, double tap, comments, share, save, follow | Shown at once, confirmed by Instagram's page or rolled back with a notice; comments in a sheet with the reel shrunk to a card | built, not yet verified on a device |
| Reel's audio | The audio page: cover, title, artist, length, reel count, Add to playlist, Use audio (website), a grid opening the pager | built, not yet verified on a device |
| Rotate on a reel | The same reel keeps playing, letterboxed, the chrome reflowed | built, not yet verified on a device |
| Search tab: explore, account search, hashtag, keyword | Results and grids; Back returns | built |
| Profile tab: own profile, grids, followers, saved | Own data; after sign-out the tab forgets the old account | built |
| Other profile: follow, message | Follow state from the website; Message opens the chat | built |
| Heart: notifications | Activity grouped by period; Follow Back | built |
| Messages: inbox, chat, send text | Thread; sent message appears | built |
| "+" create | Choose a JPEG, preview it and draft a caption. Finish in the website editor. Back asks before discarding a draft. | Partial. Native publishing lacks editor evidence. |
| Unrouted page, Done | The website, then the previous screen | built |
| Account change | Open Accounts from the profile, Messages, Settings or a long press on Profile. Add opens Instagram sign-in. A verified owner change resets the stack to Home. | Two-account row and switch need live verification. |
| Music chip, add to playlist | The sheet finds the song (exact by provider id, else by "title artist"), lists the service's playlists, adds through the service's own add menu and shows "Added to <playlist>" | built, not yet verified on a device |
| Connect a music service | That service's sign-in as the website in its own context; Done returns to the sheet | built, not yet verified on a device |

### Data authority

Instagram owns accounts, posts, stories, reels, comments, likes, saves, follows, messages and notifications. Hacklet keeps no feed across launches. The applet stores the dry-run switch locally. Account documents use the verified lower-case username, or `acct:<id>` after a confirmed username conflict.

| Document | Owner and contents |
| --- | --- |
| `receipts/<owner>:<action>:<target>` | Versioned pointer to the active journal field for an Instagram write. No submitted text |
| `accounts/index` | Device. Versioned list of route names, matched numeric ids when known and last use times |
| `settings/acct.<owner>` | Notification switches |
| `notify/acct.<owner>` | Notification ids, hashes and times |
| `drafts/acct.<owner>` | Text typed here by thread or post. The applet never imports website composers or saves an automatic reply prefix |
| `reels/prefs`, `music/prefs` | Device. Auto scroll and music choices |

Decision 0035. Before verification the applet uses defaults. First use copies legacy settings and marks once, then reads back the copies. A matching numeric id moves the account documents after a rename. Decision 0071. If a name changes hands, the new account uses a separate id key. The old documents remain untouched. A rename keeps any existing destination and copies only missing documents. Logs report conflict codes without account names, URLs or submitted text. Draft edits save after 250 ms of quiet or when the UI goes into the background. The applet shows a warning if saving fails.

### Open questions

None. Write actions during verification are allowed (decision-0005).

## Plan

The [native parity plan](plan-native-parity.md) tracks the current Android journeys, changes and measurement protocol.

Phases 0–9 are done on branch `feat/instagram-applet` of the applets repository; the dark story viewer and Reels feed of phases 5 and 6 became website pages (decision-0006). Remaining work is the **Not built** column above. Version 0.1.0 is published for the first pull request; raise the patch version and run `hacklet applet publish` again before each later pull request that changes the applet.

## Contexts

Decision-0007.

| Context | Start URL | Tabs |
| --- | --- | --- |
| primary | https://www\.instagram\.com/ | Home, Reels (its hidden page serves the native pager, decision-0021), Profile; Notifications |
| explore (lazy) | https://www\.instagram\.com/explore/ | Search |
| direct (lazy) | https://www\.instagram\.com/direct/inbox/ | Messages |
| spotify (lazy) | https://open\.spotify\.com/ | none: the add-to-playlist sheet (decision-0017) |
| ytmusic (lazy) | https://music\.youtube\.com/ | none: the add-to-playlist sheet (decision-0017) |

The music contexts start on first use. Their origins are `open.spotify.com` and `accounts.spotify.com` for Spotify, and `music.youtube.com`, `www.youtube.com`, `accounts.google.com`, `accounts.youtube.com` and `consent.youtube.com` for YouTube Music. `decide` shows their website only when the person asked for it (Connect, Open; pin `user`); otherwise the context is custom and the screen guard draws nothing for it. The applet sends no request of its own to either site and never reads or types a password: it reads their pages' own answers and clicks their own controls.

## Routes

The router table is `ROUTES` in `src/routes.ts`, in match order. Every route except Home and the website ones needs the account. Home shows its own Sign in prompt when signed out, so Done on Instagram's sign-in page returns to it instead of leaving the applet. A URL without a route shows the website.

| Route id | Screen | Context | Ready reader |
| --- | --- | --- | --- |
| reels-audio (`/reels/audio/:id`) | audio-host, which opens the `audio` overlay | primary | |
| reels-tab, reels-code (`/reels`, `/reels/:code`) | reels-host, which opens the `reels` overlay | primary | |
| `website-*` (other Reels pages, stories, accounts, create, challenge, new chat) | website | | |
| home | home | primary | `ready.feed` |
| activity | activity | primary | `ready.activity` |
| keyword, tag | keyword | explore | `ready.keyword` |
| search | search | explore | `ready.search` |
| explore | explore | explore | `ready.explore` |
| requests | requests | direct | `ready.requests` |
| inbox | inbox | direct | `ready.inbox` |
| thread | thread | | `ready.thread` |
| comments | comments (presented as a sheet) | | `ready.comments` |
| post, user-post | post | | `ready.post` |
| reel, user-reel | reel-host, which opens the `reels` overlay at the reel | | `ready.post` |
| followers, following | follows | | `ready.follows` |
| profile-reels, profile-tagged, profile-saved, profile | profile | | `ready.profile` |
| `website-<reserved>` (Instagram paths `/:user` would match) | website | | |

Overlay screens (`OVERLAY_SCREENS`): `accounts`, `create`, `media`, `story`, `settings`, `reels` (params `source` tab, grid, audio or code; `key`; `code`; `context`) and `audio` (`id`, `context`).

Back and Done leave New message and Edit profile through their website routes without a user pin. A website opened for Share or More from a feed post returns to the feed. View website from a Reels viewer remembers the overlay. Back closes the top layer first. At Messages, Explore, the own profile or the Reels tab it goes Home. On a Home variant it restores For you. On scrolled Home it returns to the top before leaving. The five duplicate reserved paths now use only the earlier website routes.

The routes are Instagram's. On a music context's page `signInUrl` is null and no account or ready evidence applies; those pages never draw a screen.

## Website inspection

Phase 1 read the instagram.com mobile website in the Hacklet WebView on `emulator-5554`, signed in with the test account. Hooks the page module relies on:

| Page | URL | Stable hooks |
| --- | --- | --- |
| Any | | Global nav links `a[href="/"]`, `/explore/`, `/reels/`, `/direct/inbox/`, `/notifications/`; own profile is the nav link whose `img` alt is "<user>'s profile picture" |
| Sign-in | `/accounts/login/` | The website's own form; a "Check your notifications on another device" challenge can follow |
| Home feed | `/` (`?variant=following`, `?variant=favorites`) | Each post is an `article`; the key is the shortcode of the link that holds `time[datetime]` (`/<user>/p/<code>/` or `/<user>/reel/<code>/`); author `a[href="/<user>/"]`, `svg[aria-label=Verified]`; media `img` alt "Photo by …"; carousel `ul > li` with `button[aria-label="Go to slide N"]`; video is `video[src^=blob:]` beside a poster `img`; `section` with `svg[aria-label=Like]` (`Unlike` when liked), the like count in the next `span[role=button]`, `Comment`, `Repost`, `Share`, `Save` (`Remove` when saved); caption `span[dir=auto]` with a "more" button. Synthetic clicks on the Like and Save buttons work |
| Home prompts | `/` | A modal `[role=dialog]` over Home, such as "Save your login info?"; the page does not scroll while it is open |
| Stories tray | `/` | `div[role=button][aria-label^="Story by "]`, "not seen" in the label; no links, opens by click |
| Post | `/<user>/p/<code>/`, `/p/<code>/` | One `article`; "View all N comments" links to `/p/<code>/comments/` |
| Comments | `/p/<code>/comments/` | Rows of avatar link, username, text, `time[datetime]`, "N likes" link `/p/<id>/c/<cid>/liked_by/`, Reply, `svg[aria-label=Like]`; `textarea[aria-label="Add a comment…"]` inside a `form` |
| Profile | `/<user>/` | `header`: avatar img, `h2` username, Verified, counts as "N posts", `a[href$="/followers/"]`, `a[href$="/following/"]` (exact count in `span[title]`); name, bio, links, "Followed by"; a `Follow`/`Following` button and `Message`; grid links `/<user>/p/<code>/`, `/<user>/reel/<code>/` with `svg[aria-label=Carousel]` or `Clip`; tab links `/<user>/reels/`, `/<user>/tagged/`, and `/<user>/saved/` on one's own profile |
| Followers | `/<user>/followers/`, `/following/` | Rows of username link, name and Follow button |
| Explore | `/explore/` | Grid of `a[href^="/p/"]`, `svg[aria-label=Reel]` on reels |
| Search | `/explore/search/` | `input[placeholder=Search]`; results sit in a `nav` inside `main`: account rows `a[href="/<user>/"]` with avatar, username, Verified and a subtitle, and hashtag rows `a[href^="/explore/tags/"]` with the tag and "N posts". Hashtags: `/explore/search/keyword/?q=%23tag` (an `h1` and a post grid); `/explore/tags/<tag>/` redirects there. The box empties on Back |
| Notifications | `/notifications/` | Rows `div[data-pressable-container]` with text, `abbr[aria-label]` time, optional profile link and "Follow Back" button; period headings ("Today"); "Suggested for you" list |
| Inbox | `/direct/inbox/` | No `main`; `h1` "Messages"; Notes tray; Messages and Requests tabs; `/direct/new/` |
| Reels | `/reels/` | Redirects to `/reels/<code>/`; players play `blob:` video. Identify a single player by its media id, shortcode, permalink or known video or poster. A centered player without that evidence needs the matching route and a unique owner. Follow needs an author link by the button. Verify on the phone. |
| Stories | `/stories/<user>/` | "View as <user>?" interstitial, then the player (decision-0006) |
| Favorites, Following feeds | `/?variant=…` | An empty feed shows an `h3` heading and no `article` |
| Create | `/` | The header Create icon opens the Post and Story menu; it opens a `[role=dialog]` with Post and Story. `/create/select/` is an account's profile, not a create page |
| Chat | `/direct/t/<id>/` | The inbox stays in the DOM inside `[role=navigation]` with the account's own name in an `h2`; on Direct without bottom navigation only one valid username in that region can identify the sender. The chat title is the first `h2` outside it |

## Page module

`src/page.ts` defines the page module (`definePageModule`); `src/page/start.ts` publishes the feeds of `src/shared/feeds.ts`, `src/page/normalize.ts` turns Instagram's answers into rows (unit-tested in `test/normalize.test.mjs` with constructed fixtures), `src/page/mutations.ts` records Instagram's answers to writes, and `src/page/act.ts` holds the write commands. The DOM readers of `src/adapter/read.ts` remain for what no answer carries.

One `page.net.tap` on `/api/v1/`, `/api/graphql` and `/graphql/query` copies the answers the page receives. A feed and key an answer filled is left alone by the DOM; the DOM fills a feed only for a page whose answer was not tapped (a server-rendered first page, or an answer of a shape the normalizers do not know). Lists accumulate per feed and key, the DOM's rows and the tapped pages in one state (`src/page/lists.ts`), each capped. Where a page goes is decided by its content, never by the clock: into an empty list as it is; below when its request carried a cursor; on top when it holds the list's first row; otherwise below, merged in place. The profile link or Direct navigation heading identifies the account. Only a matching profile or story answer supplies its id. The page marks earlier rows again when it learns the username. Another account clears the lists. Ids past 2^53 are kept as strings. A GraphQL answer is a write only by its exact mutation name (`GRAPHQL_WRITES`), and a write answer without an id confirms no write.

| Feed | Key | From answers | From the DOM |
| --- | --- | --- | --- |
| `home` | feed variant, 150 visible or retained | timeline connection | articles, including new ones after the known tail |
| `stories` | none | `reels_tray` | story rings |
| `stories.media` | reel (16 kept) | `reels_media` | none |
| `post` | shortcode | media info, `web_info` | the post page's article |
| `comments` | shortcode | v1 comments, GraphQL comments | comment rows and a separate `caption` value |
| `profile` | user | `web_profile_info`, user query | the profile header |
| `public.profile` | twenty slots, primary only | public header and up to eighteen explicitly public tiles | none |
| `grid` | profile section, Explore or keyword, up to 150 tiles | `user_timeline`, clips, `usertags`, saved, `explore_grid`, `top_serp`, tags | tiles |
| `profile.links` | user | none | linked highlights and archive destination |
| `people.search`, `people.results` | list, list and query | none | field availability and matching accounts |
| `requests` | none | none | Direct request rows or confirmed empty state |
| `people` | user and followers or following | `friendships` followers, following, `show_many` | rows |
| `search.recent` | active account | none | up to 20 account and hashtag links under a Recent heading. No history on disk. |
| `search` | normalized query | `topsearch` | account and hashtag rows |
| `activity` | none | `news/inbox` (with each row's time) | notification rows |
| `session` | none | none | the navigation bar: own user and picture, or signed out |
| `threads`, `thread`, `messages` | none, thread, thread | none (Direct comes over a socket) | inbox rows, chat header, messages |
| `mutations` | none | like, save, follow and comment answers | none |
| `badges` | none | `notifications/badge`, `news/inbox` counts, `direct_v2/get_badge_count` | the Notifications and Messages links' counts |
| `reels` | `tab`, `user:<name>`, `audio:<id>` (40 each) | clips answers on the Reels tab, a profile's reels and an audio page (`src/page/reels.ts`) | none |
| `reels.audio` | audio id (value) | the audio page's answer: `music_info` or `original_sound_info`, reel count | none |

| Command | Does |
| --- | --- |
| `act` | `{ action: like, save or follow, code or user, on, id?, dryRun? }`: clicks Instagram's own control, only when one article, reel player, profile header or row proves the target and exactly one control matches; otherwise fails closed. Then waits for Instagram's answer in `mutations`. `dryRun` reports what it would click and clicks nothing |
| `accounts.open`, `accounts.read`, `accounts.add`, `accounts.switch` | Open the own profile dialog. Read unique rows and counts. Add opens login and Switch requests a matching account. The session feed establishes the owner. |
| `create.post` | Verify the account, menu and single JPEG input. Select Post and bind the input to this document and file. |
| `create.attach`, `create.editor` | Consume the choice once. Check for the editor separately and reveal the same website document on possible delivery. |
| `media.target` | Check for the Home article and its Like control before requesting a write. |
| `home.position` | Compare the offset and bottom with the last Home scroll target. Report whether another correction is needed even with logging off. |
| `story.heart` | Report the item, viewer and control checks, reply availability and whether the supplied account matches. Return no identifiers. |
| `comment` | `{ code, text, parent?, id?, dryRun? }`: fills the post's own comment box and posts, under the same proof |
| `actResult` | The outcome of the last write, when the invoke's own outcome was unknown |
| `follow.state` | Read the relationship on the matching profile for a checked follow. The original `act` grant covers both Unfollow clicks. A withdrawal can answer without a dialog. |
| `reveal` | `{ code }`: scrolls toward a post the site took off its page, by the feed's order, until its article shows; `act` is tried once more after it |
| `locate` | `act` as a dry run: reports what a write would click, clicking nothing |
| `loadMore` | Scrolls once past the last measured item. The list selects the comments container, connections or inbox. Reports missing layout without scrolling. Home and grids wait for new visible keys |
| `openStory`, `openCreate`, `message`, `search` | Open a story ring, Home's Post and Story menu, a profile's Message, or fill the search box |
| `reels.go` | Check the mounted player and optionally scroll it into view. The session opens the watched permalink when the tab misses. |
| `reels.more` | Checks the source key and scrolls once past the mounted players or tiles |
| `comments.like` | Click the heart of one matching comment on the post's comments page. |
| `comments.likeResult`, `comments.state` | Read evidence for that submission or read the same comment's current heart on return from review. |
| `openThread`, `sendMessage` | Open a chat by its row key; send through Instagram's own message box, only in the chat whose id the URL and header prove, through the data layer's writes, with `dryRun` |

Response shapes not yet confirmed on a signed-in device: the timeline connection, `reels_tray`, media info and `web_info`, both comment answers, `web_profile_info` and the user query, the grid answers (`user_timeline`, clips, `usertags`, saved, `explore_grid`, `top_serp`, tags), `topsearch`, the `friendships` answers, `news/inbox`, the count answers (`notifications/badge`, `direct_v2/get_badge_count`, and the navigation badges' markup), and the write answers (their URLs and GraphQL mutation names in `GRAPHQL_WRITES`: a name missing from it leaves that write's outcome unknown, never wrong). Until then the DOM fills what an answer does not. Not yet taken from the request (unseen by the tap): the Home variant and the search query, both read from the page when the answer comes.

### Music page module

`startMusic` (`src/page/music/`) runs instead of Instagram's start on `open.spotify.com` and `music.youtube.com`. Each Instagram post or reel also carries `audio` (`src/page/audio.ts`): song or original audio, title, artist, cover, and Spotify or YouTube ids when Instagram gives them.

| Feed | Kind | From answers | From the DOM |
| --- | --- | --- | --- |
| `music.account` | value | Spotify `me.profile` (pathfinder); YouTube Music `account_menu` | the account button or the sign-in link |
| `music.tracks` | value, by query | Spotify `searchV2`; YouTube Music `/youtubei/v1/search` | search rows |
| `music.track` | value | Spotify `trackUnion`; YouTube Music `player` `videoDetails` | the track page or the player bar |
| `music.playlists` | value | Spotify `libraryV3` and rootlist; YouTube Music `get_add_to_playlist` | the add menu's options |
| `music.writes` | list (20) | Spotify playlist changes and collection writes; YouTube Music `edit_playlist` | the services' toasts and the "Already added" dialog |

| Command | Does |
| --- | --- |
| `music.openAdd` | Opens the service's own add-to-playlist menu for the track page or row |
| `music.add` | `{ playlist }`: clicks the menu option whose title matches exactly; reports a playlist that already holds the song as satisfied |
| `music.like` | Spotify's add (Liked Songs) switch on the track page |
| `music.result` | The outcome of the last add, by its token |
| `music.close` | Closes the menu (Spotify's "Don't add", or Escape) |

Shapes and selectors not yet confirmed on a device are listed in the changelog record of this change.

## Data

`src/data/` holds the feeds in stores (`feedStore`) without React. Each context opens a feed's store on first use and keeps the recently used ones, within Hacklet's watch limit; a store a mounted screen reads is never closed, and when every store is held a new one reads as an error. All personalized feeds stay in memory and start from live evidence. Another account settles pending writes as unknown. `known.ts` keeps the posts, tiles and profiles seen, so a tap draws its destination at once as a seed. `actions.ts` serializes Instagram writes per context, shows them at once, and shows the record again with an error when a write fails; a context running a write is held running. The session feed sets an epoch: another account (or none) closes every store and forgets every context's kept pages. `localStorage["instagram.dryRun"] = "1"` makes every write a dry run.

The page module publishes a list only when a row, its order or `complete` changes. It reads changed content promptly while a list is empty during startup. Later reads coalesce changes over 400 ms or two seconds on populated pages. Home reads the embedded timeline even when script text arrives after its element. The covered website mutes and pauses media, including Reels and stories. When revealed, Instagram controls playback in its viewers. On other revealed pages, playback needs a trusted interaction within the last eight seconds.

## Screens

A `ScreenStack` holds the screens; covered ones stay mounted and asleep. Long lists and grids are `VirtualList`s with a load-more sentinel, seven viewports ahead on Home, 4000 pixels on Explore and three viewports on other lists. They ask after a scroll or when the list is too short to scroll. Home also checks the sentinel after a new last post arrives, even if the scroll offset stays fixed. Pull to refresh reloads a screen's context, moving the list down with a ring spinner in the gap. Each screen loads with a skeleton of its layout (`src/motion/`), and Home merges a reload in place (decision-0019). In a post, the play control plays a video in place, the media opens the `media` viewer that grows from it, and the rest of the card opens the post (decision-0014). The media is a carousel with double tap, pinch and a delayed single tap (`src/gestures/`); the viewer covers the tab bar and closes on a swipe down (decision-0018).

### Stories

`story` is an overlay screen with the `viewer` presentation, like `media`; its stage reaches over the tab bar. `src/stories/open.ts` opens it from a ring or a story link with the people's order and points the primary context's hidden page at the story; `src/stories/viewer.tsx` draws the reels of the `stories.media` feed (`StoryReel`), keeps the hidden page on the shown item, and goes back to where that page was on close. `src/stories/page.ts` holds the page commands `storyView`, `storyPause`, `storyLike` and `storyReply` (decision-0020).

### Music

`src/data/music.ts` (`createMusicData`) holds the sheet's state without React: the song, the chosen service (stored in `music`/`prefs` with the last known accounts), each service's search (`slow` after 9 s, an error after 25 s), the best match (`bestMatch`: the provider id is exact, else a title and artist score), the playlists with Liked Songs first, and the add (adding, ok, duplicate, failed, unknown). `src/music/install.ts` creates it once (`installMusic`) and returns the person to the sheet when a service's website is closed. `src/music/` holds the UI: `SongRow` (the chip: a spinning cover disc, a "Title · Artist" marquee and a "+") and `AddToPlaylistSheet`, drawn once by the shell on a `BottomSheet` with two snap points, a spring and drag to dismiss. The sheet is dark over the media viewer and Reels and follows the theme elsewhere; skeletons hold every loading state's size; reduced motion stops the disc, the marquee and the spring.

## Notifications

Settings (the menu button on the own profile, an overlay screen) has a Notifications switch and one per kind: messages, likes, comments, new followers, mentions and tags. The switch calls `hacklet.notifications.enable()` in its tap; it is off by default and disabled where `limits.userActions` is missing. Settings belong to the verified account.

While they are on, `src/alerts/watch.ts` opens its own stores of `badges` in each context, `activity` in Home's and `threads` in Messages', and `src/alerts/detect.ts` decides (decision-0015). Nothing is requested or opened for them: they come only from what Instagram's pages load anyway, while Hacklet runs the applet. Rules: each source's first fresh copy in a run is its baseline (no backlog at a first run, a cold start or turning them on); a row is new past the newest activity time seen or, without a time, above the first row seen, and not among the ids seen; a count notifies by its rise, per context and source, and only the largest rise of a channel counts; the account's own activity and inbox rows whose preview is the account's own ("You: …") never notify; a changed inbox row notifies on its own only when Instagram marks it unread, a row without the mark only names the message a rise of the Direct count announces, and a row marked read never notifies; nothing notifies, and what waited is dropped, while the Notifications or Messages screen (or Instagram's own page of it) is in view; per channel, one notification a minute and 12 an hour, a burst as one summary that replaces the last; another account starts from empty marks. A notification opens the activity's post or profile, Notifications, or the inbox. Marks belong to the verified account. The watcher saves changes every 3 s and flushes them when stopped. When the account index has several entries, the active username starts the title.

### Reels and comments

Decision-0021. `src/reels/session.ts` keeps the session without React: each pager's place, playback (mute, speed, captions), notices, the hosts' step back after a pager closes, the overlay to open again after the website, and one-at-a-time moves of the hidden page (`ensureReel`, `ensureComments`, `ensureAudio`, `moreReels`). `src/reels/data.ts` keeps each pager's rows append-only (a link's or a tile's reel first) and reads the same overlays as Home. `src/reels/pager.tsx` is the `reels` overlay: three slots keyed by code, with the next video waiting for the current one to buffer, the header (hidden while paging forward), the rail (like, comments, share, save, more, audio disc), the author, Follow, caption and `SongRow`, the progress bar and the double-tap heart. `src/reels/sheets.tsx` holds the options and Share sheets, `src/reels/audio.tsx` the `audio` overlay, `src/reels/hosts.tsx` the hosts. `src/comments/sheet.tsx` is the comments sheet on the music `BottomSheet` (which gained `expand`, `footer`, `onClosed` and `className`), used by the pager and by the `comments` screen.

## Verification

### Native parity baseline, 2026-12-18

The earlier phone audit measured the following on applet 0.4.0. These numbers predate the changes.

| Measure | Baseline |
| --- | --- |
| Cold start, 7 runs, from `applet.open` | skeleton median 1085 ms (1028–1214); first post median 3215 ms (2741–4349); stories 3267 ms (2793–4472). Official app: 1.68–1.86 s to a complete Home |
| Screen shown / data | Home return 45–128 ms; Following 134 ms blank, data 3.1–3.7 s; Post 38–74 ms, data about 3.0 s; Comments 105 ms, 2–3 s; Story 81 ms, about 2.3 s, next account 2.4–3 s; Reels 47–92 ms, 1.0 s; Explore 33–109 ms, results 0.5–1 s, keyword grid 2.5–3 s; own profile 46–85 ms, up to 3.8 s; other profile 49–56 ms, header 1.0–2.1 s, grid 1.3–2.2 s; follower lists 65–71 ms, 1.75 s; Inbox 46–86 ms, up to 6.5 s first visit; Chat 28–45 ms, 2.1 s; Notifications 159 ms, 1.7 s; website pages visible after 1.0–1.4 s |
| Scroll frames p50/p90/p95/p99 ms, janky, longest | Home 19/30/36/53, 71.8 %; Home (2) 19/29/32/48, 66.3 %, 83 ms; Reels 21/32/38/65, 83.9 %, 76 ms; Reels (2) 29/40/48/77, 88.0 %, 271 ms; Explore 16/34/101/250, 44.1 %, 434 ms; profile grid 24/69/97/133, 82.0 %, 284 ms |
| Page frames over 50 ms | Home 3 of 134; Explore 16 of 49; profile grid 24 of 97 |
| Writes | feed like 842 ms, unlike 946; save 611, unsave 751; reel like first tap 4–7 s and failed 2 of 2; second tap 921–971; reel save 625; comment like 8.02 s, unsure, no message; comment post 1786 ms then reload; chat send refused 2 of 2 in 142–162 ms |
| Load more | posts: median 1643 ms over 42 calls, worst 4180, last timed out at 10.9 s; reels: 1.7 s, 6.9 s, then 10 s timeouts |
| List ends | Home near 60 posts (183 KB); Reels about 30; comments about 15 of 274; followers about 24; notifications 2 rows |
| Memory | cold Home: app 344 MB PSS, website process 210 MB RSS, others 105 and 58 MB; after about 10 min: app 420 MB PSS, website 381 MB RSS, others 133 and 59 MB, about 1.07 GB RSS in total |
| Processor, share of one core | idle Home 33 + 43 + 44 ≈ 120 %; reel playing ≈ 282 %; idle keyword grid 30/175/42; hung process 100–113 % |
| Bundle | UI 498,506 bytes (161,173 gzip); CSS 53,419 (11,170); page 192,019 (64,088) |

Step 0 passed typecheck, 73 tests, applet check and build with the existing five-context warning. The local build matched the raw byte counts above. Node gzip measured 161,488 bytes for UI JavaScript, 11,150 for CSS and 64,254 for the page. No new phone measurements.

Review fixes, 2026-12-11 (`.specs/review-reels-music.md`): `typecheck`, `test` (73, none added or changed), `hacklet applet check` (only the five-contexts warning, kept per decision-0017) and `hacklet applet build` pass after each group; installed on an Android phone, portrait.

- Checked on the device: reel like, unlike, save and unsave confirmed by Instagram's answers, with no "didn't confirm" notice; a comment posted from the sheet, whose title shows the count and adds one, the rail count with it (the test comments were deleted on the website); closing the pager and pressing Back goes Home and on, never back into the pager; paging through eight reels; Follow, then Following asks "Unfollow …?" and Unfollow reaches the website; "+" in portrait opens Instagram's Post and Story menu.
- Not checked on the device: Create in landscape (the phone could not be rotated), a reel video that fails, the end row after a stalled page, the muted autoplay fallback, the sign-in guard, the story viewer's later accounts.
- Still open: findings 7, 19 and parts of 11, 15 and 16 (see the review); the Reels website return now has a host guard. See step 3 for pending verification.

Device sweep, 2026-12-11: on an Android phone (Hacklet 0.5.0 debug build, development install), signed in, portrait and landscape. `typecheck`, `test` (73, no new tests), `hacklet applet check` (only the five-contexts warning of decision-0017) and `hacklet applet build` pass after each fix.

- Checked on the device: Reels paging, tap pause, double-tap like, options, Auto scroll (now held while a sheet is open), comments sheet with a posted comment, a reply and a comment like, share sheet and Copy link, the song row's music sheet, rotation; Home scroll, double-tap like, re-tap to top, pull to refresh; the first story ring opens the native viewer and plays; own and another profile, grids, Follow and Unfollow (now confirmed in the Following sheet), the following list; Explore grid, account search, a tile opening the post screen; Notifications (now read from rows whose time is plain text); inbox, a chat and sending a message; "+" in portrait, a photo post shared on the website and then deleted there; Music Connect opens the Spotify and Google sign-in pages and Done returns to the sheet.
- Fixed on the device: reel videos without a referrer, the sound toggle clear of the menu, Auto scroll during a sheet, the comment box and Post button, Connect for a service whose page never says it is signed in, Back closing the music sheet, Unfollow on a profile, a follow error's layout, Notifications rows, and Create in landscape never clicking another `#` link.
- Still open: the story viewer shows "Open on Instagram" for every account after the first (no media answer arrives for them); Create in landscape opens the website without its menu (the desktop side bar's Create is below the fold); like, comment and follow outcomes read "unknown" (the write answers are not recognized yet); Search's field gets focus without the keyboard until it is tapped; the comment sheet's count and times do not update; the post screen of a just-shared post shows "Open on Instagram" until Instagram has processed its image.

Native gestures, stories and loaders, 2026-12-11 (decisions 0018, 0019, 0020): `typecheck`, `test` (73, no new tests), `hacklet applet check` and `hacklet applet build` pass. Not checked on a device. To check, signed in: a ring grows into the viewer and the story plays with sound; tap thirds, hold, cube swipe and swipe down; the story is marked seen on Instagram afterwards; a reply, a reaction and a like reach Instagram, and a failure opens the story's page; Back closes the viewer and leaves the hidden page off `/stories/`; rotation keeps the story; carousel swipe and flick, double tap heart, pinch zoom and the media viewer's swipe down at 60 fps; tapping Home on Home refreshes without a jump; skeletons never flash on a fast load.

Native Reels and comments sheet, 2026-12-11 (decision-0021): `check` (only the five-contexts warning of decision-0017), `typecheck`, `test` (73 tests) and `build` pass. Not checked on a device. To check, signed in: the Reels tab opens the pager with no website frame; swipe tracks the finger, commits past 30% or on a fling, rubber-bands at the first reel, and runs at 60 fps; only the settled reel plays, sound toggles; tap pauses with the play glyph; double tap shows the heart and likes once; long press opens the options; Auto scroll advances at the end and survives a restart; rotating keeps the reel and its time, letterboxed; the header hides going forward; like, save and follow reach Instagram (with `instagram.dryRun` set to `1`, they report and roll back); comments open at half height with the reel shrunk, reply prefills, a comment posts and shows, Retry after a failure, the box stays above the keyboard; Copy link, Share to… and Send in Instagram (the website opens at the reel, Done returns to the pager); a reel link and a profile's reels open the pager at that reel and Back returns; the song chip and the audio disc open the music sheet or the audio page, whose tiles open the pager; `/p/<code>/comments/` shows the sheet over the post. Unconfirmed shapes: the clips answers' GraphQL roots, the audio page's answer, `video_subtitles_uri`, and the comment heart's markup on the comments page.


Notifications, 2026-12-10 (decision-0015): `check` (no warnings), `typecheck`, `test` (58 tests, 15 new in `test/alerts.test.mjs`) and `build` pass. Not checked on a device. To check, signed in: turning the switch on asks Android once and turns on; the count answers' and badges' shapes; a message or like from another account notifies within a minute while the applet is in the background, and not while Notifications or Messages is in view; a burst shows one summary; a cold start notifies nothing already there; tapping a notification opens the post, profile, Notifications or the inbox in the applet; switching accounts notifies nothing of the old one.


Review fixes, 2026-12-10: `check` (no warnings), `typecheck`, `test` (41 tests) and `build` pass. Not checked on a device. To check: signed out, Home shows Sign in and Done on the sign-in page returns to Home (if Instagram redirects `/` to its sign-in page, Done may return there again); with `instagram.dryRun` set to `1`, a like far down Home scrolls the page to the post and reports, a send and a comment report and send nothing; withdrawing a follow request reports its tapped answer; a story ring past the first few opens; a profile grid's first page comes from `web_profile_info`; the GraphQL mutation names of likes, saves, follows and comments.

Native feel, 2026-12-10 (decision-0014): `check` (no warnings), `typecheck`, `test` and `build` pass. Not checked on a device. To check, signed in, on the emulator: a CDN video plays in the WebView without a referrer, inline and in the viewer; the viewer grows from the tapped media; with `instagram.dryRun` set to `1`, `act` reports on the feed, a post, a profile and a followers list; a cold start shows the persisted Home; pull to refresh; load more fires near the end of Home, grids, comments and people; switching accounts clears every screen; and the response shapes listed under Page module.

Runtime speed upgrade, 2026-11-18 (decision-0012): rebuilt for Hacklet's protocol 2, where the app keeps each watch's last value and shows it at once as stale. `delivered` and the feed's failed check read the watch's data state (`watchStatus`). Home's `feed` and `stories` and the shell's `me` watches are kept on the phone for the next start; the inbox and chats are never kept. When Instagram shows no account and the applet last saw one, the applet forgets the kept pages. No list uses `VirtualList`. `check`, `typecheck` and `build` pass with no warnings. Not checked on a device. To check, signed in: a cold start shows the last feed and the Profile tab's picture at once, and kept pictures whose links have expired are replaced once the feed reads again; Back from a post or profile to Home lands at the same post; Show more; sign out, restart, and no earlier feed shows; Messages always loads fresh.

UX polish, 2026-11-15: skeletons fade in and shimmer. On an Android phone, signed out, the feed skeleton showed and then Instagram's login page. Signed-in screens were not rechecked, because sign-in stopped at Instagram's device-approval challenge.

Review fixes, 2026-11-14. Evidence kind: static only. `check` (no warnings, and no read of Instagram's script objects), `typecheck` and `build` pass. No device was used, so the changes are implemented, not device-verified: inbox keys from the title and picture, Send and Post after an unknown outcome, the message box holding text, "+" from Following, Profile after sign-out, and the Show more texts.

Device: AVD `Hacklet_Verify_API_37_1`, serial `emulator-5554`, Hacklet debug build, applet installed as a development build (latest revision 14), signed in with the operator's test account. Checked on the device by tapping the applet and reading the WebViews over the DevTools socket, 2026-11-13:

- Home feed, carousel, video poster, like, save, double-tap like, comments screen, posting a comment, load more (3 to 6 posts), Following feed, empty Favorites notice.
- Story ring opens the website viewer; Done returns Home. Reels tab opens the player; Done returns to the previous screen (Notifications) or Home.
- Explore grid; account search and opening a profile; hashtag suggestions; hashtag grid and its load more (24 to 48 tiles); keyword grid; a caption hashtag opens its grid; a grid tile opens the post screen.
- Own profile; another profile's follow and unfollow; followers and following with tab switching and row follow and unfollow; Message opens the chat.
- Notifications grouped by period; Follow Back.
- Inbox; chat header; sending a message.
- "+" opens Instagram's Post and Story menu; Done returns Home.

Not verified: signing in from the signed-out state (the session was kept), switching accounts, dark mode, large text, posting through the create flow, and video playback beyond opening the website player. Avatars from Instagram's CDN sometimes fail to load and show a letter instead.

## Development candidate, 14 December 2026

Use `npm ci` to install Hacklet 0.0.3 from the lockfile. Shared tap and pull recognition own gesture cancellation. Defer Explore and Direct until first use. Coalesce DOM reads at the pace of the active page. Bound the action queue, drop obsolete work on account changes and check the live account again before each guarded effect.

Local checks passed with 73 tests, typecheck, applet check and build. Device evidence is separate. No live write has been verified.

## Ordered feeds and action recovery

Retain a bounded timeline during incomplete reads and accept a complete empty feed. Reset screens on account changes. Combine rapid toggles and verify the original target before acting, including the unfollow dialog.

## Feed carousels

Render the current slide and adjacent slides. Keep the selected slide while its post remains in this account and feed. Cancelling a drag returns to the current slide. Arrow buttons remain separate from opening media. Signed-out Home has no pull refresh.

## Visible data and idle work

Profile grids request a window of rows. Explore keeps its bounded records in memory. Carousel neighbours use lazy decoding and lower fetch priority.

## Native parity verification

Step 1, Direct. A refused send keeps the draft and shows a reason and Retry below the box. An uncertain send keeps the existing check-first behavior. The four local checks passed with 73 tests. Synthetic headings rejected ambiguity and a different account. Still to verify on the phone are the inbox heading, the refusal UI, dry run and actual delivery in a designated chat.

Step 2, Reels. Decision 0126 keeps Like, Save and Follow on a matched tab player. Otherwise open the watched permalink before dispatch and verify the target there. Refuse ambiguous controls. Unfollow still uses the author's profile. Other pager sources can use the individual page. Verify the first tap, confirmation and whether the page moved.

Step 3, navigation. Local checks passed with 73 tests. The route table has no duplicate patterns. The coordinator's pin behavior explains how a website could remain visible after Back. Repeat each return on the phone to verify history, overlay restoration and retained scroll.

### Screen states and recovery

Home, profile and grid, search, post, comments, inbox, chat, people, activity, Reels, audio and missing story media share the same state rules. Signed out takes precedence. A ready feed with a recognized complete empty result or usable data supersedes an older route error. Show a seed or destination skeleton while waiting. Keep content through partial resets and show refresh failure alongside it.

Decision 0104. While waiting for the first result, a front screen tracks navigation, binding, page and account status, and feed delivery. Progress restarts the wait. Show a waiting notice after 20 quiet seconds, or 35 while navigating or unbound. A late result removes it. Retry reloads once. The 12 second pull indicator and diagnostic fault timer are independent.

### Measurement and forced failures

In Moksha Dev, open Instagram's Applet info, Troubleshooting, Debug log. Enable it before reopening the applet. Use the foreground console only for the flags below. The log contains event names, durations, counts, boolean results and fixed codes. Do not share raw logs.

- Compare `app.boot` and `app.first.data` against the navigation start. Script time starts in the first imported module. A seed is a local preview or a recognized embedded Home or Reels answer. Kept means stale or dated before the visit. Net covers other fresh page deliveries, including live document reads. Only the public profile preview can replay from disk.
- `app.open` records the first usable copy and a two-frame estimate of screen display. Compare with the SDK's `screen.shown` and a recording for motion. `app.tab` times selection or return. `app.refresh` measures reload to route readiness or failure. Age uses the last visible primary feed in that context. `app.more` counts newly delivered Home and grid keys even when a trim keeps the total unchanged. Reels also counts new keys across trims.
- `app.write` includes queue time and reel alignment. `app.reels.target` reports whether the current page worked. With `localStorage["instagram.dryRun"] = "1"`, Direct reports `app.send.report` with `accountMatch` and the box count. A dry run alone cannot confirm delivery. Check `app.navigation` and `app.reels.host` when returning from the website.
- `app.media` measures fading images and reel video loads. `app.sheet` times the opening animation through settling. `app.account` reports known or changed, with zero or one active account. When a store opens, `app.stores` counts open feed stores, their watches plus the session, and sizes of the learning, post, profile and tile maps. Router and alert watches are outside this count.
- To test recovery with the log enabled, run `localStorage["instagram.forceFeed"] = "home:error"` then `window.dispatchEvent(new Event("instagram.forceFeed"))`. Substitute `grid`, `comments`, `reels` or `post` for Home. Use `stalled` to wait 12 seconds or `twice` to repeat the wait after Retry. Check `app.recover` and a single reload per tap. Retry clears the flag after the last simulated failure. To cancel, remove that key and dispatch the same event. Never change the website's storage.

Step 5 passed all four checks with 73 tests. In-memory probes covered log gating, redaction, first data, refresh, paging, Direct identity, Reel targeting and recovery on all five feeds. A double tap issued one reload. The instrumented phone baseline measured 4578 ms median and 6048 ms worst to content over ten launches. Idle Home used 102 to 142 percent of one core. Home had 64 percent late frames, grids 61 to 77 percent and playing reels 72 to 93 percent. Home stopped at 18 posts. Aligned reel actions took 1351 ms at the median and opening another page took 6135 ms.

### Phone follow-up

V5. The Reels tab follows settled swipes with one bounded alignment. An exact video file can identify a player without a permalink. A tab URL alone never proves a write target. Compare `app.reels.align`, `app.reels.target` and `app.write` on cold and later reels. The individual page remains a slower fallback. Phone verification is pending.

V4. Home sends each slide image once and keeps the latest appended rows within its transfer limit. The visible list keeps older posts. A recognized article following the known tail can extend a tapped first page. An unchanged tail stops automatic scrolling and offers Try again. Check `app.more` for growth or a stalled outcome on the phone.

V9. Tapping Home from Messages or Search selects the primary context only on Home. Otherwise it replaces the current primary route with Home. Check `app.tab` and the next screen on the phone.

V2 and V3. Feed reels open the pager, and pictures and ordinary videos open the media viewer. A single Back should show the previous scroll position. Check for one `app.open` destination and no blank frame during the return.

V7. A plain photo caption opens `feed-post` over Home. Back returns to the same row. Links retain their own routes. Excerpts offer a separate full-post action. Website actions target the individual post. Verify `app.open` without an intervening website reveal.

V1. View fullscreen fills the available applet window. The shell and system bars remain under host control. Check `app.reels.fullscreen` on entry and exit, with the same video playing.

V8 and V11. The grid skeleton has three full-width columns of 3:4 cells. Selected grid and reel icons retain internal detail. Story rings surround an opaque placeholder. Check the wordmark, message arrows, avatars, reel options height and control labels on the phone. The sample-data statement in Applet info is outside the applet source and the installed manifest contract.

Step 6. An account change replaces the old screens with Home, so Back cannot reopen an old sheet. The first confirmed account inherits the previous notification preferences and marks once. Other accounts start with defaults. A signed-out page clears Instagram state. Missing identity during a page load or resume does not switch accounts. `app.account` reports the number of indexed owners and copied documents without identifiers.

### Write outcomes, step 7

| Control | Evidence and feedback |
| --- | --- |
| Like, Save and Follow in feeds, Reels, lists and profiles | Share the optimistic state for the same account and target. Check the live control after alignment. Show Requested on an outgoing request. Confirm Unfollow in a sheet. |
| Comment and story hearts | Use the same journal. A comment heart waits up to two seconds for a response or a changed heart on the same row. Check the result again after 400 ms on an observed action. A refusal offers Retry in the sheet. An uncertain tap offers Check. A story heart holds the viewer during the tap. Confirm a matched response or a changed heart that still matches after 400 ms. An uncertain heart opens review. |
| Comment, message and story reply | Keep typed drafts for comments and Direct. Show a local row during submission. Match a posted comment to a new row by the current author and text. Keep the list in place. |

Inline Home Like and Save have a 3.5 second budget to start. A media viewer missing its Home article can wait up to 12 seconds for the individual post before dispatch. Quick toggles, prepared Reel controls and story controls wait at most 1.2 seconds for readiness after targeting. Other writes can wait up to 15 seconds. Allow time for confirmation after a click. A refusal offers recovery. A possible write stays pending review. Needs checking opens the matching website entry. Done reads the current like, save or follow control when proven. I checked applies that observation and clears the review. A dispatching or unread receipt still blocks another write.

With detailed logging and instagram.dryRun set to 1, set instagram.forceUnknown to 1 in foreground local storage to simulate an uncertain outcome after locating a control. Remove both flags afterwards. Compare app.write, app.reels.target, app.sheet and app.review. Local checks and synthetic queue checks passed. Timing, delivery, website dialogs and the sheet return still need phone verification.

### Hidden page work, step 8

One response tap shares the parsed answer with Reels. On each document the page watches main content, Direct rows, the composer and navigation where present. Observers on the attachment points detect replaced containers. Missing content gets a short startup check. The 400 ms and two second delays above apply to changes. Covered Reels and stories pause. Revealing the website restores its viewer. The applet's Reels progress follows media time updates. Story progress stops while paused or covered. Verify 30 seconds each of idle Home and playing Reels, then check incoming messages, counts and story advancement.

### Refresh and story return, step 9

A pull, a re-tap at the top or a stale resume shares one operation for the route. A scrolled Home re-tap scrolls to the top first. Resume only refreshes a signed-in, visible Home older than five minutes, with no write underway. The applet can replace the previous list after ten minutes away. New posts wait below the header when scrolled. A story's final loaded item greys its ring locally until a newer item is known. The previous Home copy gets two seconds to rebind after the viewer closes. A persistent refresh failure still offers Retry.

Check app.resume for skipped refreshes and app.refresh for the route, reason, age of the last ready copy in seconds and final outcome. Compare ten seconds away with six minutes and confirm one refresh for overlapping pulls.

### Startup and data authority, step 10

The router restores navigation. The applet saves the primary tab and clears both on account replacement. Ready follows the first shell layout. Other screens initialize on demand or at idle after first Home data. A twelve second fallback covers stalled starts. The interactive modules together exceed the 350 KiB raw budget.

Only public.profile on primary may persist. Reserve twenty fixed slots of at most 165,000 payload bytes each. Match the full profile name. Require explicit public evidence for the profile and each tile from its own first page. Private or unknown profiles clear the slot. The preview omits relationship fields and cannot enable actions. A collision loses a preview. Home, live headers, live grids and all personalized feeds stay in memory. The disk label in app.first.data identifies the replay feed. The SDK does not report the physical cache tier. Check cold and warm returns on a phone.

### Tab history, step 11

Home owns the original primary entry. Reels and Profile share the peer entry. Back from these roots, Search and the inbox uses the same return as Home. A restored route with no known Home can replace the current entry. Search and Messages keep their contexts. Reselect a root to scroll up, then refresh. Reselect Reels to return to its first kept reel. A fresh list appends behind the kept reels. Verify app.tab for the requested destination, elapsed time, history operation and kept content. A missed destination after 2.5 seconds reports missed.

### Long lists, step 12

Home keeps up to 150 posts across bounded page updates. Grids keep up to 150 tiles and drop whole rows at the limit. The list compensates for removed heights and offers Back to top to reload. A single idle step on For you can load the second page. Further requests use a three-screen margin after scrolling. A short list that cannot scroll can still request more. A queued write takes priority over a waiting page request.

Compare app.more for added keys, total, duration and outcome with app.window for removed keys and retained count. Synthetic Home and grid runs retained 150. Verify position across trims, idle prefetch, retries, rapid flings, carousel selection, grid image coverage and frame time on a phone.

### Reels paging, step 13

Decisions 0042, 0104 and 0112. After a forward swipe or with Auto scroll, the pager requests more within six items of the tab tail or four on other sources. A site end flag stops paging. After a quiet tab request the pager tries one source restart before offering manual recovery. A dialog, alert, loading indicator or changed document blocks the restart. Comments still use the dedicated page. Back closes comments first.

Check app.more for ready, end, stalled, failed or retired, the added count and the current window size. Compare app.reels.play for time between requesting playback and the playing event with app.media for file readiness. A single tap pauses at once. A double tap restores the previous play state and likes once. Synthetic overlapping pages delivered 103 unique reels. The phone still needs an 80-reel run, a write at reel 40, frame measurements and a check of the end and retry controls.

### Recover Instagram writes after restart

Decision 0043. The receipts collection holds a versioned random journal key per account and action target while a decision is outstanding. No text enters the pointer. An old receipt still opens Needs checking. Back leaves it unresolved. Check app.write for JOURNAL on a storage or grant refusal and PRIOR_RECEIPT for review. A phone restart and delivery check remain pending.

### Wait for visible paging results

Decision 0044. Home and grids wait for a fresh route. A missing layout gets three more measurements over 1.5 seconds. One scroll releases the queue for writes. New foreground keys count as ready even after trimming. An explicit end stops requests. No growth after ten seconds offers Try again. Compare app.more added and total on a phone.

### Restore the Reels tab after a write

Decision 0045. Match exact alternate files or a unique poster plus the tab code. Allow one more lookup after a missed mount. The page guard still checks the control at click time. After a resolved individual fallback, app.reels.restore reports back and restored. Compare players and proven on missed app.reels.align and app.reels.target events. Phone timing and Back remain unverified.

### Distinguish failed images from retries

Decisions 0046 and 0108. Ordinary fading images get one delayed retry. Avatars prefer another known Instagram picture for that person, then initials or a silhouette. Check app.media for the selected source and verify the first twelve avatars after launch and Back.

### Keep Home and Settings controls legible

Decision 0047. New posts appears eight pixels below the sticky Home header. Settings headings and notes align with their rows. Each switch carries the visible label as its accessible name. Verify Notifications with a screen reader and the pill at large text sizes. Back still returns from Settings to Profile.

### Limit work on each Reels swipe

Decision 0051 supersedes the second player in decision 0048. Three slots share one active player. Both neighbors show posters. Progress follows timeupdate. The comments sheet opens its watches on demand. Compare app.reels.play prepared and ms with app.media and frame times. Verify reverse swipes, rotation, comments, pause and Back on a phone.

### Stop invisible foreground work

Decision 0049. The top line fades in during a slow load. Loading indicators settle after a few turns. Music labels truncate visually and keep the full accessible name. The comment clock and story progress run only in front. Verify idle Home after loading and after Back, with and without the debug log.

### Keep the paging sentinel in layout

Decision 0050. The website spinner returns on reveal or trusted input. On cover the applet disables it again. Compare app.page.motion, app.more and idle CPU. Verify Home and Direct still update after the website replaces a container. The website controls its own impression scripts.

### Reserve decoding for the visible reel

Decision 0051. Only the current Reels slot gets a player. Applet videos share playback ownership. Pausing and opening a blocking sheet stop playback. The comments card can play while visible. Check app.reels.play for playing count and source dimensions. Compare frame times, swipe delay, sound and Back on a phone.

### Keep paged results across streamed answers

Decision 0052. Home can append new articles after the last mounted overlap even when Instagram removed the published tail. A repeated response cannot prove completion. Reels inspects the same scroller again after a stalled delivery. The temporary end note offers Check again. Use app.more to distinguish bottom, end, stalled and ready.

### Match the active blob player and wait for actionable buttons

Decision 0053. A mounted match still needs the live account and target guard before a click. Inspect app.reels.target, app.write and app.write.refusal for timing and failed checks. A deadline after a possible effect still opens Needs checking. The shared receipt path covers chat on the released host. Verify cold sends and the first write per reel on a phone.

### Show a comment heart only for a real action

Decision 0054. The caption remains readable without Reply or Like. Pending hearts show their new state and cannot be pressed twice. Measure app.write for comment.like and check the evidence under decision 0116. A synthetic comment key alone cannot confirm a server mutation.

### Return from checking a write to its source

Decision 0055. Needs checking aligns its heading and rows. View website records the source before leaving. Done or Back restores it before the review reopens. Only a visit to the requested website document enables I checked. Verify app.navigation and app.review for Home and a reel with comments.

### Finish tab returns after a pending navigation

Decision 0056. Home returns through the recorded primary history. Back still respects the leave guard. Check app.tab for missed, mounted and kept on two cycles. On reopen the SDK restores its saved context and route. Check app.restore for the selected context and screen. A fresh document must wait for current account data. The host controls background closure.

### Keep Explore tile sources ready for a fling

Decision 0057. Explore uses a 4000 px lead for loading more. Profile grids and search results keep their delivery windows. Compare app.more with app.media and scroll.frames after long flings and Back. The earlier trigger can hide website latency without changing its duration.

### Read the first Home answer as soon as parsing ends

Decision 0058. When the restored route is Home, reuse one feed watch across startup and rendering. Compare app.home.delivery with app.first.data, app.boot and page.timing. The website still determines whether and when it supplies any posts.

### Build separate connection, renderer and viewer modules

Decision 0059. Run npm run build to package relative ES modules. The first stage starts the session. The second draws interactive Home. Other screens and sheets load on demand or at idle after Home. Compare app.boot and app.chunk on cold launch and after opening Reels immediately. The full interactive path still exceeds the raw target.

### Return playback to the revealed website

Decision 0060. View website can advance through Reels and stories beyond the initial touch. Done silences that document even when another context becomes active. Check app.page.motion around a reveal, a page change and Back. Keep the loading sentinel in layout.

### Page each list through its own scroller, step 14

Comments and chats now use virtual lists. Load more follows the visible tail. Connections expose search when the page has the field. Both activity URLs show the website's periods. A reply keeps its parent on retry. Phone checks remain open. Check deep paging, the last group, search and reply nesting on a post.

### Keep link sharing on the original tap, step 15

Feed captions expand in place. Reel captions scroll independently. Share and More offer Copy link, Android sharing and website destinations. Save uses the current post and Unfollow asks for confirmation when the follow state is known. Phone checks remain open. Check Android sharing, copy feedback, scroll position on return and website menus. Website actions open the target for manual completion.

### Keep requests read only, step 16

The Requests route reads its own list and empty state. Chats use the tapped row as a preview, show unsupported media links, and keep the multiline composer available during a send. A bottom observer protects the reading position. The Messages tab uses the primary unread badge. Phone checks remain open. Check the keyboard, consecutive sends, the new messages button and a populated request list. Capture the recipient picker and a selected result before replacing New message.

### Return profile edits to the same profile, step 17

The profile menu opens Settings, Saved, Archive, Close friends and Instagram settings. Other profiles offer sharing and website safety actions. The profile.links feed supplies linked highlights and archive destinations. Edit profile requests a fresh snapshot on return. Phone checks remain open. Confirm Back and Done without saving edits. Check a profile with highlights and the archive link.

### Hand the selected photo to the website editor, step 18

Decisions 0106 and 0113. The Create overlay keeps the photo handle and caption through Finish in Instagram and Done. With a selected JPEG, both Next and Finish in Instagram choose Post in the verified menu and attach once. A preview with Next or the recognized New Photo Post editor confirms handoff. A lost reply permits only a destination read. Uncertain attachments stay locked. Copy the caption before finishing in the website editor. Discard or account replacement releases the file. App closure or the SDK time limit can expire the handle.

### Switch through Instagram's own account dialog, step 19

The accounts overlay opens from Profile, Messages, Settings or a long press. The accounts.open, read, add and switch commands use the primary profile. Prior accounts and live matches appear together. Switching pauses notifications and new writes. After two seconds an unfinished write blocks switching. A completed switch command waits up to five seconds for the session feed to change the owner. A timeout asks the person to check the account and releases the switch lock. A verified change returns to Home. Back cannot restore the previous account's screens. Reviews stay with their owner. A running page operation keeps its context until it settles, even when the account change cancels the waiting operations. Phone checks remain open. Confirm sign-in cancellation and return. Capture a two-account dialog title, row roles, avatar labels, Add control and challenge before confirming switches.

### Start the viewer on the first tap, step 21

Videos start muted at 60 percent visibility. The viewer takes the current position and first tap, uses applet controls and measures slide width only on resize. Failed media offers a retry after one resync. The carousel keeps ten dots at most. Phone checks remain open. Verify gesture handoff during entry, sound, slide position, retries and decoder use during rapid scroll.

### Advance stories only after playback, step 22

Your story comes first. Video progression follows media events. A retry tile replaces failed media. The story.heart reader checks the item URL and the unique heart. The viewer can unlike, keeps failed replies, and shares the Reels sound preference. Adjacent faces warm available pictures and posters only. Phone checks remain open. Confirm five turns, timing, sound, likes and reply recovery. Identify the story mutation response and owner evidence if Instagram omits its navigation.

## Native feel

This build has no device evidence yet. Each unchecked item fails the acceptance gate until a phone check supplies evidence. These entries do not imply an observed runtime failure.

- [ ] Cold start signed in and signed out: no website flash and no skeleton flash; kept rows show at once. Both launch states need a phone trace.
- [ ] Every speed measure in [performance](../hacklet/factory/applets/guides/performance.md#budgets) meets its budget. Only bundle sizes are available for this build.
- [ ] Every core journey's landing URLs are routed, or recorded as website pages on purpose. The request route and website returns need live navigation.
- [ ] Every routed screen has its own destination-shaped, shimmering skeleton, an error with Retry and View website, a confirmed empty state, a stale state and a refresh-failed message. Check each feed with no connection and on refresh.
- [ ] No screen shows "No results", "0" or a fallback text before its feed is `ready`. Inspect empty and delayed answers.
- [ ] Loaders wait 250 ms before showing and stay at least 500 ms; spinners are centred in their area. Measure loader timing in a recording.
- [ ] The shimmer moves on the device, animates only `transform` or `opacity`, and is painted from one class. Check the bounded shimmer on a slow load.
- [ ] Opening a detail shows its screen at once, with the tapped record on its first frame. Check the seed on the first visible frame.
- [ ] Every control shows a pressed state in the next frame, through `transform` or `opacity`. Measure touch to first feedback on every tab.
- [ ] A whole list row opens its item; its inner controls do not. Check nested buttons during a fling.
- [ ] Busy controls stay busy at least 800 ms; every action ends in a visible outcome; removals offer Undo; `unknown` is never shown as success. Check late confirmations and interrupted writes.
- [ ] Back closes overlays first, restores the previous screen at once with its scroll position, and the system gesture works. Check system Back during entry and after a website return.
- [ ] Screen changes push, pop, fade through, rise and grow as [motion](../hacklet/factory/applets/guides/native-feel.md#motion) describes; no leaving screen stays after rapid Back. Check rapid Back and dismissal during motion.
- [ ] Where enabled, pull to refresh follows, arms, spins from its pulled angle and clears when the page is ready; a labeled Refresh control exists where the product has refresh. Check arming and release on a live feed.
- [ ] Sheets keep Close, Cancel and the confirming action reachable with the keyboard open. Check the keyboard on comments, Create and Direct.
- [ ] Controls that show the website carry the cue; the website appears nowhere else in the journeys. Check cues and returns for each website action.
- [ ] Light and dark, 200% text, the narrowest width and Remove animations checked on the changed screens. System settings were outside this pass.

### Match measured dimensions without changing the shell, step 23

The header, tabs, avatars and targets use the Android sizes. The feed modes hide on downward scroll. Search uses recent links when Instagram labels the list. Tab changes fade and sheets share one grip. The account reader distinguishes Add from sign-out. Uncertain photo attachments require checking the website. Deferring notification code brings interactive Home to 436,767 JavaScript bytes. Phone checks remain open. Synthetic checks covered account rows, duplicate controls, attachments, story hearts and promotion flags. Check labels, gestures, keyboard, recent links and tap latency live. The shell controls the status bar.

### Check the earlier write before sending another draft

Decision 0070. A blocked message, comment or story reply keeps its draft and asks the person to check the previous change. Back leaves that review unresolved. Direct can close the matching review when the visible chat shows the new outgoing message. A story reply needs Instagram's response or a Sent notice in a live region, status, alert or the reply dialog. Verify late delivery, returning from the website and the location of a live story confirmation on a phone.

### Pause for Instagram verification

Decision 0072. The checkpoint feed reports a check on recognized paths or headings. The applet stops its screens, cancels waiting work and refuses page commands. Open Instagram reveals the same document. Done returns to the explanation until that context sees a signed-in owner. Home no longer scrolls the site at idle. Further automatic paging requires scroll progress on long lists. Missing layout checks back off twice. Verify app.checkpoint, Done, Back, account recovery and app.more without interacting with a challenge automatically.

### Bound Home likes and saves

Decision 0073. Home keeps targeting keys when the media batch shrinks. A missing article gets one jump based on its nearest known neighbor and one guarded lookup. The tap budget includes queue time. A partial or uncertain result cannot start another lookup or offer Retry. Compare app.home.target, app.act.report and app.write on distant posts and media details. A layout miss may still require opening the post. The live confirmation target is 1200 ms.

### Recognize comment mutations and count unique reviews

Decision 0074. The page reads comment identifiers from links and attributes and recognizes additional website and GraphQL responses. A new identifier must belong to the original row. The review sheet and count share one list keyed by action and target. Numbered rows distinguish separate receipts on the same post. Check app.comment.evidence for numeric identifiers, named answers and matches, then compare app.review row counts. Live mutation shapes and the reported duplicate remain unverified.

### Read post controls on website return

Decision 0075. On cover the page returns a bounded set of like and save states for matching articles and reels. Home, detail, menus and viewers read the same overlay. Newer taps and account changes invalidate a late reading. The click guard also compares the current state with the one it located. Check app.page.motion fields after a manual change and confirm the icon on Home and the detail page. A page without a proven control cannot supply that field.

### Coalesce repeated reel controls

Decision 0076. Like and Save have separate entries in the context queue. Another tap on the same queued field replaces its desired state and targeting callback. During dispatch only the final explicit opposite choice waits. Failure or uncertainty cancels that choice. No text, follow or account action uses this rule. Compare app.reels.queue action, depth, same and locked with app.write during quick taps. Verify the final website state. The recorded pending refusals do not identify the control pairs.

### Recover a stalled Reels source

Decision 0077. The scroll command distinguishes a missing layout, dialog, wrong source and physical bottom. It guards a short selector for the scroller. Decision 0089 extends the wait for a missing player layout and retries the final viewport once. Check again opens the tab root once in place of reloading a specific clip. The existing sliding delivery keeps new codes. Check app.reels.page and app.more through 80 reels and one manual retry. The previous error did not identify the rejected command or guarantee the site has more clips.

### Keep long lists moving without automatic paging loops

Decision 0078. The 150-item windows slide on new results. The page remembers a bounded set of trimmed keys and holds unfinished grid rows during paging. The foreground counts additions only after a new tail. A compensated scroll alone cannot rearm the sentinel. A full Home window no longer claims the website has run out. Compare app.more and app.window across 150 items, stop touching the screen and check the last row and spinner. Verify rapid flings, Back and explicit website ends.

### Use distinct avatar sources

Decisions 0079 and 0108. Post cards can use a second picture from the author's response, mounted profile or known profile. Cross-origin policy blocked Facebook CDN avatars on the phone. Skip those sources, including the former anonymous retry. Real thumbnails need a bounded handle to images already loaded in the website session.

### Keep the last screen through context recovery

Decision 0080. Each held feed can show its last usable snapshot as stale during a transient reset. Closing the store clears the snapshot. The applet saves a screen kind and pixel offset with the selected tab. After router restoration it follows layout changes until the offset fits or the person interacts. Check app.resume.screen and app.scroll.restore on Home and profile after short and long absences. A full process closure still needs live data. A shorter or reordered feed can only approximate the previous location.

### Reveal the current story

Decision 0081. The viewer handles Android Back only while visible. View website leaves the story page in place, switches to its primary context when needed and aligns a missing item. Done can restore the overlay even when Instagram stays on a website-only story route. Restored parameters identify the current person and item. Compare app.story.reveal and app.navigation on a later item and a later account. Check Done, Android Back and swipe dismissal. Story viewing can mark an item seen on Instagram.

### Pause hidden Reels animation and release inactive slots

Decision 0082. Covered Reel pages pause CSS motion and remove filters, including on newly mounted marquees. Same-document route changes update the rules. Revealing the website restores normal styles. Only the foreground slot mounts video and interactive controls. Neighboring posters keep their drag positions. Compare app.reels.align animations and playing with app.reels.play players. Measure CPU and frame times after five swipes. Confirm playback on reveal and the return to the viewer. Browser-managed media buffers remain outside applet control.

### Order chat bubbles and inset the comment button

Decision 0083. The message reader sorts bubbles by measured top position when every bubble has layout. Equal positions preserve source order. The comment composer reserves 44 pixels beyond its Post button and scrolls to a newly submitted pending row. Keyboard submission still works. Compare older groups with the website in both directions and verify repeated identical messages. Check the Post target in portrait and landscape with the keyboard open. Shell placement and live delivery need phone verification.

### Start the renderer and embedded feed sooner

Decision 0084. Renderer loading overlaps connection. Music setup moves to the viewer module. A parser observer reads new timeline scripts until the first usable feed or interactive state. The normal document and response readers remain available. Before the final review, interactive Home needed 433,769 JavaScript bytes. Compare app.boot, app.chunk, app.home.delivery and app.first.data delivery_ms and visit_ms on cold opens. The prior summary did not report each interval. First-post latency, network waits and startup contention need live measurement.

### Native parity review verification

A phone pass exercised part of the build at `309fef6`. The follow-up changes below still need device verification.

Decision 0085. A sliding list keeps the end reported by Instagram and shows the last incomplete grid row. A connection search sends only a changed query. A short audio grid waits for a pointer or scroll event for each page. Returning to a shorter list stops restoration on touch or after three seconds. Reels page commands load with the viewer chunk. Check Back, the final tiles and idle page activity on a device.

Decision 0086. A challenge reports unknown account status even with a login link. A late dialog can pause the applet on a viewer page. Post headings outside dialogs cannot. When the check clears on a website route the person controls Back. The same-account remount uses the current screen and retained stores. Verify the return route and idle network activity live.

At the Home window limit, an explicit end also needs a matching final key in the displayed and delivered lists. A truncated delivery cannot prove the end. This completes decision 0085 for Home.

Decision 0087. On website return, the active document may update only its own completed post fields or add new ones. Pending and uncertain decisions stay protected at the 500-field limit. Retry after a failed Reel toggle uses the last explicit choice. The detector restarts for a different account key. Verify a manual website change, Back, a rapid double toggle and alert ownership on a device.

### Phone follow-up

Decisions 0088 and 0089. Home scrolls the site to its measured end and rechecks a quiet tail. Late articles can extend the list after the site replaces every mounted row. Reels advances one viewport at a time. At a quiet bottom it steps back once and returns. Check again can restart the tab and wait for players to mount. In memory, the page readers published 160 unique posts and 84 unique reels from supplied responses and retained the last 150 and 40 respectively. Verify that live scrolling fetches 150 posts and 80 distinct reels. Check app.more, app.home.recovered after a delayed page, and app.reels.page after Check again.

Decision 0090. A comment heart can use a unique author, timestamp and full-text match when the document lacks an identifier. Conflicts block the tap. Decision 0116 also accepts a stable heart change on the exact same comment. A matching response takes precedence. Check app.comment.target, app.comment.evidence and app.write, the spoken button name and the error message and Retry inside the sheet.

Decision 0091. Home remembers the active feed position while covered and reveals its mode row on return. Home and grids keep usable rows through an incomplete reset until replacement or confirmed empty. Verify Search → Home and Back with app.home.return and app.tab. Compare app.resume.frame with a recording after short and longer absences. The applet cannot keep an Android surface visible before the renderer runs.

Decisions 0092, 0093 and 0109. Start on posters. After input and scrolling settle, play one card with the highest observed visible fraction of at least 60 percent. Release the player when covered, hidden or idle for eight seconds. Prefer the largest rendition within the short-edge budget, or the smallest one above it. Reels use 1.5 times the short viewport edge, clamped to 480 through 720 pixels. Home rows and grid cells skip unchanged renders. Image loads reveal the image without another React render. Keep at most 300 post height measurements per list.

### Second phone follow-up

Decisions 0094, 0095 and 0103. Reel Unfollow opens the author's profile. A new website dialog must match the original tap. The mutation confirms the outcome. Check app.unfollow and app.write, then app.review on an uncertain follow. Follow and Message require a different signed-in person. A mounted reel can use a centered video with margins and matching author evidence. Check all four Like and Save directions for app.reels.target here, app.write navigated false and at most 1,200 ms. A missing match can still require a permalink.

Decisions 0096 and 0097. Direct waits for rows or an explicit empty message. A short inbox can finish without paging. Leaving the inbox clears an open error. Check cold delivery, chat return and empty Requests. The earlier long delay needs a live timing trace. Connections stop at suggested accounts. Check a short list and a filtered one. The page heading reader decodes entity references. Profile shares supply a plain title. Check the preview Android generates.

Decisions 0098, 0099 and 0103. Verify app.create.attach and app.create.return with a caption and photo, including Done after a redirect. Each story video starts muted. Progress follows playback. Decision 0127 permits two heart checks and one fresh visit when the URL matches but the viewer is missing. Check app.story.play and app.story.target, pause, sound and the next item. Compare the same Home post's counts before and after dismissal. Decision 0107 retains the shown posts when dismissal replaces the document.

Decisions 0100 through 0102. Back from an Explore detail keeps the originating context. Search restores the Explore address and excludes stale profile grids. Verify Back during a Reels transition too. Check the front dialog, viewer, tabs, review row, link targets, spoken labels and focus return with the keyboard open and closed. The own profile root omits Back. On restart, Home follows feed growth for up to twelve seconds. Touch ends restoration. Verify app.scroll.restore against the available feed.

These changes passed local checks. The phone journeys and latency targets remain unverified.

### Native parity after phone run 7

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

Decisions 0104 and 0111. Direct recognizes the longer empty chat message outside interactive rows. Followers and Following accept visible matching username links when a profile image has no useful description. Stop before suggestions and exclude the profile itself. Decision 0124 replaces the Home retry schedule in decision 0118.

Decisions 0105 through 0108. Back from a profile section restores Posts. Back from a profile opened in a Reel restores the viewer, including a Reel opened through Explore. The own profile has a Back arrow. Story dismissal preserves the displayed Home order and richer counts while new rows wait behind New posts. Refresh, choosing a new order or changing account retires the retained window. Profile sharing sends a plain title and link. The comment and caption inputs, comment heart and viewer Save button have explicit names. The review dialog uses the moving sheet panel for its bounds.

Decision 0110. The shell preloads renderer modules. Common destinations and sheets load separately from stories, Create and account switching. Write execution loads inside the page queue. These modules warm at idle after Home. Personalized Home stays in memory. Cross-launch replay would need account isolation before the first private row appears.

Interactive Home fell from 432,790 to 428,024 minified JavaScript bytes. Count the entry, renderer and their static imports once. This exceeds 350 KiB by 69,624 bytes. The React DOM client alone contributes about 205 kB. A smaller renderer remains outside this pass.

Typecheck, 73 existing tests, applet check, build and whitespace passed locally. The five-context warning remains. Synthetic checks covered empty Requests, two 49-person list shapes, Reel controls and restart guards, attachment replies, checked state after a lost write, owner replacement, player selection and idle cleanup. These changes have no device measurements.

### Native parity after phone run 8

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

Decisions 0114 through 0117 and 0123. A settled tab swipe moves the covered player without navigation. Movement can use position, but a click requires the target again. Conflicting media evidence blocks it. A matching individual permalink skips a separate preparation call. A refused write restores the prior state and shows a notice over the viewer. An uncertain write requires review. Never repeat it. Next selects Post before the single attachment. A checked comment reads its heart on website return and stays unresolved if the row cannot be verified. Show Send message only after finding a reply field for this story.

Decisions 0118 through 0120. Allow two automatic Reels restarts across all tails per visit. Manual retry remains available. Run 8 follow-up used a 16-second Home deadline. Decision 0124 supersedes it after nine stalls in run 9. A late page clears the notice. Keep one account-scoped Explore grid and its offset on tile return. Save Home position on scroll end and hide. Allow layout to settle before accepting the restored offset. A shorter or reordered feed can still lose the anchor.

Covered pages pause media and selected CSS animations while retaining layout for paging. The website keeps its own dialogs and story progress. Use one current reel video with adjacent posters. Skip redundant height updates and stop watching the comment sheet scroll once expanded. Bound recent lists and viewer data. The SDK manages resting when no active work requires the page.

Decisions 0121 and 0122. Give the four fields and heart controls explicit names. Open the review sheet at its final position. Replace temporary rows on the first matching connections response. Exclude duplicates and suggestions without capping the result at the header total.

Typecheck, 73 existing tests, applet check, build and whitespace passed. The five-context warning remains. Synthetic checks covered conflicting targets, a replaced heart, a reverted heart, one-use photo selection, stories without reply controls, paging, rendition selection and connections. Website behavior, Android accessibility and all timing budgets need a phone run. A blank return with a populated document needs a shell frame trace.

### Native parity after phone run 9

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

Run 9 measured `04f7c99` on the phone. The changes below are local and have no new phone measurements.

- **Home paging.** Run 9 reached 150 posts with nine manual retries. Decisions 0124 and 0131 remove the upward step, disable browser scroll anchoring on covered Home and measure the bottom up to four times. Wait 1.3, 2.6 and 5.2 seconds between attempts within 20 seconds. New rows or a confirmed end stop the work. Check `app.home.step` for refused steps. Before the fourth attempt, a negative `app.home.position.offsetDelta` means the website is above the previous target. A positive `bottomDelta` means the bottom moved down. Neither value proves the cause on its own.
- **Startup and idle.** Cold Home took 2958 ms median and 3643 ms worst. Idle CPU was 54.2 percent on Home, 80.9 on Explore and 91.0 in the inbox. Decision 0125 narrows animation selectors, coalesces layout work and limits reads after delivery. The covered website still reported 61.6 frames per second without playback in run 9. Hacklet 0.0.3 controls resting. The host would need to throttle covered website rendering and timers while preserving incoming data and waking for input, navigation or reveal.
- **Reels.** Run 9 found 14 players and no matching control after five swipes. Decision 0126 restores individual navigation when needed. Show pending feedback through the lookup. Check `app.reels.target`, `app.reels.destination` and `app.reels.restore`. Restore the tab after a resolved action. Keep uncertain actions for review without replay.
- **Media and stories.** Decision 0127 checks the Home target before dispatch. When the article or control is absent, keep the viewer over the individual post and return after resolution. Check `app.home.media`. For a story, check `app.story.lookup` for the route, gate, viewer, control count and account match. A reply field alone cannot prove a heart. Refuse when the website exposes no unique control or the account is unknown. Show notices in the active dialog. Explore uses the existing permalink and overlaps independent receipt cleanup reads. Its run 9 Like and Unlike times were 2266 and 2040 ms.
- **Create.** Decision 0128 removes the 6.5 second wait behind the applet. Next and Finish in Instagram both reveal the same page after a single possible attachment. Compare `app.create.selection`, `app.create.attach` and `app.create.return`. Delivery to the file input does not prove the editor opened. Never resend a possibly delivered file. Done returns to the draft.
- **Accessibility and lists.** Decisions 0129 and 0130 name fields directly, add text alternatives to the Reel header and ask about discarding the draft in an applet sheet. Keep distinct usernames and suppress follow controls for conflicting IDs. A next cursor takes priority over the small-list flag. Compare `app.people.rows` with the visible rows. Run 9 showed 20 Following rows against 21 in the header.

Typecheck, 73 existing tests, applet check, build and whitespace checks passed after each implementation group. The five-context warning remains. Synthetic checks covered Home offsets and growth, stale Reel players, missing articles, uncertain dispatch, story controls, a single photo handoff and a two-page connections list. These checks cannot establish live write delivery, Android names, return behavior or performance.

### Native parity after phone run 10

🦚 Peacock · Problem ID `instagram-native-parity` · Problem: "Build the Moksha Instagram applet to match the official Instagram app in speed, ease and intuitiveness"

Run 10 measured `d5110bc`. Home reached 151 posts with two manual retries. A separate stall after six posts cleared only after scrolling up and back. Instagram showed Unlike after one Story tap, but the applet timed out without a visible notice. The outcome remains unknown. Do not repeat the tap.

- **Home paging.** Decisions 0132 and 0133 retain the first four attempts. If the covered page moved up or the bottom moved beyond the viewport, recheck every two seconds and correct the scroll up to four more times within the original 20 seconds. A new last post lets the foreground observer ask again while the sentinel remains in range. An unchanged tail ends at Try again.
- **Story likes.** Decision 0134 gives a matching response priority. Otherwise check the unique heart again on the same story, account and document. The `loaded` field records a full visit during preparation. It does not confirm a like. Keep Needs checking and Check inside the viewer after the short notice expires.

Local checks passed, including 73 existing tests. Synthetic checks covered both measured offsets, a fixed scroll position, the retry limit, late delivery, heart changes and reversals, lost replies and review access. No device run followed these fixes. Live paging, Story confirmation and timing remain unverified.

#### Phone verification still required

- Return after 16 and 70 seconds without touching the screen. Compare page time origin, first frame and Home offset. Repeat Back after an Explore tile and compare the grid and offset.
- Force quiet boundaries with changing tails and count automatic restarts. Check the review sheet's hit targets after Done. Compare Followers and Following in both orders. Check story controls with and without a reply box.

- With logging on, repeat ten cold starts. Compare app.first.data for Home against 2500 ms median and 3500 ms worst. Time first visible content and delayed results for Direct, Explore, profile and comments. Confirm that late results replace waiting notices without Retry.
- Reach 150 posts and at least 80 distinct reels without manual retries. Compare app.more and app.reels.page. Check the first post, counts and position across a story. Repeat Back through Tagged, both Reel entry paths and the own profile.
- For separately authorized writes, compare app.write with 1200 ms, app.reels.target with actual navigation and app.comment.evidence with the checked control. Never repeat an uncertain action. Verify the selected photo through both editor paths and Done without publishing. Check Android sharing, accessibility names, sheet bounds and link-only followers.
- With logging off, compare 60 seconds of idle CPU and memory after initial loading and after returning. Target at most 15 percent for Home, Explore and Direct and 150 percent for Reels. Repeat five and fifteen swipes, Home flings and grid scrolling. Compare playback delay, janky frames and frame p95 against 32 ms.

### Stop Home paging at a prompt on Instagram's page

Decision 0137. Checked on Moksha Dev 0.7.2 on the emulator, 2026-12-20: with Instagram's prompts open, Home showed the notice at once, and after Done it resumed paging without a touch. Not checked on a phone.
