/** A point on the screen, in CSS pixels. */
export interface Point { x: number; y: number }

export interface Pinch {
  /** Follows the two fingers. */
  move(a: Point, b: Point): void;
  /** The picture springs back into place and the screen brightens again. */
  end(): void;
}

const MAX_SCALE = 4;
/** Below its size the picture resists: a third of the fingers' travel. */
const UNDER = 0.3;
const DIM_MAX = 0.85;
const BACK_MS = 320;
const SPRING = "cubic-bezier(.2, .9, .3, 1.15)";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Pinch zoom, as Instagram's (decision-0018): the picture lifts out of the card over a dimmed
 * screen, grows with the fingers and follows their middle, and springs back when they lift. A copy
 * of the picture draws above everything, fixed to the screen, so no scroller or clip cuts it; the
 * card's own picture hides meanwhile. Only transform and opacity change.
 */
export function startPinch(picture: HTMLElement, a: Point, b: Point): Pinch {
  const rect = picture.getBoundingClientRect();
  const start = middle(a, b);
  const span = Math.max(1, distance(a, b));
  const local = { x: start.x - rect.left, y: start.y - rect.top };

  const dim = document.createElement("div");
  dim.className = "pinch-dim";
  const copy = picture.cloneNode(true) as HTMLElement;
  copy.removeAttribute("id");
  copy.className = "pinch-copy";
  copy.setAttribute("aria-hidden", "true");
  Object.assign(copy.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  document.body.append(dim, copy);
  picture.style.visibility = "hidden";

  let ended = false;
  return {
    move(p, q) {
      if (ended) return;
      const raw = distance(p, q) / span;
      const scale = raw >= 1 ? Math.min(MAX_SCALE, raw) : 1 - (1 - raw) * UNDER;
      const mid = middle(p, q);
      const x = mid.x - rect.left - local.x * scale;
      const y = mid.y - rect.top - local.y * scale;
      copy.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
      dim.style.opacity = String(Math.min(DIM_MAX, Math.max(0, (scale - 1) * 1.4)));
    },
    end() {
      if (ended) return;
      ended = true;
      const done = () => {
        copy.remove();
        dim.remove();
        picture.style.visibility = "";
      };
      if (reduced() || !copy.style.transform) return done();
      const ms = BACK_MS;
      copy.animate([{ transform: copy.style.transform }, { transform: "translate3d(0, 0, 0) scale(1)" }], { duration: ms, easing: SPRING, fill: "forwards" });
      const fade = dim.animate([{ opacity: dim.style.opacity || "0" }, { opacity: 0 }], { duration: ms, easing: "linear", fill: "forwards" });
      fade.onfinish = done;
      fade.oncancel = done;
    },
  };
}
