import { useEffect, useRef, useState } from "react";
import { useRouterActions, useScreen, useScreenActive } from "hacklet/sdk/react";
import { videoUrl, type MediaItem } from "../model";
import { slidesOf, useWrite } from "../components/post";
import { Icon } from "../components/ui";
import { SongRow } from "../music/index";
import { useData } from "../ui/data";
import { useScreenContext } from "../screen";
import { claim, posterOf, useReleased } from "../ui/video.ts";

const DOUBLE_TAP_MS = 300;

/**
 * A post's media full screen, grown from the media the person tapped. Slides swipe across; a video
 * plays while its slide shows and the viewer is in front. A double tap likes, as on Instagram.
 * The post comes from what the screens already showed, so the viewer opens at once.
 */
export function MediaScreen() {
  const screen = useScreen();
  const { back } = useRouterActions();
  const context = useScreenContext();
  const code = screen?.params.code ?? "";
  const post = useData().known.post(code);
  const slides = post ? slidesOf(post) : [];
  const start = Math.min(Number(screen?.params.slide ?? 0) || 0, Math.max(0, slides.length - 1));
  const [index, setIndex] = useState(start);
  const like = useWrite("like", code, post?.id, post?.liked ?? false, context);
  const track = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    const element = track.current;
    if (element && start > 0) element.scrollLeft = start * element.clientWidth;
  }, [start]);

  const onScroll = () => {
    const element = track.current;
    if (element && element.clientWidth > 0) setIndex(Math.round(Math.abs(element.scrollLeft) / element.clientWidth));
  };
  const onTap = () => {
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (post?.id || post?.code) {
        if (!like.shown) like.toggle();
        setBurst(value => value + 1);
      }
    } else lastTap.current = now;
  };

  return <div className="viewer" role="dialog" aria-label="Media">
    <button type="button" className="viewer-close" aria-label="Close" onClick={back}><Icon name="close" /></button>
    {slides.length === 0 ? <p className="viewer-empty">This post is no longer here.</p>
      : <div className="viewer-track" ref={track} onScroll={onScroll} onClick={onTap}>
        {slides.map((item, slide) => <div className="viewer-slide" key={slide}>
          <Slide item={item} current={slide === index} />
        </div>)}
      </div>}
    {burst > 0 && <span key={burst} className="viewer-heart" aria-hidden="true"><Icon name="heart" filled /></span>}
    {slides.length > 1 && <span className="slide-count">{index + 1}/{slides.length}</span>}
    {post && <button type="button" className={like.shown ? "viewer-like liked" : "viewer-like"} aria-pressed={like.shown}
      aria-label={like.shown ? "Unlike" : "Like"} disabled={like.busy} onClick={like.toggle}><Icon name="heart" filled={like.shown} /></button>}
    {post?.audio && !like.failed && <SongRow audio={post.audio} tone="dark" className="viewer-song" />}
    {like.failed && <p className="viewer-error" role="alert">Instagram did not take that. Try again on the post.</p>}
  </div>;
}

/** One slide: a picture, or a video that plays while it shows and pauses otherwise. */
function Slide({ item, current }: { item: MediaItem; current: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const front = useScreenActive();
  const src = item.kind === "video" ? videoUrl(item.video) : null;
  useReleased(video);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (current && front) {
      claim(element);
      void element.play().catch(() => {});
    } else element.pause();
  }, [current, front]);
  if (src) return <video ref={video} src={src} poster={posterOf(item.src)} playsInline loop controls preload="metadata" aria-label={item.alt || "Video"} />;
  return item.src ? <img src={item.src} alt={item.alt} decoding="async" referrerPolicy="no-referrer" /> : <span className="media-empty" />;
}
