import { LoadMore } from "../components/more";
import { ScreenState } from "../components/state";
import { openWebsite } from "../navigation";
import { useEffect, useRef, useState } from "react";
import { VirtualList, useCommand, usePending } from "hacklet/sdk/react";
import { ORIGIN, profileUrl, type MessageView, type ThreadHeader, type ThreadRow } from "../model";
import { FEEDS } from "../shared/feeds";
import { invoked } from "../components/post";
import { Avatar, Icon, InlineError, Notice, PageScroller, Skeleton, TopBar, useOpenUrl, Verified } from "../components/ui";
import { useData, useDraft, useFeed, useList } from "../ui/data";
import { useRefresh, useScreenPage } from "../screen";

/**
 * The inbox, read from Instagram's page (its chats come over a socket, not an answer the page
 * module can tap). A new chat starts on Instagram's page; requests stay there too.
 */
export function InboxScreen() {
  const { page, context, here } = useScreenPage("inbox");
  const threads = useList<ThreadRow>(FEEDS.threads, context, here);
  const open = useCommand<{ key: string }>("openThread", context);
  const opening = usePending(undefined, context).map(input => invoked<{ key: string }>(input, "openThread")?.key).find(Boolean);
  const refresh = useRefresh(page, context);
  const website = (path: string) => openWebsite(ORIGIN + path);

  return <PageScroller busy={refresh.busy} context={context}>
    <header className="home-bar">
      <span className="icon-button" />
      <h1>Messages</h1>
      <button type="button" className="icon-button website-cue" aria-label="New message on Instagram" onClick={() => website("/direct/new/")}><Icon name="plus" /><Icon name="external" /></button>
    </header>
    <div className="section-head"><h2>Chats</h2><button type="button" className="link" onClick={() => website("/direct/requests/")}>Requests <Icon name="external" /></button></div>
    <ScreenState name="threads" feed={threads} loading={<Skeleton label="Loading messages" kind="inbox" />} empty={<Notice title="No messages yet"><p>Message someone from their profile.</p></Notice>}>
      <VirtualList id="inbox" className="rows" keys={threads.keys} estimateHeight={72} renderItem={key => {
          const row = threads.items[threads.keys.indexOf(key)];
          if (!row) return null;
          return <>
            <button type="button" className="row" disabled={opening !== undefined} onClick={() => void open({ key })}>
              <Avatar src={row.avatar} size={56} name={row.title} />
              <span className="row-text">
                <span className="username">{row.title}{row.verified && <Verified />}</span>
                <span className="muted">{row.preview}{row.time && ` · ${row.time}`}</span>
              </span>
            </button>
          </>;
        }} />
      <LoadMore list="threads" context={context} keys={threads.keys} after={threads.keys.at(-1) ?? null} complete={threads.complete} />
    </ScreenState>
  </PageScroller>;
}

/** A chat: its messages, read from the page, and a box that sends through Instagram's own message box. */
export function ThreadScreen() {
  const { page, context, here, key } = useScreenPage("thread");
  const header = useFeed<never, ThreadHeader>(FEEDS.thread, key(FEEDS.thread), context).value;
  const messages = useFeed<MessageView>(FEEDS.messages, key(FEEDS.messages), context);
  const openUrl = useOpenUrl();
  const rows = here ? messages.items : [];
  const refresh = useRefresh(page, context);
  const [pending, setPending] = useState<{ text: string; count: number; thread: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [rows.length, pending]);

  return <div className="screen-with-composer">
    <PageScroller busy={refresh.busy} context={context} className="chat">
      <TopBar title={here && header ? <button type="button" className="chat-title" disabled={!header.user} onClick={() => header.user && openUrl(profileUrl(header.user))}>
        <Avatar src={header.avatar} size={28} name={header.title} />{header.title}
      </button> : "Chat"} />
      <ScreenState name="messages" feed={messages} loading={<Skeleton label="Loading chat" kind="thread" />} empty={<Notice title="Say hi" />}>
        <ol className="messages">
          {rows.map(message => <li key={message.id} className={message.mine ? "bubble mine" : "bubble"}>
            {message.image && <img src={message.image} alt="" referrerPolicy="no-referrer" />}
            {message.text && <p dir="auto">{message.text}</p>}
          </li>)}
        </ol>
      </ScreenState>
      {pending && pending.thread === key(FEEDS.thread) && rows.filter(row => row.mine && flat(row.text ?? "") === flat(pending.text)).length <= pending.count &&
        <div className="messages"><div className="bubble mine" role="status"><p dir="auto">{pending.text}</p>Sending…</div></div>}
      <div ref={end} />
    </PageScroller>
    {here && key(FEEDS.thread) && <Composer key={key(FEEDS.thread)} thread={key(FEEDS.thread)!} context={context} disabled={page.stale || page.status !== "ready"}
      onPending={setPending} matches={text => rows.filter(message => message.mine && flat(message.text ?? "") === text).length} />}
  </div>;
}

