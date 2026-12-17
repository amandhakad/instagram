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
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useHacklet, useRouterActions } from "hacklet/sdk/react";
import { ago, profileUrl, type CommentView } from "../model.ts";
import { FEEDS } from "../shared/feeds.ts";
import { BottomSheet } from "../music/bottom-sheet.tsx";
import { epoch, scoped, owner } from "../data/account.ts";
import { startWrite, measuring } from "../data/metrics.ts";
import { ScreenState } from "../components/state";
import { Avatar, Icon, RichText, useOpenUrl, Verified } from "../components/ui.tsx";
import { useData, useDraft, useFeed } from "../ui/data.ts";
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
  phase: "posting" | "posted" | "failed" | "unsure";
}

// Comment likes, by comment id, for the session: shown at once, kept once the page took them.
type LikePhase = "pending" | "done" | "unsure";
const likes = new Map<string, { on: boolean; phase: LikePhase }>();
scoped(() => likes.clear());
const likeListeners = new Set<() => void>();
const putLike = (id: string, entry: { on: boolean; phase: LikePhase } | null) => {
  if (entry) likes.set(id, entry);
  else likes.delete(id);
  for (const listener of likeListeners) listener();
};
const subscribeLikes = (listener: () => void) => { likeListeners.add(listener); return () => { likeListeners.delete(listener); }; };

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
  const answered = useFeed<never, number>(FEEDS.commentCount, code, context).value;
  // Comments confirmed here since Instagram last gave a count: its next count holds them.
  const [added, setAdded] = useState(0);
  useEffect(() => setAdded(0), [answered, code]);
  const base = typeof answered === "number" ? answered : count ?? null;
  const total = base === null ? null : base + added;
  const now = useMinute(open);
  const [place, setPlace] = useState<"going" | "here" | "failed">(prepare ? "going" : "here");
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const draft = useDraft("post." + code);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const prefix = replyTo ? "@" + replyTo + " " : "";
  const text = prefix + (submitted === draft.text ? "" : draft.text);
  const [pending, setPending] = useState<Pending[]>([]);
  const [focused, setFocused] = useState(false);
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
    if (!open || !body) return;
    const onScroll = () => { if (body.scrollTop > 8) setExpanded(true); };
    body.addEventListener("scroll", onScroll, { passive: true });
    return () => body.removeEventListener("scroll", onScroll);
  }, [open, place]);

  // Posted comments leave the pending rows once the list shows them.
  const shownTexts = useMemo(() => new Set(comments.items.map(textOf)), [comments.items]);
  useEffect(() => {
    setPending(rows => {
      const left = rows.filter(row => !((row.phase === "posted" || row.phase === "unsure") && shownTexts.has(flat(row.text))));
      return left.length === rows.length ? rows : left;
    });
  }, [shownTexts]);

  const post = useCallback((value: string, typed: string, id = `p${Date.now()}`) => {
    const turn = epoch;
    setPending(rows => [...rows.filter(row => row.id !== id), { id, text: value, typed, phase: "posting" }]);
    const run = async () => {
      if (!owner || (prepare && !await prepare()) || turn !== epoch) return "failed" as const;
      return actions.comment({ code, text: value, id: mediaId ?? known.post(code)?.id ?? null, context });
    };
    void run().then(outcome => {
      if (turn !== epoch) return;
      const phase: Pending["phase"] = outcome === "ok" || outcome === "satisfied" ? "posted" : outcome === "unknown" ? "unsure" : "failed";
      setPending(rows => rows.map(row => (row.id === id ? { ...row, phase } : row)));
      if (phase === "posted") draft.clear(typed);
      if (outcome === "ok") { setAdded(value => value + 1); onPosted?.(); }
      if (measuring() && outcome === "dry-run") hacklet.debug("comments.dry", {});
      // Instagram lists a new comment once the comments load again.
      if (phase === "posted" || phase === "unsure") router.reload(context);
    });
  }, [actions, code, context, mediaId, known, prepare, hacklet, router, onPosted, draft]);

  const submit = () => {
    const value = text.trim();
    if (!value || !draft.text.trim() || submitted === draft.text) return;
    setSubmitted(draft.text);
    setReplyTo(null);
    post(value, draft.text);
  };

  const reply = useCallback((user: string) => {
    setReplyTo(user);
    input.current?.focus();
  }, []);

  const like = useCallback((comment: CommentView, on: boolean) => {
    const turn = epoch;
    const clock = startWrite("comment.like", context);
    putLike(comment.id, { on, phase: "pending" });
    // Confirmed by Instagram's answer. Without one, a heart the page turned keeps showing as
    // asked but unconfirmed; a refusal, or no click, rolls back. Never clicked twice.
    const run = async (): Promise<"done" | "unsure" | "failed"> => {
      if (!owner || (prepare && !await prepare()) || turn !== epoch) return "failed";
      let result;
      try {
        result = await hacklet.context(context).command("comments.like", { code, id: comment.id, on, account: owner }, { deadlineMs: 10_000 });
      } catch { return "failed"; }
      if (turn !== epoch) return "unsure";
      const value = result.value as { satisfied?: boolean; ok?: boolean } | undefined;
      if (value?.satisfied) return "done";
      if (value?.ok === false) return "failed";
      try {
        const read = await hacklet.context(context).invoke<{ answer: boolean | null; shown: boolean | null }>("comments.likeResult", { id: comment.id, on }, { deadlineMs: 3000 });
        if (read.value?.answer === true) return "done";
        if (read.value?.answer === false) return "failed";
        return read.value?.shown === on ? "unsure" : "failed";
      } catch { return "unsure"; }
    };
    void run().then(outcome => {
      clock?.finish(outcome);
      if (turn !== epoch || likes.get(comment.id)?.on !== on) return;
      if (measuring() && outcome === "unsure") hacklet.debug("comments.like", { outcome });
      putLike(comment.id, outcome === "failed" ? null : { on, phase: outcome });
    });
  }, [code, context, prepare, hacklet]);

  const title = <div className="cm-head"><h2>Comments</h2>{total !== null && total > 0 && <span className="cm-count">{total.toLocaleString("en-US")}</span>}</div>;

  const composer = <form className="cm-composer" style={{ marginBottom: inset }} onSubmit={event => { event.preventDefault(); submit(); }}>
    {replyTo && <div className="cm-replying">
      <span>Replying to @{replyTo}</span>
      <button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><Icon name="close" /></button>
    </div>}
    {draft.failed && <span role="status">Draft storage unavailable.</span>}
    <div className="cm-row">
      <input ref={input} aria-label="Add a comment" placeholder={replyTo ? `Reply to ${replyTo}…` : "Add a comment…"} value={text} maxLength={2200}
        disabled={draft.loading} enterKeyHint="send" onChange={event => {
          const next = event.target.value;
          setSubmitted(null);
          if (!next.startsWith(prefix)) { setReplyTo(null); return; }
          draft.edit(next.slice(prefix.length));
        }}
        onFocus={() => { setFocused(true); setExpanded(true); }} onBlur={() => setFocused(false)} />
      <button type="submit" className="cm-post" disabled={!draft.text.trim() || submitted === draft.text}>Post</button>
    </div>
  </form>;

  return <BottomSheet open={open} onClose={onClose} onClosed={onClosed} label="Comments" header={title} tone={tone}
    low={0.6} high={0.92} expand={expanded || focused} footer={composer} className="cm-layer">
    <div className="cm-list" ref={list}>
      {open && <ScreenState name="comments" feed={comments} key={code} failed={place === "failed"}
        onRetry={() => setAttempt(value => value + 1)}
        loading={<div className="cm-loading" role="status" aria-label="Loading comments">{[0, 1, 2, 3].map(index => <div key={index} className="cm-ghost"><span /><span /></div>)}</div>}
        empty={!pending.length && <div className="cm-note"><p className="cm-big">No comments yet</p><p>Start the conversation.</p></div>}>
        {comments.items.map(comment => <CommentRow key={comment.id} comment={comment} now={now} onReply={reply} onLike={like} onProfile={onProfile} />)}
      </ScreenState>}
      {pending.map(row => <PendingRow key={row.id} row={row} onRetry={() => post(row.text, row.typed, row.id)} onDrop={() => { draft.clear(row.typed); setPending(rows => rows.filter(item => item.id !== row.id)); }} />)}
    </div>
  </BottomSheet>;
}

