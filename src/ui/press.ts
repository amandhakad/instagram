import type { MouseEvent, PointerEvent } from "react";

/** A tap moves at most this far, in CSS pixels, between finger down and up. */
const TAP_SLOP_PX = 8;
/** A tap is shorter than this; a longer press is a hold, as when selecting text, not an open. */
const TAP_MS = 500;
/** How long after a handled tap its click is still swallowed. */
const CLICK_MS = 700;

/** Scrolls seen anywhere in the document, counted by one listener that every press shares. */
let scrolls = 0;
let listening = false;

function scrollMark(): number {
  if (!listening) {
    listening = true;
    document.addEventListener("scroll", () => { scrolls++; }, { capture: true, passive: true });
  }
  return scrolls;
}

/** The press under way: one finger at a time opens things. */
let press: { pointer: number; x: number; y: number; at: number; mark: number; target: Element } | null = null;
/** The element whose next click the tap already handled, and whether that tap opened something. */
let handled: { target: Element; at: number; opened: boolean } | null = null;
let guarding = false;

/**
 * Swallows the click that follows a tap that opened something when it lands outside the tapped
 * element: the tap may already have drawn the next screen, and that click would hit whatever now
 * lies under the finger. A new press outside the element ends the guard, so a quick tap elsewhere
 * always gets its click. Capture listeners on the document, installed on the first tap.
 */
function guardStrayClick() {
  if (guarding) return;
  guarding = true;
  document.addEventListener("pointerdown", event => {
    if (handled && !(event.target instanceof Node && handled.target.contains(event.target))) handled = null;
  }, { capture: true });
  document.addEventListener("click", event => {
    const done = handled;
    if (!done || !done.opened || performance.now() - done.at >= CLICK_MS) return;
    if (event.target instanceof Node && done.target.contains(event.target)) return;
    handled = null;
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true });
}

/** Whether the event started on a link or control inside the element that handles its own click. */
function onInner(event: { target: EventTarget; currentTarget: Element }): boolean {
  const inner = (event.target as Element).closest?.("a, button, input, textarea, select, [role=button]");
  return inner != null && inner !== event.currentTarget && event.currentTarget.contains(inner);
}

const selecting = () => window.getSelection()?.type === "Range";

/**
 * Opens on the finger's lift rather than on the click, which Android's WebView sends later:
 * `open` runs on `pointerup` when the finger moved at most 8 px, nothing scrolled between down and
 * up, the press lasted under 500 ms and no text is selected. `prepare` runs on `pointerdown` and
 * only readies what the next screen draws first, such as the story it opens with; it never
 * navigates. The element's own click after a press is swallowed, so nothing opens twice and a
 * scroll or a hold opens nothing; after a press that opened, a stray click elsewhere is swallowed
 * until the next press. A click with no press before it, as from a keyboard, opens. A press or
 * click that starts on a link or control inside the element is left to that control. Spread the
 * handlers on the element. Not a hook: every element shares one press and one scroll listener.
 */
export function tap(open: () => void, prepare?: () => void) {
  return {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      // An inner control's press is its own; it may already be the press under way.
      if (onInner(event)) return;
      if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) { press = null; return; }
      press = { pointer: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now(), mark: scrollMark(), target: event.currentTarget };
      prepare?.();
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const start = press;
      if (!start || start.target !== event.currentTarget || start.pointer !== event.pointerId) return;
      press = null;
      guardStrayClick();
      const still = Math.hypot(event.clientX - start.x, event.clientY - start.y) <= TAP_SLOP_PX;
      const opened = still && scrolls === start.mark && performance.now() - start.at < TAP_MS && !selecting();
      handled = { target: event.currentTarget, at: performance.now(), opened };
      if (opened) open();
    },
    // The browser cancels the press when a pan starts.
    onPointerCancel() { press = null; },
    onClick(event: MouseEvent<HTMLElement>) {
      if (onInner(event)) return;
      const done = handled;
      if (done && done.target === event.currentTarget && performance.now() - done.at < CLICK_MS) {
        handled = null;
        event.preventDefault();
        return;
      }
      // A link opens here, not as the WebView's own navigation.
      if (event.currentTarget instanceof HTMLAnchorElement) event.preventDefault();
      if (!selecting()) open();
    },
  };
}
