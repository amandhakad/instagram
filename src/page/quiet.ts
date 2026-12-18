/**
 * Keeps the videos of Instagram's hidden page still. Instagram autoplays the video in view; in the
 * page behind the applet nobody watches it, yet it was fetched and decoded for as long as the page
 * stayed there (a load-more leaves the page at a video). The applet plays videos in its own screens.
 *
 * A video that starts with no person's touch on this page in the last `TOUCH_MS` is muted and
 * paused. The page behind the applet gets no touches, so its videos stay still; when Hacklet shows
 * the website, the person's own touches reach it and its videos play as Instagram plays them.
 * Instagram's own players (Reels, stories) are left alone: the applet shows them as the website.
 * The stories player plays on behind the native story viewer (decision-0020), so a story video
 * there with no recent touch is muted only: it keeps playing, so Instagram's viewer keeps its pace,
 * and only the native viewer is heard. The Reels tab's page is the other exception (decision-0021):
 * the applet plays its reels itself, so the page's own player stays still there too until the
 * person touches the shown website.
 */

/** How long after the person's last touch on the page a video may start. */
export const TOUCH_MS = 8000;

/** The paths whose player the applet shows as the website (decision-0006). */
const PLAYERS = /^\/(reels|stories)(\/|$)/;

/** The website's stories player, behind the native story viewer. */
const STORIES = /^\/stories\//;

/** Whether a video playing now on `path` is muted but left playing: a story behind the native viewer. */
export function mutesVideo(path: string, lastTouch: number, now: number): boolean {
  return STORIES.test(path) && now - lastTouch >= TOUCH_MS;
}

/** Whether a video starting now on `path` is stopped: on the applet's pages, with no recent touch. */
export function stopsVideo(path: string, lastTouch: number, now: number): boolean {
  return !PLAYERS.test(path) && now - lastTouch >= TOUCH_MS;
}

interface Media { pause(): void; muted: boolean; paused?: boolean; tagName?: string }
const isMedia = (target: unknown): target is Media =>
  target !== null && typeof target === "object" && typeof (target as Media).pause === "function" && "muted" in (target as object);

/** The Reels tab's page, whose reels the applet plays itself (decision-0021). */
const REELS = /^\/reels(\/|$)/;

/** Whether a video starting now on `path` is stopped, the Reels tab's page included. */
const stops = (path: string, lastTouch: number, now: number) =>
  stopsVideo(path, lastTouch, now) || (REELS.test(path) && now - lastTouch >= TOUCH_MS);

/** Installs the listeners on `doc`, once per document; capture phase, since `play` does not bubble. */
export function quietVideos(doc: Document, clock: () => number = Date.now): void {
  let lastTouch = Number.NEGATIVE_INFINITY;
  const touch = (event: Event) => { if (event.isTrusted) { lastTouch = clock(); quietMotion(doc, false); } };
  for (const type of ["pointerdown", "touchstart", "keydown"]) doc.addEventListener(type, touch, { capture: true, passive: true });
  const stop = (media: Media) => {
    media.muted = true;
    media.pause();
  };
  const hush = (event: Event) => {
    if (!isMedia(event.target) || event.target.muted) return;
    if (mutesVideo(doc.location?.pathname ?? "/", lastTouch, clock())) event.target.muted = true;
  };
  doc.addEventListener("play", event => {
    if (!isMedia(event.target)) return;
    if (stops(doc.location?.pathname ?? "/", lastTouch, clock())) stop(event.target);
    else hush(event);
  }, { capture: true });
  // Instagram's viewer may turn the sound back on as it moves to the next story.
  doc.addEventListener("volumechange", hush, { capture: true });
  // A video that started before the listener did.
  if (stops(doc.location?.pathname ?? "/", lastTouch, clock())) {
    for (const video of doc.querySelectorAll("video")) if (isMedia(video) && video.paused === false) stop(video);
  }
}

// Preserve the box Instagram observes to fetch the next page. Never hide a
// progressbar itself (stories use that role for their elapsed time).
const styles = new WeakMap<Document, HTMLStyleElement>();
export function quietMotion(doc: Document, covered: boolean) {
  const previous = styles.get(doc);
  if (!covered) {
    previous?.remove();
    styles.delete(doc);
    return false;
  }
  if (previous?.isConnected) return true;
  if (!doc.head) return false;
  const style = doc.createElement("style");
  const spinner = '[role="progressbar"] svg:is([aria-label="Loading..."],[aria-label="Loading…"])';
  style.textContent = spinner + ", " + spinner + " * { animation: none !important; visibility: hidden !important; }";
  doc.head.append(style);
  styles.set(doc, style);
  return true;
}
