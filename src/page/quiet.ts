/** The applet owns playback until a person interacts with the website. */
/** How long after the person's last touch on the page a video may start. */
export const TOUCH_MS = 8000;

/** When revealed, Instagram owns playback on its own viewer routes. */
const PLAYERS = /^\/(reels|stories)(\/|$)/;

/** Whether a video starting now on `path` is stopped: on the applet's pages, with no recent touch. */
export function stopsVideo(path: string, lastTouch: number, now: number, covered = false): boolean {
  return (covered || !PLAYERS.test(path)) && now - lastTouch >= TOUCH_MS;
}

interface Media { pause(): void; muted: boolean; paused?: boolean; tagName?: string }
const isMedia = (target: unknown): target is Media =>
  target !== null && typeof target === "object" && typeof (target as Media).pause === "function" && "muted" in (target as object);

const revealed = new WeakSet<Document>();
const coverMedia = new WeakMap<Document, () => void>();

/** Installs the listeners on `doc`, once per document; capture phase, since `play` does not bubble. */
export function quietVideos(doc: Document, clock: () => number = Date.now): void {
  let lastTouch = Number.NEGATIVE_INFINITY;
  const touch = (event: Event) => { if (event.isTrusted) { lastTouch = clock(); quietMotion(doc, false); } };
  for (const type of ["pointerdown", "touchstart", "keydown"]) doc.addEventListener(type, touch, { capture: true, passive: true });
  const stop = (media: Media) => {
    media.muted = true;
    media.pause();
  };
  const silence = () => {
    lastTouch = Number.NEGATIVE_INFINITY;
    for (const video of doc.querySelectorAll("video, audio")) {
      if (isMedia(video) && video.paused === false) stop(video);
    }
  };
  coverMedia.set(doc, silence);
  doc.addEventListener("play", event => {
    if (isMedia(event.target) && stopsVideo(doc.location?.pathname ?? "/", lastTouch, clock(), !revealed.has(doc))) stop(event.target);
  }, { capture: true });
  silence();
}

// Preserve the box Instagram observes to fetch the next page. Never hide a
// progressbar itself (stories use that role for their elapsed time).
const styles = new WeakMap<Document, HTMLStyleElement>();
export function quietMotion(doc: Document, covered = !revealed.has(doc)) {
  const previous = styles.get(doc);
  if (!covered) {
    revealed.add(doc);
    previous?.remove();
    styles.delete(doc);
    return false;
  }
  revealed.delete(doc);
  coverMedia.get(doc)?.();
  const reels = /^\/reels?(?:\/|$)/.test(doc.location.pathname);
  const mode = reels ? "reels" : doc.location.pathname === "/" ? "home" : doc.location.pathname.startsWith("/explore/") ? "explore" : doc.location.pathname.startsWith("/direct/") ? "direct" : "other";
  if (previous?.isConnected && previous.dataset.mode === mode) return true;
  previous?.remove();
  if (!doc.head) return false;
  const style = doc.createElement("style");
  const spinner = '[role="progressbar"] svg:is([aria-label="Loading..."],[aria-label="Loading…"])';
  style.textContent = spinner + ", " + spinner + " * { animation: none !important; visibility: hidden !important; }";
  style.dataset.mode = mode;
  if (mode === "home") style.textContent += " html, body { overflow-anchor: none !important; }";
  // Keep the site interactive. Avoid matching every element and pseudo-element
  // against a dialog ancestry selector during parsing and feed updates.
  if (mode === "home") style.textContent += " main article * { animation-play-state: paused !important; }";
  if (mode === "explore") style.textContent += " main * { animation-play-state: paused !important; }";
  if (mode === "direct") {
    style.textContent += " [role=navigation] *, [role=list] * { animation-play-state: paused !important; }";
  }
  if (reels) style.textContent += " *, *::before, *::after { animation-play-state: paused !important; filter: none !important; backdrop-filter: none !important; }";
  doc.head.append(style);
  styles.set(doc, style);
  return true;
}
