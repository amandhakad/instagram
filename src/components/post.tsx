import { loadViewers } from "../startup";
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouterActions, type PendingInput } from "hacklet/sdk/react";
import { commentsUrl, preferredAvatar, profileUrl, videoUrl, type MediaItem, type PostView } from "../model";
import { useData, useVisibleScreen } from "../ui/data";
import { tap } from "../ui/press";
import { openWebsite } from "../navigation";
import { Avatar, Icon, RichText, useOpenUrl, Verified } from "./ui";
import type { WriteAction } from "../data/actions";
import { claim, posterOf, useReleased } from "../ui/video.ts";
import { SwipeMedia } from "../gestures/media";
import { useBounce } from "../gestures/bounce";
import { FadeImage } from "../motion/loader";

/** Whether `input` is a pending `invoke` of `command`. */
export const invoking = (input: PendingInput, command: string) => input.op === "invoke" && input.args.command === command;

/** The args of a pending `invoke` of `command`, or undefined. */
export function invoked<A>(input: PendingInput, command: string): A | undefined {
  return input.op === "invoke" && input.args.command === command ? input.args.args as A : undefined;
}

/**
 * A like, save or follow as it shows: the write's state while it runs or after it was taken, the
 * record's otherwise. A failed write shows the record's state again and says so.
 */
export function useWrite(action: WriteAction, target: string, id: string | null | undefined, value: boolean, context: string) {
  const { actions } = useData();
  // This target's entry only: a write on another post does not render this one again.
  const read = useCallback(() => actions.shown(action, target), [actions, action, target]);
  const entry = useSyncExternalStore(actions.version.subscribe, read, read);
  const shown = entry?.on ?? value;
  const toggle = () => {
    const input = { action, target, id, on: !shown, context };
    if (action === "follow" && shown && entry?.phase !== "unknown") actions.unfollow.set(input);
    else void actions.write(input);
  };
  return { shown, busy: entry?.phase === "pending", requested: entry?.requested, uncertain: entry?.phase === "unknown", toggle };
}

/** A post's slides: Instagram's answer's media when the post came from one, else the pictures the page showed. */
export function slidesOf(post: PostView): MediaItem[] {
  if (post.media?.length) return post.media;
  const images = post.images.length > 0 ? post.images : post.poster ? [{ src: post.poster, alt: "" }] : [];
  return images.map(image => ({ kind: post.video ? "video" : "image", src: image.src, video: null, width: null, height: null, alt: image.alt }));
}

/** The box a slide draws in before it loads, from its size when known: no jump as it arrives. */
export function ratioOf(item: MediaItem | undefined): string | undefined {
  if (!item?.width || !item.height) return undefined;
  const ratio = Math.min(1.91, Math.max(0.8, item.width / item.height));
  return String(ratio);
}

/** Only a visible slide can claim the decoder. Covering the feed releases it. */
function InlineVideo({ item, position }: { item: MediaItem; position: { current: number } }) {
  const video = useRef<HTMLVideoElement>(null);
  const [muted, mute] = useState(true);
  const [blocked, block] = useState(false);
  const front = useVisibleScreen();
  const src = videoUrl(item.video);
  useReleased(video);
  useEffect(() => {
    const player = video.current;
    if (!front || !player || !src) return;
    let live = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!live) return;
      if (entry.intersectionRatio < 0.6) {
        player.pause();
        return;
      }
      claim(player);
      void player.play().catch(() => { if (live && player.paused) block(true); });
    }, { threshold: [0.6] });
    observer.observe(player);
    return () => { live = false; observer.disconnect(); player.pause(); };
  }, [front, src]);
  return <>
    <video ref={video} src={front ? src ?? undefined : undefined} poster={posterOf(item.src)} playsInline preload="none" loop muted={muted}
      onTimeUpdate={event => { position.current = event.currentTarget.currentTime; }}
      onPlay={event => { if (!front) return event.currentTarget.pause(); claim(event.currentTarget); block(false); }}
      aria-label={item.alt || "Video"} />
    <button type="button" className="video-sound" aria-label={blocked ? "Play video" : muted ? "Turn sound on" : "Mute"}
      onClick={event => {
        event.stopPropagation();
        if (blocked) void video.current?.play().catch(() => block(true));
        else mute(!muted);
      }}>{blocked ? "Play" : muted ? "Sound" : "Mute"}</button>
  </>;
}

