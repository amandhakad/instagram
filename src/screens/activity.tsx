import { memo, useCallback, useMemo } from "react";
import { VirtualList } from "hacklet/sdk/react";
import type { ActivityRow } from "../model";
import { FEEDS } from "../shared/feeds";
import { FollowButton } from "../components/people";
import { Avatar, InlineError, LoadError, Notice, PageScroller, RichText, Skeleton, TopBar, useOpenUrl } from "../components/ui";
import { useList } from "../ui/data";
import { tap } from "../ui/press";
import { dataOf, useRefresh, useScreenPage, viewOf } from "../screen";

/** Notifications, grouped under Instagram's own period headings. */
export function ActivityScreen() {
  const { page, context, here } = useScreenPage("activity");
  const rows = useList<ActivityRow>(FEEDS.activity, context, here);
  const view = viewOf(page, [dataOf(here, rows)]);
  const refresh = useRefresh(page, context);
  const byId = useMemo(() => new Map(rows.items.map((row, index) => [row.id, { row, heading: row.period && row.period !== rows.items[index - 1]?.period ? row.period : null }])), [rows.items]);
  const keys = useMemo(() => rows.items.map(row => row.id), [rows.items]);
  const render = useCallback((id: string) => {
    const entry = byId.get(id);
    return entry ? <>
      {entry.heading && <h2 className="period">{entry.heading}</h2>}
      <Activity row={entry.row} context={context} />
    </> : null;
  }, [byId, context]);

  return <PageScroller busy={refresh.busy} context={context}>
    <TopBar title="Notifications" />
    {view === "content" && refresh.failed && <InlineError>Couldn't refresh. Showing the last copy.</InlineError>}
    {view === "content" ? <VirtualList id="activity" className="rows" keys={keys} estimateHeight={64} renderItem={render} />
      : view === "empty" ? <Notice title="No notifications"><p>Likes, comments and follows show up here.</p></Notice>
      : view === "error" ? <LoadError error={page.error ?? rows.error} /> : <Skeleton label="Loading notifications" kind="activity" />}
  </PageScroller>;
}

const Activity = memo(function Activity({ row, context }: { row: ActivityRow; context: string }) {
  const open = useOpenUrl();
  return <div className="row" {...tap(() => { if (row.url) open(row.url); })}>
    <Avatar src={row.avatar} size={44} name={row.user} />
    <RichText parts={row.parts} className="rich row-text activity-text" trail={row.time && <span className="muted"> {row.time}</span>} />
    {row.user && row.button && <FollowButton user={row.user} id={row.userId} label={row.button} context={context} />}
    {!row.button && row.thumb && <img className="thumb" src={row.thumb} alt="" referrerPolicy="no-referrer" />}
  </div>;
});