/** Collapses whitespace the way the page module reads message text. */
const flat = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * The message box. It sends through the data layer's one-at-a-time writes, so the dry-run switch
 * applies, and only into the chat `thread` names. After a send whose outcome is unknown, Send stays
 * off until the person edits the text or the chat shows the message, so one tap never sends it twice.
 */
function Composer({ thread, context, disabled, matches, onPending }: { onPending: (value: { thread: string; count: number; text: string } | null) => void; thread: string; context: string; disabled: boolean; matches: (text: string) => number }) {
  const { actions } = useData();
  const draft = useDraft("thread." + thread);
  const text = draft.text;
  const [failed, setFailed] = useState<string | null>(null);
  const [unsure, setUnsure] = useState<{ text: string; count: number } | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [sending, setSending] = useState(false);
  const arrived = unsure !== null && matches(unsure.text) > unsure.count;
  useEffect(() => {
    if (!arrived) return;
    setUnsure(null);
    setFailed(null);
    if (unsure && flat(text) === unsure.text) draft.clear(text);
  }, [arrived]);
  const submitted = useRef("");
  const submit = () => {
    const value = text.trim();
    if (disabled || !value || unsure || sending) return;
    setRetryable(false);
    submitted.current = text;
    const count = matches(flat(value));
    setFailed(null);
    setSending(true);
    onPending({ thread, text: value, count });
    void actions.send({ thread, text: value, context }).then(result => {
      onPending(null);
      setSending(false);
      if (result.outcome === "ok") draft.clear(text);
      else if (result.outcome === "dry-run") setFailed("Dry run: the message box was found and nothing was sent.");
      else if (result.outcome === "unknown") {
        setUnsure({ text: flat(value), count });
        setFailed("Instagram hasn't shown the message yet. Check the chat before sending again.");
      } else {
        setFailed(result.message ?? "Instagram couldn't send the message. Check your account.");
        setRetryable(true);
      }
    });
  };
  const edit = (value: string) => {
    draft.edit(value);
    if (unsure || failed) {
      setRetryable(false);
      setUnsure(null);
      setFailed(null);
    }
  };
  return <form className="composer" onSubmit={event => { event.preventDefault(); submit(); }}>
    <div className="composer-row">
      <input aria-label="Message" placeholder="Message…" value={sending && text === submitted.current ? "" : text} maxLength={1000} onChange={event => edit(event.target.value)} disabled={draft.loading} />
      <button type="submit" className="link primary-text" onPointerDown={event => event.preventDefault()} disabled={disabled || sending || unsure !== null || !text.trim()}>{sending ? "Sending…" : "Send"}</button>
    </div>
    {draft.failed && <InlineError>Draft storage unavailable.</InlineError>}
    {failed && <InlineError>{failed} {retryable &&
      <button type="submit" className="link" disabled={disabled || sending}>Retry</button>}</InlineError>}
  </form>;
}
