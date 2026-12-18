import "./motion.css";

/**
 * Layout-exact placeholders (decision-0019): each one has the sizes of what it stands for, so
 * nothing moves when the content arrives. Every piece is a `.sk`, which carries the one shimmer;
 * the wrapper waits 250 ms before it shows, so a fast load never flashes it.
 */
export type SkeletonKind = "viewer" | "posts" | "grid" | "rows" | "people" | "activity" | "inbox" | "thread" | "profile" | "search" | "tray";

const range = (count: number) => Array.from({ length: count }, (_, index) => index);

export function SkeletonView({ label, kind, rows }: { label: string; kind: SkeletonKind; rows?: number }) {
  return <div role="status" aria-busy="true" aria-label={label} className={`skel skel-${kind}`}>
    <span className="sr-only">{label}</span>
    <Body kind={kind} rows={rows} />
  </div>;
}

function Body({ kind, rows }: { kind: SkeletonKind; rows?: number }) {
  switch (kind) {
    case "viewer": return <div className="sk" style={{ height: "100dvh", background: "black" }} />;
    case "posts": return <>{range(rows ?? 2).map(index => <PostSkeleton key={index} />)}</>;
    case "grid": return <div className="skel-grid" aria-hidden="true">{range((rows ?? 4) * 3).map(index => <span key={index} className="sk" />)}</div>;
    case "profile": return <ProfileSkeleton />;
    case "tray": return <TraySkeleton />;
    case "thread": return <div className="skel-thread" aria-hidden="true">
      {[62, 44, 70, 38, 56, 48].map((width, index) => <span key={index} className={index % 3 === 1 ? "sk mine" : "sk"} style={{ width: `${width}%` }} />)}
    </div>;
    default: return <div className="skel-rows" aria-hidden="true">{range(rows ?? 8).map(index => <RowSkeleton key={index} kind={kind} index={index} />)}</div>;
  }
}

/** A feed post: header, square media, the action row and two lines of caption. */
function PostSkeleton() {
  return <div className="skel-post" aria-hidden="true">
    <div className="head"><span className="sk circle" style={{ width: 30, height: 30 }} /><div className="lines"><span className="sk line mid" style={{ width: 110 }} /><span className="sk line short" style={{ width: 70 }} /></div></div>
    <span className="sk square" />
    <div className="actions">{range(3).map(index => <span key={index} className="sk circle" style={{ width: 24, height: 24 }} />)}</div>
    <div className="text"><span className="sk line long" /><span className="sk line mid" /></div>
  </div>;
}

/** One row: a picture and two lines; activity adds the post's thumbnail, people a button. */
function RowSkeleton({ kind, index }: { kind: SkeletonKind; index: number }) {
  const size = kind === "activity" ? 36 : 52;
  const first = [62, 48, 70, 55][index % 4];
  return <div className="skel-row">
    <span className="sk circle" style={{ width: size, height: size }} />
    <div className="lines"><span className="sk line" style={{ width: `${first}%` }} /><span className="sk line" style={{ width: `${first - 24}%` }} /></div>
    {kind === "activity" && <span className="sk" style={{ width: 44, height: 44 }} />}
    {kind === "people" && <span className="sk pill" style={{ width: 88 }} />}
  </div>;
}

/** A profile's header: picture, three counts, name and bio, two buttons, then the grid. */
export function ProfileSkeleton({ avatar = true }: { avatar?: boolean }) {
  return <div className="skel-profile" aria-hidden="true">
    <div className="top">
      {avatar && <span className="sk circle" style={{ width: 84, height: 84 }} />}
      <div className="stats">{range(3).map(index => <span key={index} className="stat"><span className="sk line" style={{ width: 28, height: 14 }} /><span className="sk line" style={{ width: 52 }} /></span>)}</div>
    </div>
    <div className="text"><span className="sk line" style={{ width: 120 }} /><span className="sk line long" /><span className="sk line mid" /></div>
    <div className="buttons"><span className="sk pill" /><span className="sk pill" /></div>
  </div>;
}

/** The stories tray: rings of the tray's own size. */
export function TraySkeleton() {
  return <div className="skel-tray" aria-hidden="true">
    {range(6).map(index => <span key={index} className="story">
      <span className="sk circle" style={{ width: 85, height: 85 }} />
      <span className="sk line" style={{ width: 52, marginTop: 2 }} />
    </span>)}
  </div>;
}
