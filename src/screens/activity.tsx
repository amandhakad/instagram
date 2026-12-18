import { ScreenState } from "../components/state";
import { memo, useCallback, useMemo } from "react";
import { VirtualList } from "hacklet/sdk/react";
import type { ActivityRow } from "../model";
import { FEEDS } from "../shared/feeds";
import { FollowButton } from "../components/people";
import { Avatar, Notice, PageScroller, RichText, Skeleton, TopBar, useOpenUrl } from "../components/ui";
import { useData, useList } from "../ui/data";
import { tap } from "../ui/press";
import { useRefresh, useScreenPage } from "../screen";

/** Notifications, grouped under Instagram's own period headings. */
export function ActivityScreen() {
  const { page, context, here } = useScreenPage("activity");
  const rows = useList<ActivityRow>(FEEDS.activity, context, here);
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
    <ScreenState name="activity" feed={rows} loading={<Skeleton label="Loading notifications" kind="activity" />} empty={<Notice title="No notifications"><p>Likes, comments and follows show up here.</p></Notice>}>
      <VirtualList id="activity" className="rows" keys={keys} estimateHeight={72} renderItem={render} />
      <p className="muted padded">End of notifications shown by Instagram.</p>
    </ScreenState>
  </PageScroller>;
}

const Activity = memo(function Activity({ row, context }: { row: ActivityRow; context: string }) {
  const open = useOpenUrl();
  const { known } = useData();
  const alt = row.user ? known.profile(row.user)?.avatar : null;
  return <div className="row" role={row.url ? "link" : undefined} tabIndex={row.url ? 0 : undefined} {...tap(() => { if (row.url) open(row.url); })}>
    <Avatar src={row.avatar ?? alt ?? null} alternate={alt} size={36} name={row.user} />
    <RichText parts={row.parts} className="rich row-text activity-text" trail={row.time && <span className="muted"> {row.time}</span>} />
    {row.user && row.button && <FollowButton user={row.user} id={row.userId} label={row.button} context={context} />}
    {!row.button && row.thumb && <img className="thumb" src={row.thumb} alt="" referrerPolicy="no-referrer" />}
  </div>;
});
