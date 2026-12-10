import { useEffect, type RefObject } from "react";

/** The one video that plays; starting another pauses it. */
let playing: HTMLVideoElement | null = null;

/**
 * The poster for a video Instagram gave no picture for. Without a poster, Android's WebView draws
 * its own large play glyph over the video until it plays.
 */
export const BLANK_POSTER = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** The poster attribute for a video slide: its picture, else the blank one. */
export const posterOf = (src: string | null | undefined) => src || BLANK_POSTER;

/** Makes `video` the one that plays, pausing the one before. */
export function claim(video: HTMLVideoElement) {
  if (playing && playing !== video) playing.pause();
  playing = video;
}

/** Frees a video's decoder: paused, without a source, reloaded empty. */
export function release(video: HTMLVideoElement) {
  if (playing === video) playing = null;
  video.pause();
  video.removeAttribute("src");
  video.load();
}

/** Releases the video of `ref` when the element unmounts, so recycled rows hold no decoders. */
export function useReleased(ref: RefObject<HTMLVideoElement | null>) {
  useEffect(() => {
    const element = ref.current;
    return () => { if (element) release(element); };
  }, [ref]);
}
