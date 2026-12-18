import { useEffect, useRef, useState } from "react";
import { paging } from "../data/metrics.ts";
import type { ReelView } from "../shared/reels.ts";
import { atReelLimit, moreReels, type PagerParams } from "./session.ts";

/** One request per displayed tail. A late page also clears the retry for that tail. */
export function useReelPaging(params: PagerParams, rows: ReelView[], complete: boolean, near: boolean) {
  const tail = rows.at(-1)?.code;
  const [stalled, setStalled] = useState<string>();
  const [bottom, setBottom] = useState<string>();
  const retry = useRef<string | undefined>(undefined);
  const restarts = useRef(0);
  const enabled = near && !!tail && !complete;
  const current = useRef({ rows, complete });
  current.current = { rows, complete };
  useEffect(() => {
    if (!enabled || tail === stalled) return;
    const manual = retry.current === tail;
    retry.current = undefined;
    const finish = paging(params.source === "audio" ? "reels.audio" : "reels", current.current.rows.length);
    const before = finish && new Set(current.current.rows.map(row => row.code));
    let live = true;
    const stop = (outcome: string) => {
      if (!live) return;
      live = false;
      clearTimeout(timer);
      const latest = current.current;
      const grew = latest.rows.length > 0 && latest.rows.at(-1)?.code !== tail;
      if (finish && before) finish(latest.complete ? "end" : grew ? "ready" : outcome,
        latest.rows.length, latest.rows.filter(row => !before.has(row.code)).length);
      if (!latest.complete && !grew && outcome !== "retired") {
        setBottom(outcome === "bottom" ? tail : undefined);
        setStalled(tail);
      }
    };
    let timer: ReturnType<typeof setTimeout>;
    let attempt = 0;
    const timeout = () => {
      void atReelLimit(params).then(limit => stop(limit ? "bottom" : "stalled"), () => stop("stalled"));
    };
    const request = (restart: boolean) => {
      const turn = ++attempt;
      const currentTurn = () => live && turn === attempt;
      const retry = () => {
        if (!currentTurn()) return;
        clearTimeout(timer);
        if (restart || params.source !== "tab" || restarts.current >= 2) return timeout();
        // The site often stops at the last mounted player without an end
        // marker. Retire the old scroller before replacing the source once.
        attempt++;
        timer = setTimeout(() => {
          if (!live) return;
          restarts.current++;
          request(true);
        }, 900);
      };
      timer = setTimeout(retry, restart ? 12_000 : params.source === "tab" ? 6500 : 4000);
      void moreReels(params, currentTurn, restart).catch(() => false).then(ok => {
        if (!ok && currentTurn()) retry();
      });
    };
    request(manual);
    return () => stop("retired");
  }, [enabled, params, tail, stalled]);

  const footer = !enabled ? null : stalled === tail
    ? <button type="button" className="rl-more" onClick={() => { retry.current = tail; setStalled(undefined); }}>
        {bottom === tail ? "No more reels loaded. Check again" : "Couldn't load more reels. Try again"}
      </button>
    : <span className="rl-more" role="status" aria-label="Loading more reels"><span className="rl-spinner small" /></span>;
  return { footer };
}