/**
 * A post in the feed or on its own page. `actionable` is false signed out or on a seed. The play
 * control plays a video in place, the media opens the full-screen viewer, and the rest of the
 * card opens the post; links and controls in it keep their own action.
 */
export const PostCard = memo(function PostCard({ post, actionable, context, positions, eager = false, focus = false, fromFeed = false, seed = false }: {
  eager?: boolean; positions?: Map<string, number>; post: PostView; actionable: boolean; context: string; focus?: boolean; fromFeed?: boolean; seed?: boolean;
}) {
  const open = useOpenUrl();
  const { known, actions } = useData();
  const [expanded, expand] = useState(false);
  const menu = (kind: "share" | "more") => {
    loadViewers();
    actions.menu.set({ kind, post, context, actionable });
  };
  const { navigate, viewWebsite } = useRouterActions();
  const [slide, selectSlide] = useState(() => positions?.get(post.code) ?? 0);
  const position = useRef(0);
  const opening = useRef(false);
  const visible = useVisibleScreen();
  useEffect(() => { if (visible) opening.current = false; }, [visible]);
  const setSlide = (next: number) => {
    position.current = 0;
    positions?.set(post.code, next);
    selectSlide(next);
  };
  const like = useWrite("like", post.code, post.id, post.liked, context);
  const save = useWrite("save", post.code, post.id, post.saved, context);
  const slides = slidesOf(post);
  const count = Math.max(post.slides, slides.length);
  const index = Math.min(slide, Math.max(0, slides.length - 1));
  const shown = slides[index];
  const firstDot = Math.max(0, Math.min(index - 4, count - 10));
  const knownAvatar = known.profile(post.user)?.avatar;
  const avatar = preferredAvatar(post.avatar, knownAvatar, post.alternateAvatar);
  const comments = post.allComments?.url ?? commentsUrl(post.code);
  // A video Instagram's answer did not give a file for plays on Instagram's page.
  const website = () => focus && !fromFeed ? viewWebsite() : openWebsite(post.url, true);
  const viewer = (firstTap?: { at: number; x: number; y: number }) => {
    if (opening.current) return;
    if (!shown) return website();
    if (shown.kind === "video" && !shown.video) return website();
    opening.current = true;
    navigate({ screen: "media", params: { code: post.code, slide: String(index), time: String(position.current),
      ...(firstTap && actionable ? { at: String(firstTap.at), x: String(firstTap.x), y: String(firstTap.y) } : {}) } });
  };
  const openPost = () => {
    if (focus || seed) return;
    if (post.kind === "reel") open(post.url);
    else navigate({ screen: "feed-post", params: { code: post.code } });
  };
  // A double tap likes and never unlikes, as on Instagram.
  const likeOnce = () => { if (!like.shown) like.toggle(); };
  const bounce = useBounce(like.shown);

  return <article className="post" aria-label={`Post by ${post.user}`} {...tap(openPost)}>
    <header className="post-head">
      <button type="button" className="avatar-button" aria-label={`Profile of ${post.user}`} {...tap(() => open(profileUrl(post.user)))}>
        <Avatar src={avatar} alternate={[post.alternateAvatar, knownAvatar, post.avatar].find(src => src && src !== avatar)} size={30} name={post.user} />
      </button>
      <div className="post-who">
        <a className="username" href={profileUrl(post.user)} {...tap(() => open(profileUrl(post.user)))}>
          {post.user}{post.verified && <Verified />}
        </a>
        {post.sponsored ? <span className="subtitle">Sponsored</span>
          : post.suggested && post.subtitle !== "Suggested for you" && <span className="subtitle">Suggested for you</span>}
        {post.repostedBy && <span className="subtitle">Reposted by {post.repostedBy}</span>}
        {post.subtitle && (post.subtitleUrl
          ? <a className="subtitle" href={post.subtitleUrl} {...tap(() => open(post.subtitleUrl!))}>{post.subtitle}</a>
          : <span className="subtitle">{post.subtitle}</span>)}
      </div>
      <button type="button" className="icon-button" aria-label="More options" onClick={() => menu("more")}>
        <Icon name="more" />
      </button>
    </header>

    <SwipeMedia count={slides.length} index={index} onIndex={setSlide} label={shown?.kind === "video" ? "Open the video" : "Open the picture"}
      source={`media:${post.code}`} style={{ aspectRatio: ratioOf(slides[0]) }} onOpen={viewer} onLike={actionable ? likeOnce : undefined}
      slide={at => {
        const item = slides[at];
        if (!item) return <span className="media-empty">{post.video ? null : "Open on Instagram"}</span>;
        if (item.kind === "video" && item.video) return at === index ? <InlineVideo key={`${post.code}:${at}`} item={item} position={position} /> : <FadeImage src={posterOf(item.src)} alt={item.alt} loading="lazy" fetchPriority="low" decoding="async" referrerPolicy="no-referrer" />;
        return <>
          {item.src ? <FadeImage retryContext={context} src={item.src} alt={item.alt} loading={(eager || focus) && at === index ? "eager" : "lazy"} width={item.width ?? undefined} height={item.height ?? undefined} fetchPriority={at === index ? eager ? "high" : "auto" : "low"} decoding="async" referrerPolicy="no-referrer" />
            : <span className="media-empty" />}
          {item.kind === "video" && <button type="button" className="play-badge" aria-label="Play on Instagram" onClick={website}><Icon name="play" filled /></button>}
        </>;
      }}>
      {count > 1 && <span className="slide-count" aria-label={`Slide ${index + 1} of ${count}`}>{index + 1}/{count}</span>}
    </SwipeMedia>
    {count > 1 && <div className="dots" aria-hidden="true">
      {Array.from({ length: Math.min(count, 10) }, (_, dot) => <span key={dot} className={dot === index - firstDot ? "dot on" : "dot"} />)}
    </div>}

    <div className="post-actions">
      <button type="button" className={`action${like.shown ? " liked" : ""}${bounce.pop ? " pop" : ""}`} data-unconfirmed={like.uncertain || undefined} aria-pressed={like.shown} disabled={!actionable}
        aria-label={like.shown ? "Unlike" : "Like"} onClick={like.toggle} onAnimationEnd={bounce.onAnimationEnd}><Icon name="heart" filled={like.shown} /></button>
      {post.likes && <span className="count">{post.likes}</span>}
      <button type="button" className="action" aria-label="Comments" {...tap(() => open(comments))}><Icon name="comment" /></button>
      {post.comments && <span className="count">{post.comments}</span>}
      <button type="button" className="action" aria-label="Share" onClick={() => menu("share")}><Icon name="share" /></button>
      {post.shares && <span className="count">{post.shares}</span>}
      <span className="spacer" />
      <button type="button" className={save.shown ? "action saved" : "action"} data-unconfirmed={save.uncertain || undefined} aria-pressed={save.shown} disabled={!actionable}
        aria-label={save.shown ? "Remove from saved" : "Save"} onClick={save.toggle}><Icon name="save" filled={save.shown} /></button>
    </div>
    {post.caption.length > 0 && <div className="caption">
      <RichText parts={post.caption} className={focus || expanded ? "rich" : "rich clamp"} lead={<strong className="username">{post.user} </strong>} />
      {post.excerpt && (expanded || fromFeed) && <button type="button" className="link" {...tap(() => open(post.url))}>See full post</button>}
      {!focus && !expanded && (post.excerpt || post.caption.reduce((n, part) => n + part.text.length, 0) > 55 || post.caption.some(part => part.text.includes("\n"))) &&
        <button type="button" className="link muted" onClick={() => expand(true)}>more</button>}
    </div>}
    {post.allComments && <button type="button" className="link muted" {...tap(() => open(comments))}>{post.allComments.text}</button>}
    {post.time && <p className="time muted"><time dateTime={post.dateTime ?? undefined}>{post.time}</time></p>}
  </article>;
});
