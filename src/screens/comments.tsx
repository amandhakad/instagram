import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useRouterActions, VirtualList } from "@nirvanacp/sdk/react";
import { profileUrl, type CommentView } from "../model";
import { FEEDS } from "../shared/feeds";
import { Avatar, Icon, InlineError, LoadError, Notice, PageScroller, RichText, Skeleton, TopBar, useOpenUrl, Verified } from "../components/ui";
import { useData, useFeed } from "../ui/data";
import { tap } from "../ui/press";
import { dataOf, signedIn, useRefresh, useScreenPage, viewOf } from "../screen";

/** A post's comments, with a box that posts through Instagram's own comment form. */
export function CommentsScreen() {
  const { page, context, here, key } = useScreenPage("comments");
  const comments = useFeed<CommentView>(FEEDS.comments, key(FEEDS.comments), context);
  const view = viewOf(page, [dataOf(here, comments)]);
  const refresh = useRefresh(page, context);
  const byKey = useMemo(() => new Map(comments.items.map((row, index) => [comments.keys[index]!, row])), [comments.items, comments.keys]);
  const render = useCallback((rowKey: string) => {
    const comment = byKey.get(rowKey);
    return comment ? <Comment comment={comment} /> : null;
  }, [byKey]);
  const code = here ? page.params.code ?? null : null;

  return <div className="screen-with-composer">
    <PageScroller busy={refresh.busy} context={context}>
      <TopBar title="Comments" />
      {view === "content" && refresh.failed && <InlineError>Couldn't refresh. Showing the last copy.</InlineError>}
      {view === "content" ? <VirtualList id={`comments:${code ?? ""}`} className="rows" keys={comments.keys} estimateHeight={72} renderItem={render} />
        : view === "empty" ? <Notice title="No comments yet"><p>Start the conversation.</p></Notice>
        : view === "error" ? <LoadError error={page.error ?? comments.error} /> : <Skeleton label="Loading comments" />}
    </PageScroller>
    {code && signedIn(page) && <Composer code={code} context={context} disabled={page.stale || page.status !== "ready"}
      matches={text => comments.items.filter(comment => commentText(comment) === text).length} />}
  </div>;
}

const Comment = memo(function Comment({ comment }: { comment: CommentView }) {
  const open = useOpenUrl();
  return <div className="comment">
    <button type="button" className="avatar-button" aria-label={`Profile of ${comment.user}`} {...tap(() => open(profileUrl(comment.user)))}>
      <Avatar src={comment.avatar} size={36} name={comment.user} />
    </button>
    <div className="comment-body">
      <p className="comment-head"><strong>{comment.user}</strong>{comment.verified && <Verified />} <span className="muted">{comment.time}</span></p>
      <RichText parts={comment.parts} />
      <p className="muted comment-meta">{comment.likes && <span>{comment.likes}</span>}{comment.replies && <span>{comment.replies}</span>}</p>
    </div>
    {comment.liked && <span className="liked" aria-label="You liked this"><Icon name="heart" filled /></span>}
  </div>;
});

/** Collapses whitespace the way the page module reads comment text. */
const flat = (value: string) => value.replace(/\s+/g, " ").trim();
const commentText = (comment: CommentView | null | undefined) => comment ? flat(comment.parts.map(part => part.text).join("")) : null;

/**
 * The comment box. It posts through the data layer's one-at-a-time writes. After a post whose
 * outcome is unknown, Post stays off until the person edits the text or the comments show it, so
 * one tap never posts it twice.
 */
function Composer({ code, context, disabled, matches }: { code: string; context: string; disabled: boolean; matches: (text: string) => number }) {
  const { actions, known } = useData();
  const router = useRouterActions();
  const [text, setText] = useState("");
  const [posting, setPosting] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [unsure, setUnsure] = useState<{ text: string; count: number } | null>(null);
  const arrived = unsure !== null && matches(unsure.text) > unsure.count;
  useEffect(() => {
    if (!arrived) return;
    setUnsure(null);
    setFailed(null);
    setText("");
  }, [arrived]);
  const submit = () => {
    const value = text.trim();
    if (!value || unsure || posting) return;
    const count = matches(flat(value));
    setFailed(null);
    setPosting(true);
    void actions.comment({ code, text: value, id: known.post(code)?.id ?? null, context }).then(outcome => {
      setPosting(false);
      // Instagram lists a new comment only after the page loads again.
      if (outcome === "ok" || outcome === "satisfied") {
        setText("");
        router.reload(context);
      } else if (outcome === "unknown") {
        setUnsure({ text: flat(value), count });
        setFailed("Instagram hasn't shown the comment yet. Check the comments before posting again.");
        router.reload(context);
      } else if (outcome === "dry-run") setFailed("Dry run: the comment box was found and nothing was posted.");
      else setFailed("Instagram didn't take the comment.");
    });
  };
  const edit = (value: string) => {
    setText(value);
    if (unsure) {
      setUnsure(null);
      setFailed(null);
    }
  };
  return <form className="composer" onSubmit={event => { event.preventDefault(); submit(); }}>
    {failed && <InlineError>{failed}</InlineError>}
    <div className="composer-row">
      <input aria-label="Add a comment" placeholder="Add a comment…" value={text} maxLength={2200} onChange={event => edit(event.target.value)} disabled={posting} />
      <button type="submit" className="link primary-text" disabled={disabled || posting || unsure !== null || !text.trim()}>{posting ? "Posting…" : "Post"}</button>
    </div>
  </form>;
}
