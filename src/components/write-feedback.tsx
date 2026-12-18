import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import { useHacklet, useRouter, useStore } from "hacklet/sdk/react";
import type { Review } from "../data/actions";
import { metric } from "../data/metrics";
import { BottomSheet } from "../music/bottom-sheet";
import { postRef } from "../model";
import { reviewWebsite } from "../navigation";
import { useData } from "../ui/data";

export function WriteFeedback() {
  const { actions, known } = useData();
  const router = useRouter();
  const hacklet = useHacklet();
  const toast = useStore(actions.notice);
  const pending = useStore(actions.reviews);
  const reviews = [...new Map(pending.map(item => [item.key, item])).values()];
  const unfollow = useStore(actions.unfollow);
  const open = useStore(actions.reviewing);
  const setOpen = actions.reviewing.set;
  useEffect(() => {
    if (open) metric("review", { event: "rows", pending: pending.length, rows: reviews.length });
  }, [open, pending, reviews.length]);
  const [visit, setVisit] = useState<Review | null>(null);
  const [visited, setVisited] = useState<Review | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!toast || toast.commentPost && document.querySelector('.cm-list[data-comments]')) return;
    const timer = setTimeout(() => actions.notice.set(null), 4200);
    return () => clearTimeout(timer);
  }, [toast, actions]);

  // A navigation request can fail. Enable acknowledgment only after the website
  // actually opened the matching document and the person returned.
  useEffect(() => {
    if (!visit || router.revealed !== visit.context) return;
    const page = hacklet.context(visit.context);
    const observe = () => {
      const { url, bound, loading, error } = page.state;
      if (!url || !bound || loading || error) return;
      const expected = new URL(visit.url);
      const actual = new URL(url);
      const profile = (path: string) => path.replace(/\/$/, "").toLowerCase();
      const post = postRef(expected.pathname);
      if (url === visit.url || (visit.read && actual.origin === expected.origin &&
          (post ? postRef(actual.pathname)?.code === post.code : profile(actual.pathname) === profile(expected.pathname)))) setVisited(visit);
    };
    observe();
    return page.subscribe(observe);
  }, [visit, router.revealed, hacklet]);
  useEffect(() => {
    if (!visited || router.revealed || visited !== visit) return;
    setVisit(null);
    setOpen(true);
  }, [visit, visited, router.revealed]);

  const check = async (item: Review) => {
    if (visited !== item) return;
    try {
      await item.checked();
      setError(false);
      if (!actions.reviews.getSnapshot().length) setOpen(false);
      metric("review", { event: "checked" });
    } catch { setError(true); }
  };
  const show = (item: Review) => {
    setOpen(false);
    setError(false);
    setVisited(null);
    setVisit(item);
    reviewWebsite(item.url, item.context, item.read);
    metric("review", { event: "open" });
  };

  const subject = (item: Review) => {
    const path = new URL(item.url).pathname;
    const ref = postRef(path.replace(/comments\/$/, ""));
    const post = ref && known.post(ref.code);
    const picture = post?.media?.[0]?.src ?? post?.poster ?? post?.images[0]?.src ?? (ref && known.tile(ref.code)?.src);
    return <>
      {picture && <img src={picture} alt="" width={44} height={44} referrerPolicy="no-referrer" />}
      <span>{item.label}<small>{post?.user ? "@" + post.user + " " : ""}{path}</small></span>
    </>;
  };

  // Android exposes viewer dialogs separately. Keep the notice and its
  // recovery action inside the front dialog while it is on screen.
  const story = !toast && reviews.some(item => item.key.startsWith("story.like:")) &&
    document.querySelector('.stage:not([inert]):not([data-covered]) .sv[role="dialog"]');
  const viewer = toast && document.querySelector('.stage:not([inert]):not([data-covered]) :is(.viewer, .sv)[role="dialog"]');
  return <>
    {toast && !(toast.commentPost && document.querySelector(`.cm-list[data-comments="${CSS.escape(toast.commentPost)}"]`)) && createPortal(<aside className="write-toast" role="alert">
      <span>{toast.text}</span>
      {toast.action && <button type="button" onClick={() => {
        actions.notice.set(null);
        if (toast.action === "Check") setOpen(true);
        else if (toast.action === "Reload") router.reload(toast.context);
        else if (toast.action === "View website") router.viewWebsite(toast.context);
        else toast.retry?.();
      }}>{toast.action}</button>}
    </aside>, viewer || document.body)}
    {!toast && !open && !unfollow && reviews.length > 0 && (story
      ? createPortal(<aside className="write-toast" role="alert">
        <span>Needs checking ({reviews.length})</span>
        <button type="button" onClick={() => setOpen(true)}>Check</button>
      </aside>, story)
      : <button type="button" className="check-writes" onClick={() => setOpen(true)}>Needs checking ({reviews.length})</button>)}
    <BottomSheet key={visited ? "returned" : "review"} open={open} onClose={() => setOpen(false)} label="Needs checking" className="review-sheet" low={0.62} high={0.62}
      header={<h2>Needs checking</h2>}>
      {reviews.map((item, i) => <div key={item.key} className="review-row">
        {reviews.length > 1 && <small>{i + 1}</small>}
        {subject(item)}
        <button type="button" className="link" onClick={() => show(item)}>View website ↗</button>
        {visited === item && <button type="button" className="link" onClick={() => void check(item)}>I checked</button>}
      </div>)}
      {error && <p role="alert">Couldn't verify this change. View the item on Instagram again.</p>}
    </BottomSheet>
    <BottomSheet open={!!unfollow} label="Unfollow" className="rl-sheet" low={0.28} high={0.38}
      onClose={() => actions.unfollow.set(null)} header={<h2>Unfollow {unfollow?.target}?</h2>}>
      <button type="button" className="review-row" onClick={() => {
        actions.unfollow.set(null);
        if (unfollow) void actions.write(unfollow);
      }}>Unfollow</button>
      <button type="button" className="review-row" onClick={() => actions.unfollow.set(null)}>Cancel</button>
    </BottomSheet>
  </>;
}
