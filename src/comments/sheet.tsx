/**
 * The comments sheet (decision-0021): a post's or a reel's comments in a bottom sheet that opens at
 * half height and drags up to full, as Instagram's app shows them, over the Reels pager and over a
 * post (`/p/<code>/comments/`).
 *
 * Rows come from the comments feed the page module fills on the post's comments page. A heart
 * likes a comment through Instagram's own heart there (`comments.like`), shown at once and rolled
 * back when the page does not take it. Reply prefills "@user " with a "Replying to" bar. A comment
 * posts through the data layer's one-at-a-time writes and shows at once as "Posting…", then as
 * posted, or with Retry. The box stays above the keyboard (`visualViewport`).
 */
import { memo, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { BLOCKED } from "../data/actions";
import { LoadMore } from "../components/more";
import { VirtualList, useHacklet, useRouterActions } from "hacklet/sdk/react";
import { ago, profileUrl, type CommentView } from "../model.ts";
import { FEEDS } from "../shared/feeds.ts";
import { BottomSheet } from "../music/bottom-sheet.tsx";
import { epoch, owner } from "../data/account.ts";
import { measuring } from "../data/metrics.ts";
import { ScreenState } from "../components/state";
import { Avatar, Icon, RichText, useOpenUrl, Verified } from "../components/ui.tsx";
import { useData, useDraft, useFeed, useVisibleScreen } from "../ui/data.ts";
import "./comments.css";

export interface CommentsSheetProps {
  /** The post's shortcode. */
  code: string;
  /** The context whose page lists the comments. */
  context: string;
  open: boolean;
  onClose: () => void;
  onClosed?: () => void;
  /** `dark` over Reels; `theme` over a post. */
  tone?: "dark" | "theme";
  /** Takes the page to the comments, when it may show another page; true once it does. */
  prepare?: () => Promise<boolean>;
  /** Instagram's media id, when known: it matches the comment's answer exactly. */
  mediaId?: string | null;
  /** The comment count the post showed, until Instagram's comments answer gives one. */
  count?: number | null;
  /** A comment Instagram confirmed (not one it did not confirm). */
  onPosted?: () => void;
  /** Leaves the sheet for a profile: the pager closes first. */
  onProfile?: (user: string) => void;
}

/** A comment's age now: counted from its time, so "2m" becomes "3m" while the sheet is open. */
const timeOf = (comment: CommentView, now: number) => {
  const at = comment.dateTime ? Date.parse(comment.dateTime) : NaN;
  return Number.isNaN(at) ? comment.time : ago(at, now);
};

/** One clock for every row: the time, moved on each minute while `on`. */
function useMinute(on: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

/** Collapses whitespace the way the page module reads comment text. */
const flat = (value: string) => value.replace(/\s+/g, " ").trim();
const textOf = (comment: CommentView) => flat(comment.parts.map(part => part.text).join(""));

interface Pending {
  id: string;
  text: string;
  typed: string;
  before: Set<string>;
  parent?: string;
  phase: "posting" | "posted" | "failed" | "unsure" | "blocked";
}

/** The keyboard's height over the layout viewport, from `visualViewport`; 0 without one. */
function useKeyboardInset(on: boolean) {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = typeof window !== "undefined" ? window.visualViewport : null;
    if (!on || !viewport) return;
    const measure = () => setInset(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => { viewport.removeEventListener("resize", measure); viewport.removeEventListener("scroll", measure); };
  }, [on]);
  return inset;
}

export function CommentsSheet({ code, context, open, onClose, onClosed, tone = "theme", prepare, mediaId, count, onPosted, onProfile }: CommentsSheetProps) {
  const { actions, known } = useData();
  const hacklet = useHacklet();
  const router = useRouterActions();
  const comments = useFeed<CommentView>(FEEDS.comments, code, context);
  const caption = useFeed<never, CommentView>("caption", code, context).value;
  const answered = useFeed<never, number>(FEEDS.commentCount, code, context).value;
  // Comments confirmed here since Instagram last gave a count: its next count holds them.
  const [added, setAdded] = useState(0);
  useEffect(() => setAdded(0), [answered, code]);
  const base = typeof answered === "number" ? answered : count ?? null;
  const total = base === null ? null : base + added;
  const visible = useVisibleScreen();
  const now = useMinute(open && visible);
  const [place, setPlace] = useState<"going" | "here" | "failed">(prepare ? "going" : "here");
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const draft = useDraft("post." + code);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<CommentView | null>(null);
  const prefix = replyTo ? "@" + replyTo.user + " " : "";
  const text = prefix + (submitted === draft.text ? "" : draft.text);
  const [pending, setPending] = useState<Pending[]>([]);
  const [focused, setFocused] = useState(false);
  const inputId = "comment-" + useId();
  const input = useRef<HTMLInputElement>(null);
  // Each opening starts at half height, as Instagram's does.
  useEffect(() => { if (open) setExpanded(false); }, [open]);
  const list = useRef<HTMLDivElement>(null);
  const inset = useKeyboardInset(open);

  // The page goes to the post's comments, where they are listed and a comment is taken.
  useEffect(() => {
    if (!open || !prepare) return;
    let live = true;
    setPlace("going");
    void prepare().then(ok => { if (live) setPlace(ok ? "here" : "failed"); });
    return () => { live = false; };
  }, [open, code, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scrolling the list takes the sheet to full height, as the app does.
  useEffect(() => {
    const body = list.current?.parentElement;
    if (!open || !body || expanded) return;
    const onScroll = () => { if (body.scrollTop > 8) setExpanded(true); };
    body.addEventListener("scroll", onScroll, { passive: true });
    return () => body.removeEventListener("scroll", onScroll);
  }, [open, place, expanded]);

  const newest = pending.at(-1)?.id;
  useEffect(() => {
    if (!open || !newest) return;
    const body = list.current?.parentElement;
    if (body) body.scrollTop = body.scrollHeight;
  }, [open, newest]);

  // Posted comments leave the pending rows once the list shows them.
  useEffect(() => {
    const used = new Set<string>();
    const left = pending.filter(row => {
      if (row.phase !== "posted" && row.phase !== "unsure") return true;
      const match = comments.items.find(item => !row.before.has(item.id) && !used.has(item.id) &&
        item.user.toLowerCase() === owner && textOf(item) === flat(row.text));
      if (!match) return true;
      used.add(match.id);
      return false;
    });
    if (left.length !== pending.length) setPending(left);
  }, [comments.items, pending]);

  const post = useCallback((value: string, typed: string, parent?: string, id = "p" + Date.now()) => {
    const turn = epoch;
    const before = new Set(comments.items.map(item => item.id));
    setPending(rows => [...rows.filter(row => row.id !== id), { id, text: value, parent, typed, phase: "posting", before }]);
    void actions.text({ action: "comment", target: code, parent, text: value, id: mediaId ?? known.post(code)?.id ?? null, context }).then(({ outcome }) => {
      if (turn !== epoch) return;
      const phase: Pending["phase"] = outcome === "ok" || outcome === "satisfied" ? "posted" : outcome === "unknown" ? "unsure" : outcome === "blocked" ? "blocked" : "failed";
      setPending(rows => rows.map(row => (row.id === id ? { ...row, phase } : row)));
      if (phase === "posted") draft.clear(typed);
      if (outcome === "ok") { setAdded(value => value + 1); onPosted?.(); }
      if (measuring() && outcome === "dry-run") hacklet.debug("comments.dry", {});
    });
  }, [actions, code, context, mediaId, known, comments.items, hacklet, onPosted, draft]);

  const submit = () => {
    const value = text.trim();
    if (!value || !draft.text.trim() || submitted === draft.text) return;
    setSubmitted(draft.text);
    setReplyTo(null);
    post(value, draft.text, replyTo?.mentionOnly ? undefined : replyTo?.id);
  };

  const reply = useCallback((user: CommentView) => {
    setReplyTo(user);
    input.current?.focus();
  }, []);

  const like = useCallback((comment: CommentView, on: boolean) => {
    void actions.write({ action: "comment.like", target: comment.id, post: code, on, context });
  }, [actions, code, context]);

  const notice = useSyncExternalStore(actions.notice.subscribe, actions.notice.getSnapshot, actions.notice.getSnapshot);
  useEffect(() => {
    if (!open || !visible) return;
    return () => {
      if (actions.notice.getSnapshot()?.commentPost === code) actions.notice.set(null);
    };
  }, [open, visible, actions, code]);
  const title = <div className="cm-head"><h2>Comments</h2>{total !== null && total > 0 && <span className="cm-count">{total.toLocaleString("en-US")}</span>}</div>;

  const composer = <form className="cm-composer" style={{ marginBottom: inset }} onSubmit={event => { event.preventDefault(); submit(); }}>
    {replyTo && <div className="cm-replying">
      <span>{replyTo.mentionOnly ? "Mention only, no Reply button for" : "Replying to"} @{replyTo.user}</span>
      <button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><Icon name="close" /></button>
    </div>}
    {draft.failed && <span role="status">Draft storage unavailable.</span>}
    <div className="cm-row">
      <label id={inputId + "-label"} htmlFor={inputId} className="sr-only">Add a comment</label>
      <input id={inputId} name="comment" aria-labelledby={inputId + "-label"} ref={input} aria-label="Add a comment" placeholder={replyTo ? `Reply to ${replyTo.user}…` : "Add a comment…"} value={text} maxLength={2200}
        disabled={draft.loading} enterKeyHint="send" onChange={event => {
          const next = event.target.value;
          setSubmitted(null);
          if (!next.startsWith(prefix)) { setReplyTo(null); return; }
          draft.edit(next.slice(prefix.length));
        }}
        onFocus={() => { setFocused(true); setExpanded(true); }} onBlur={() => setFocused(false)} />
      <button type="submit" className="cm-post" onPointerDown={event => event.preventDefault()} disabled={!draft.text.trim() || submitted === draft.text}>Post</button>
    </div>
  </form>;

  return <BottomSheet open={open} onClose={onClose} onClosed={onClosed} label="Comments" header={title} tone={tone}
    low={0.67} high={0.92} expand={expanded || focused} footer={composer} className="cm-layer">
    {open && visible && notice?.commentPost === code && notice.context === context &&
      <div className="cm-feedback" role="alert">{notice.text}
        <button type="button" className="link" onClick={() => {
          actions.notice.set(null);
          if (notice.action === "Check") actions.reviewing.set(true);
          else if (notice.action === "Reload") router.reload(context);
          else if (notice.action === "View website") router.viewWebsite(context);
          else notice.retry?.();
        }}>{notice.action}</button>
      </div>}
    <div className="cm-list" data-comments={open && visible ? code : undefined} ref={list}>
      {open && <ScreenState name="comments" feed={comments} key={code} failed={place === "failed" && !comments.items.length && !comments.complete}
        onRetry={() => setAttempt(value => value + 1)}
        loading={<div className="cm-loading" role="status" aria-label="Loading comments">{[0, 1, 2, 3].map(index => <div key={index} className="cm-ghost"><span className="sk" /><span className="sk" /></div>)}</div>}
        empty={!pending.length && <div className="cm-note"><p className="cm-big">No comments yet</p><p>Start the conversation.</p></div>}>
        {caption && <CommentRow comment={caption} now={now} onReply={reply} onLike={like} onProfile={onProfile} />}
        <VirtualList id={"comments:" + code} estimateHeight={88} keys={comments.keys.filter(key => key !== caption?.id)} renderItem={key => {
          const comment = comments.items[comments.keys.indexOf(key)];
          return comment && comment.parts.length ? <CommentRow comment={comment} now={now} onReply={reply} onLike={like} onProfile={onProfile} /> : null;
        }} />
        {place === "here" && <LoadMore list="comments" context={context} keys={comments.keys} complete={comments.complete} after={comments.keys.at(-1) ?? null} />}
      </ScreenState>}
      {pending.map(row => <PendingRow key={row.id} row={row} onRetry={() => post(row.text, row.typed, row.parent, row.id)} onDrop={() => { draft.clear(row.typed); setPending(rows => rows.filter(item => item.id !== row.id)); }} />)}
    </div>
  </BottomSheet>;
}

const CommentRow = memo(function CommentRow({ comment, now, onReply, onLike, onProfile }: {
  comment: CommentView;
  /** The minute tick the times count from. */
  now: number;
  onReply: (user: CommentView) => void;
  onLike: (comment: CommentView, on: boolean) => void;
  onProfile?: (user: string) => void;
}) {
  const open = useOpenUrl();
  const { known, actions } = useData();
  const read = useCallback(() => actions.shown("comment.like", comment.id), [actions, comment.id]);
  const entry = useSyncExternalStore(actions.version.subscribe, read, read);
  const liked = entry ? entry.on : comment.liked;
  const base = /^\d+$/.test((comment.likes ?? "").replace(/[^\d]/g, "")) ? Number((comment.likes ?? "").replace(/[^\d]/g, "")) : null;
  const shownCount = base === null ? (liked && !comment.liked ? 1 : null) : Math.max(0, base + (liked === comment.liked ? 0 : liked ? 1 : -1));
  const checking = entry?.phase === "unknown";
  const label = (checking ? "Check like on" : liked ? "Unlike" : "Like") + " comment by " + comment.user;
  const toProfile = () => (onProfile ? onProfile(comment.user) : open(profileUrl(comment.user)));
  return <div className="cm-comment">
    <button type="button" className="cm-avatar" aria-label={`Profile of ${comment.user}`} onClick={toProfile}>
      <Avatar src={comment.avatar ?? known.profile(comment.user)?.avatar ?? null} alternate={known.profile(comment.user)?.avatar} size={36} name={comment.user} />
    </button>
    <div className="cm-body">
      <p className="cm-meta"><strong>{comment.user}</strong>{comment.verified && <Verified />}{(time => time && <span>{time}</span>)(timeOf(comment, now))}</p>
      <RichText parts={comment.parts} className="cm-text" />
      {!comment.readOnly && <p className="cm-actions">
        <button type="button" onClick={() => onReply(comment)}>Reply</button>
        {comment.replies && <span>{comment.replies}</span>}
      </p>}
    </div>
    {!comment.readOnly && <button type="button" disabled={entry?.phase === "pending"} aria-busy={entry?.phase === "pending"} className={liked ? "cm-like on" : "cm-like"} aria-pressed={checking ? undefined : liked} aria-label={label}
      onClick={() => entry?.phase === "unknown" ? actions.reviewing.set(true) : onLike(comment, !liked)}>
      <span className="sr-only">{label}</span>
      <Icon name="heart" filled={liked} />
      {checking ? <span>Check</span> : shownCount ? <span aria-hidden="true">{shownCount.toLocaleString("en-US")}</span> : null}
    </button>}
  </div>;
});

function PendingRow({ row, onRetry, onDrop }: { row: Pending; onRetry: () => void; onDrop: () => void }) {
  const { session } = useData();
  const me = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot).value || null;
  const user = me ? me.user : "You";
  return <div className={`cm-comment cm-pending ${row.phase}`} aria-live="polite">
    <span className="cm-avatar"><Avatar src={me ? me.avatar : null} size={36} name={user} /></span>
    <div className="cm-body">
      <p className="cm-meta"><strong>{user}</strong></p>
      <p className="cm-text">{row.text}</p>
      <p className="cm-actions">
        {row.phase === "posting" ? <span>Posting…</span>
          : row.phase === "failed" || row.phase === "blocked" ? <>
            <span className="cm-error">{row.phase === "blocked" ? BLOCKED : "Couldn't post."}</span>
            <button type="button" onClick={onRetry}>Retry</button>
            <button type="button" onClick={onDrop}>Delete</button>
          </>
          : row.phase === "unsure" ? <span>Instagram hasn't shown it yet.</span>
          : <span>Just now</span>}
      </p>
    </div>
  </div>;
}
