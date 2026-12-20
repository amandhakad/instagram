import { LoadMore } from "../components/more";
import { ScreenState } from "../components/state";
import { BLOCKED, type Review } from "../data/actions";
import { epoch, scoped } from "../data/account";
import { openWebsite, reviewWebsite } from "../navigation";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import { useRouterActions, VirtualList, useBoundedCommand, useCommand, useLoadMore, usePending, useScreenActive, useStore } from "hacklet/sdk/react";
import { ORIGIN, profileUrl, type MessageView, type ThreadHeader, type ThreadRow } from "../model";
import { FEEDS } from "../shared/feeds";
import { invoked } from "../components/post";
import { Avatar, Icon, InlineError, Notice, PageScroller, Skeleton, TopBar, useOpenUrl, Verified } from "../components/ui";
import { useData, useDraft, useFeed, useList, useVisibleScreen } from "../ui/data";
import { useRefresh, useScreenPage } from "../screen";

/**
 * The inbox, read from Instagram's page (its chats come over a socket, not an answer the page
 * module can tap). Instagram handles new chats and request decisions.
 */
const requestsSeen = new Set<string>();
let selected: { row: ThreadRow; request: boolean; context: string; until: number } | null = null;
scoped(() => { selected = null; requestsSeen.clear(); });

export function InboxScreen() { return <Chats requests={false} />; }
export function RequestsScreen() { return <Chats requests />; }