const CommentRow = memo(function CommentRow({ comment, now, onReply, onLike, onProfile }: {
  comment: CommentView;
  /** The minute tick the times count from. */
  now: number;
  onReply: (user: string) => void;
  onLike: (comment: CommentView, on: boolean) => void;
  onProfile?: (user: string) => void;
}) {
  const open = useOpenUrl();
  const { known } = useData();
  const read = useCallback(() => likes.get(comment.id), [comment.id]);
  const entry = useSyncExternalStore(subscribeLikes, read, read);
  const liked = entry ? entry.on : comment.liked;
  const base = /^\d+$/.test((comment.likes ?? "").replace(/[^\d]/g, "")) ? Number((comment.likes ?? "").replace(/[^\d]/g, "")) : null;
  const shownCount = base === null ? (liked && !comment.liked ? 1 : null) : Math.max(0, base + (liked === comment.liked ? 0 : liked ? 1 : -1));
  const toProfile = () => (onProfile ? onProfile(comment.user) : open(profileUrl(comment.user)));
  return <div className="cm-comment">
    <button type="button" className="cm-avatar" aria-label={`Profile of ${comment.user}`} onClick={toProfile}>
      <Avatar src={comment.avatar ?? known.profile(comment.user)?.avatar ?? null} size={36} name={comment.user} />
    </button>
    <div className="cm-body">
      <p className="cm-meta"><strong>{comment.user}</strong>{comment.verified && <Verified />}{(time => time && <span>{time}</span>)(timeOf(comment, now))}</p>
      <RichText parts={comment.parts} className="cm-text" />
      <p className="cm-actions">
        <button type="button" onClick={() => onReply(comment.user)}>Reply</button>
        {comment.replies && <span>{comment.replies}</span>}
      </p>
    </div>
    <button type="button" className={liked ? "cm-like on" : "cm-like"} aria-pressed={liked} aria-label={liked ? "Unlike comment" : "Like comment"}
      onClick={() => onLike(comment, !liked)}>
      <Icon name="heart" filled={liked} />
      {shownCount ? <span>{shownCount.toLocaleString("en-US")}</span> : null}
    </button>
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
          : row.phase === "failed" ? <>
            <span className="cm-error">Couldn't post.</span>
            <button type="button" onClick={onRetry}>Retry</button>
            <button type="button" onClick={onDrop}>Delete</button>
          </>
          : row.phase === "unsure" ? <span>Instagram hasn't shown it yet.</span>
          : <span>Just now</span>}
      </p>
    </div>
  </div>;
}
