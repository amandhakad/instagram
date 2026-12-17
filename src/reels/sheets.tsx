/**
 * The pager's sheets (decision-0021): the long press's options (speed, auto scroll, captions, full
 * screen) and Share. Both are the music feature's bottom sheet in its dark tone.
 *
 * Share copies the link or opens Android's share sheet. Sending to someone in Instagram's direct
 * messages is the website's own flow: the website is shown at the reel, and the pager opens again
 * once it is left. The applet reads no inbox for it and sends nothing itself.
 */
import { useState, type RefObject } from "react";
import { useHacklet } from "hacklet/sdk/react";
import type { Hacklet } from "hacklet/sdk";
import { BottomSheet } from "../music/bottom-sheet.tsx";
import { Icon } from "../components/ui.tsx";
import { putDocument } from "../alerts/put.ts";
import type { ReelView } from "../shared/reels.ts";
import { ensureReel, say, showWebsite } from "./session.ts";

// ---- Preferences --------------------------------------------------------------------------------

const COLLECTION = "reels";
const KEY = "prefs";
/** The person's Reels preferences, kept in the applet's storage. */
export const prefs = { autoScroll: false };
let loaded: Promise<typeof prefs> | null = null;

export function loadPrefs(hacklet: Hacklet): Promise<typeof prefs> {
  loaded ??= hacklet.storage.get(COLLECTION, KEY)
    .then(({ document }) => {
      const value = document?.value as { autoScroll?: unknown } | undefined;
      if (typeof value?.autoScroll === "boolean") prefs.autoScroll = value.autoScroll;
      return prefs;
    })
    .catch(() => prefs);
  return loaded;
}

function savePrefs(hacklet: Hacklet) {
  void putDocument(hacklet.storage, COLLECTION, KEY, { ...prefs }).catch(() => { if (hacklet.limits.debugLog) hacklet.debug("reels.prefs", { saved: false }); });
}

// ---- More -----------------------------------------------------------------------------------------

const RATES = [0.5, 1, 1.5, 2];

export function MoreSheet({ open, onClose, rate, onRate, autoScroll, onAutoScroll, captions, onCaptions, viewport }: {
  open: boolean;
  onClose: () => void;
  rate: number;
  onRate: (rate: number) => void;
  autoScroll: boolean;
  onAutoScroll: (on: boolean) => void;
  /** Whether captions show; null when the reel has none. */
  captions: boolean | null;
  onCaptions: (on: boolean) => void;
  viewport: RefObject<HTMLDivElement | null>;
}) {
  const hacklet = useHacklet();
  const fullscreen = () => {
    onClose();
    const element = viewport.current;
    if (!element?.requestFullscreen) return;
    // Best effort: the WebView may refuse full screen or the orientation lock.
    void element.requestFullscreen({ navigationUI: "hide" }).then(() => {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> };
      return orientation.lock?.("landscape").catch(() => undefined);
    }).catch(() => say("Full screen isn't available."));
  };
  return <BottomSheet open={open} onClose={onClose} label="Reel options" tone="dark" low={0.5} high={0.6} className="rl-sheet">
    <div className="rl-options">
      <div className="rl-option-group" role="group" aria-label="Speed">
        <span className="rl-option-label">Speed</span>
        <div className="rl-segments">
          {RATES.map(value => <button key={value} type="button" className="rl-segment" aria-pressed={rate === value} onClick={() => onRate(value)}>
            {value === 1 ? "Normal" : `${value}x`}
          </button>)}
        </div>
      </div>
      <button type="button" role="switch" aria-checked={autoScroll} className="rl-option" onClick={() => {
        prefs.autoScroll = !autoScroll;
        onAutoScroll(prefs.autoScroll);
        savePrefs(hacklet);
      }}>
        <span>Auto scroll</span><span className="rl-switch" aria-hidden="true" />
      </button>
      {captions !== null && <button type="button" role="switch" aria-checked={captions} className="rl-option" onClick={() => onCaptions(!captions)}>
        <span>Closed captions</span><span className="rl-switch" aria-hidden="true" />
      </button>}
      <button type="button" className="rl-option" onClick={fullscreen}><span>View fullscreen</span><Icon name="external" /></button>
    </div>
  </BottomSheet>;
}

// ---- Share ----------------------------------------------------------------------------------------

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
    return ok;
  }
}

export function ShareSheet({ reel, open, onClose, returnTo, context }: {
  reel: ReelView;
  open: boolean;
  onClose: () => void;
  /** The overlay to open again after the website's send flow. */
  returnTo: { id: string; params: Record<string, string> };
  context: string;
}) {
  const hacklet = useHacklet();
  const [sending, setSending] = useState(false);
  const url = `https://www.instagram.com/reel/${reel.code}/`;
  const title = reel.user ? `Reel by ${reel.user}` : "Instagram reel";
  return <BottomSheet open={open} onClose={onClose} label="Share" tone="dark" low={0.42} high={0.5} className="rl-sheet"
    header={<h2 className="rl-sheet-title">Share</h2>}>
    <div className="rl-share">
      <button type="button" className="rl-share-item" onClick={() => {
        void copy(url).then(ok => say(ok ? "Link copied" : "Couldn't copy the link."));
        onClose();
      }}>
        <span className="rl-share-icon"><svg viewBox="0 0 24 24" className="icon" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg></span>
        <span>Copy link</span>
      </button>
      <button type="button" className="rl-share-item" onClick={() => {
        // Android's share sheet needs the tap's user action: called in the handler itself.
        void hacklet.share({ title, url }).catch(() => say("Couldn't open sharing."));
        onClose();
      }}>
        <span className="rl-share-icon"><Icon name="share" /></span>
        <span>Share to…</span>
      </button>
      <button type="button" className="rl-share-item" disabled={sending} onClick={() => {
        setSending(true);
        void ensureReel(context, reel.code).then(ok => {
          setSending(false);
          if (!ok) { say("Couldn't open the reel on Instagram."); return; }
          onClose();
          showWebsite(returnTo.id, returnTo.params, context);
        });
      }}>
        <span className="rl-share-icon"><Icon name="send" /></span>
        <span>{sending ? "Opening…" : "Send in Instagram"}</span>
      </button>
    </div>
  </BottomSheet>;
}
