import { scrollMark, scrolledSince } from "hacklet/sdk/react";

/** Schedule media work without measuring layout or updating React during a fling. */
export function afterScroll(run: () => void, delay = 120) {
  let mark = scrollMark();
  const check = () => {
    if (document.hidden || !scrolledSince(mark)) return run();
    mark = scrollMark();
    timer = window.setTimeout(check, 120);
  };
  let timer = window.setTimeout(check, delay);
  return () => window.clearTimeout(timer);
}