function Chats({ requests }: { requests: boolean }) {
  const { navigate } = useRouterActions();
  const { page, context, here } = useScreenPage(requests ? "requests" : "inbox");
  const threads = useList<ThreadRow>(requests ? "requests" : FEEDS.threads, context, here);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<ThreadRow | null>(null);
  const visible = useVisibleScreen();
  const attempt = useRef(0);
  useLayoutEffect(() => {
    if (!visible) {
      attempt.current++;
      setFailed(false);
      setPreview(null);
    }
    return () => { attempt.current++; };
  }, [visible]);
  const select = (row: ThreadRow, key: string) => {
    selected = { row, request: requests, context, until: Date.now() + 12000 };
    setFailed(false);
    if (row.thread) {
      navigate({ context, url: ORIGIN + "/direct/t/" + row.thread + "/" });
      return;
    }
    const current = ++attempt.current;
    setPreview(row);
    void open({ key }).then(result => {
      if (current !== attempt.current) return;
      setPreview(null);
      const refused = result.outcome === "failed" && !result.partial && !result.completedSteps;
      setFailed(refused);
      if (refused) selected = null;
    });
  };
  const open = useCommand<{ key: string }>("openThread", context);
  const opening = usePending(undefined, context).map(input => invoked<{ key: string }>(input, "openThread")?.key).find(Boolean);
  const refresh = useRefresh(page, context);
  const website = (path: string) => openWebsite(ORIGIN + path);

  if (preview) return <PageScroller busy context={context}>
    <TopBar title={<span className="chat-title"><Avatar src={preview.avatar} size={30} name={preview.title} />{preview.title}</span>} />
    <Skeleton label="Opening chat" kind="thread" />
  </PageScroller>;
  return <PageScroller busy={refresh.busy} context={context}>
    {requests ? <TopBar title="Message requests" /> : <header className="home-bar">
      <span className="icon-button" />
      <h1><button type="button" className="link account-title" onClick={() => navigate({ screen: "accounts" })}>Messages <Icon name="down" /></button></h1>
      <button type="button" className="icon-button website-cue" aria-label="New message on Instagram" onClick={() => website("/direct/new/")}><Icon name="plus" /><Icon name="external" /></button>
    </header>}
    {failed && <InlineError>Couldn't open this chat. Refresh the list and try again.</InlineError>}
    {requests ? <button type="button" className="row" onClick={() => reviewWebsite(page.url, context)}>Hidden requests in website <Icon name="external" /></button>
      : <div className="section-head"><h2>Chats</h2><button type="button" className="link" onClick={() => navigate({ context, url: ORIGIN + "/direct/requests/" })}>Requests</button></div>}
    <ScreenState name="threads" feed={threads} loading={<Skeleton label="Loading messages" kind="inbox" />} empty={requests ? <Notice title="No message requests yet" /> : <Notice title="No messages yet"><p>Message someone from their profile.</p></Notice>}>
      <VirtualList id={requests ? "requests" : "inbox"} className="rows" keys={threads.keys} estimateHeight={72} renderItem={key => {
          const row = threads.items[threads.keys.indexOf(key)];
          if (!row) return null;
          return <>
            <button type="button" className="row" disabled={opening !== undefined} data-unread={row.unread || undefined} onClick={() => select(row, key)}>
              <Avatar src={row.avatar} size={52} name={row.title} />
              <span className="row-text">
                <span className="username">{row.title}{row.verified && <Verified />}</span>
                <span className="muted">{row.preview}{row.time && ` · ${row.time}`}</span>
              </span>
              {row.unread && <span className="unread-dot" aria-label="Unread" />}
            </button>
          </>;
        }} />
      {!requests && <LoadMore list="threads" context={context} keys={threads.keys} after={threads.keys.at(-1) ?? null} complete={threads.complete} />}
    </ScreenState>
  </PageScroller>;
}

/** A chat: its messages, read from the page, and a box that sends through Instagram's own message box. */
export function ThreadScreen() {
  const { page, context, here, key } = useScreenPage("thread");
  const thread = key(FEEDS.thread);
  const { known } = useData();
  const [seed] = useState(() => selected?.context === context && selected.until > Date.now() &&
    (!selected.row.thread || selected.row.thread === thread) ? selected : null);
  useLayoutEffect(() => {
    if (seed?.request && thread) requestsSeen.add(thread);
    if (selected === seed) selected = null;
  }, [seed, thread]);
  const request = seed?.request || !!thread && requestsSeen.has(thread);
  const header = useFeed<never, ThreadHeader>(FEEDS.thread, thread, context).value ?? (seed ? { ...seed.row, user: null } : null);
  const messages = useFeed<MessageView>(FEEDS.messages, key(FEEDS.messages), context);
  const openUrl = useOpenUrl();
  const rows = here ? messages.items : [];
  const refresh = useRefresh(page, context);
  const [pending, setPending] = useState<{ text: string; count: number; thread: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [newer, showNewer] = useState(false);
  const bottom = () => {
    end.current?.scrollIntoView({ block: "end" });
    pinned.current = true;
    showNewer(false);
  };
  useEffect(() => {
    const target = end.current;
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => {
      pinned.current = !!entry?.isIntersecting;
      if (pinned.current) showNewer(false);
    }, { root: target.closest(".screen"), rootMargin: "60px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  const tail = rows.at(-1)?.id;
  useLayoutEffect(() => {
    if (pinned.current) bottom();
    else if (tail) showNewer(true);
  }, [tail, pending]);

  // Earlier messages: near the top, after the person touched the chat, the page scrolls
  // Instagram's own chat up and Instagram loads them. A screen never asks on its own at start.
  // The marker mounts with the first messages, after the screen, so it is state, not a ref.
  const [start, setStart] = useState<HTMLDivElement | null>(null);
  const head = rows[0]?.id ?? null;
  const front = useScreenActive();
  const older = useLoadMore("loadMore", { context, args: { list: "messages" }, deadlineMs: 12_000,
    after: here && page.status === "ready" && !page.stale && messages.status === "ready" ? head : null });
  const { load } = older;
  const away = useRef(false);
  useEffect(() => {
    const root = start?.closest(".screen");
    if (!start || !root || !front) return;
    let near = false;
    let touched = false;
    const go = () => {
      if (!near || !touched) return;
      away.current = true;
      load();
    };
    const touch = () => { touched = true; go(); };
    const observer = new IntersectionObserver(([entry]) => {
      near = !!entry?.isIntersecting;
      go();
    }, { root, rootMargin: root.clientHeight + "px 0px 0px" });
    observer.observe(start);
    root.addEventListener("pointerdown", touch, { passive: true });
    root.addEventListener("wheel", touch, { passive: true });
    root.addEventListener("scroll", go, { passive: true });
    return () => {
      observer.disconnect();
      root.removeEventListener("pointerdown", touch);
      root.removeEventListener("wheel", touch);
      root.removeEventListener("scroll", go);
    };
  }, [start, front, load]);
  // Back at the end, Instagram's chat returns to its newest messages too: while it shows earlier
  // ones, what arrives and what the person sends stay off its page and out of the chat.
  const newest = useBoundedCommand<{ list: string; newest: boolean }, unknown>("loadMore", context);
  useEffect(() => {
    const target = end.current;
    if (!target || !front) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || !away.current) return;
      away.current = false;
      void newest({ list: "messages", newest: true }, { deadlineMs: 6_000 });
    }, { root: target.closest(".screen"), rootMargin: "60px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [front, newest]);
  // Rows joined above keep the messages in view where they were; a pinned chat stays at its end.
  const above = useRef<{ head: string | null; height: number }>({ head: null, height: 0 });
  useLayoutEffect(() => {
    const root = start?.closest(".screen");
    if (!root) return;
    const before = above.current;
    if (before.head && head !== before.head && !pinned.current) root.scrollTop += root.scrollHeight - before.height;
    above.current = { head, height: root.scrollHeight };
  });

  // No pull refresh: a pull at the top would reload Instagram's chat while earlier messages load.
  return <div className="screen-with-composer">
    <PageScroller busy={refresh.busy} context={context} className="chat" pull={false}>
      <TopBar title={header && (here || seed) ? <button type="button" className="chat-title" disabled={!header.user} onClick={() => header.user && openUrl(profileUrl(header.user))}>
        <Avatar src={header.avatar ?? (header.user ? known.profile(header.user)?.avatar : null) ?? null} size={30} name={header.title} />{header.title}
      </button> : "Chat"} />
      <ScreenState name="messages" feed={messages} loading={<Skeleton label="Loading chat" kind="thread" />} empty={<Notice title="Say hi" />}>
        <div ref={setStart} className="more" aria-live="polite">
          {older.state === "loading" && <span className="spinner" role="status" aria-label="Loading earlier messages" />}
          {older.state === "failed" && <>
            <InlineError>Couldn't load earlier messages.</InlineError>
            <button type="button" className="secondary" onClick={load}>Try again</button>
          </>}
        </div>
        <VirtualList id={"messages:" + thread} keys={messages.keys} estimateHeight={48} renderItem={id => {
          const message = rows[messages.keys.indexOf(id)];
          if (!message) return null;
          return <div className="messages"><div className={message.mine ? "bubble mine" : "bubble"}>
            {message.unsupported && <button type="button" className="link" onClick={() => reviewWebsite(page.url, context)}>{message.unsupported} · Open in website <Icon name="external" /></button>}
            {message.image && <img src={message.image} alt="" referrerPolicy="no-referrer" />}
            {message.text && <p dir="auto">{message.text}</p>}
          </div></div>;
        }} />
      </ScreenState>
      {pending && pending.thread === key(FEEDS.thread) && rows.filter(row => row.mine && flat(row.text ?? "") === flat(pending.text)).length <= pending.count &&
        <div className="messages"><div className="bubble mine" role="status"><p dir="auto">{pending.text}</p>Sending…</div></div>}
      <div ref={end} />
    </PageScroller>
    {newer && <button type="button" className="secondary" onClick={bottom}>New messages</button>}
    {request ? <button type="button" className="secondary" onClick={() => reviewWebsite(page.url, context)}>Accept, delete or block in website <Icon name="external" /></button>
      : here && key(FEEDS.thread) && <Composer key={key(FEEDS.thread)} thread={key(FEEDS.thread)!} context={context} disabled={page.stale || page.status !== "ready"}
      onPending={setPending} rows={rows} ready={messages.status === "ready"} />}
  </div>;
}

/** Collapses whitespace the way the page module reads message text. */
const flat = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * The message box. It sends through the data layer's one-at-a-time writes, so the dry-run switch
 * applies, and only into the chat `thread` names. After a send whose outcome is unknown, Send stays
 * off until the person edits the text or the chat shows the message, so one tap never sends it twice.
 */
function Composer({ thread, context, disabled, rows, ready, onPending }: { onPending: (value: { thread: string; count: number; text: string } | null) => void; thread: string; context: string; disabled: boolean; rows: readonly MessageView[]; ready: boolean }) {
  const { actions } = useData();
  const draft = useDraft("thread." + thread);
  const text = draft.text;
  const [failed, setFailed] = useState<string | null>(null);
  const visible = useVisibleScreen();
  const reviews = useStore(actions.reviews);
  const [unsure, setUnsure] = useState<{ text: string; count: number; tail?: string; review: Review } | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [sending, setSending] = useState(false);
  const matches = (value: string) => rows.filter(row => row.mine && flat(row.text ?? "") === value).length;
  // Loading older history can increase the count. Require a match after the old tail.
  const previous = unsure?.tail ? rows.findIndex(row => row.id === unsure.tail) : -1;
  const arrived = unsure && visible && ready && !disabled && matches(unsure.text) > unsure.count &&
    (!unsure.tail || previous >= 0) && rows.slice(previous + 1).some(row => row.mine && flat(row.text ?? "") === unsure.text);
  useEffect(() => {
    if (!unsure || (!arrived && reviews.includes(unsure.review))) return;
    setUnsure(null);
    setFailed(null);
    if (!arrived || !reviews.includes(unsure.review)) return;
    if (flat(text) === unsure.text) draft.clear(text);
    void unsure.review.checked?.().catch(() => setFailed(BLOCKED));
  }, [arrived, reviews, unsure]);
  const submitted = useRef("");
  const locked = useRef(false);
  const submit = () => {
    const value = text.trim();
    if (disabled || !value || unsure?.text === flat(value) || locked.current) return;
    const turn = epoch;
    locked.current = true;
    setRetryable(false);
    submitted.current = text;
    const count = matches(flat(value));
    setFailed(null);
    setSending(true);
    onPending({ thread, text: value, count });
    void actions.text({ action: "send", target: thread, text: value, context }).then(result => {
      locked.current = false;
      if (turn !== epoch) return;
      onPending(null);
      setSending(false);
      if (result.outcome === "ok") draft.clear(text);
      else if (result.outcome === "dry-run") setFailed("Dry run: the message box was found and nothing was sent.");
      else if (result.outcome === "blocked") setFailed(BLOCKED);
      else if (result.outcome === "unknown") {
        const review = actions.reviews.getSnapshot().find(item => item.key === "send:" + thread);
        if (review && ready) setUnsure({ text: flat(value), count, tail: rows.at(-1)?.id, review });
        setFailed("Instagram hasn't shown the message yet. Check the chat before sending again.");
      } else {
        setFailed(result.message ?? "Instagram couldn't send the message. Check your account.");
        setRetryable(true);
      }
    });
  };
  const edit = (value: string) => {
    draft.edit(value);
    if (failed) {
      setRetryable(false);
      setFailed(null);
    }
  };
  return <form className="composer" onSubmit={event => { event.preventDefault(); submit(); }}>
    <div className="composer-row">
      <textarea name="chat-message" rows={2} aria-label="Message" placeholder="Message…" value={sending && text === submitted.current ? "" : text} maxLength={1000} onChange={event => edit(event.target.value)} disabled={draft.loading} />
      <button type="submit" className="link primary-text" onPointerDown={event => event.preventDefault()} disabled={disabled || sending || unsure?.text === flat(text) || !text.trim()}>{sending ? "Sending…" : "Send"}</button>
    </div>
    {draft.failed && <InlineError>Draft storage unavailable.</InlineError>}
    {failed && <InlineError>{failed} {retryable &&
      <button type="submit" className="link" disabled={disabled || sending}>Retry</button>}</InlineError>}
  </form>;
}
