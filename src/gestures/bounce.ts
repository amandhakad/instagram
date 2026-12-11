import { useEffect, useRef, useState } from "react";

/**
 * A like button's bounce (decision-0018): only when it turns on under the person's tap, never when
 * a liked post draws again. Spread the result on the button; its `pop` class runs the keyframes.
 */
export function useBounce(on: boolean) {
  const was = useRef(on);
  const [pop, setPop] = useState(false);
  useEffect(() => {
    if (on && !was.current) setPop(true);
    was.current = on;
  }, [on]);
  return { pop, onAnimationEnd: () => setPop(false) };
}
