/**
 * The pager's sheets (decision-0021): the long press's options (speed, auto scroll, captions, full
 * screen) and Share. Both are the music feature's bottom sheet in its dark tone.
 *
 * Share copies the link or opens Android's share sheet. Sending to someone in Instagram's direct
 * messages is the website's own flow: the website is shown at the reel, and the pager opens again
 * once it is left. The applet reads no inbox for it and sends nothing itself.
 */
import { LinkActions } from "../sheets/share";
import { WebsiteOptions } from "../sheets/more";
import { useReelWrite } from "./data";
import { reviewWebsite } from "../navigation";
import { useHacklet } from "hacklet/sdk/react";
import type { Hacklet } from "hacklet/sdk";
import { BottomSheet } from "../music/bottom-sheet.tsx";
import { Icon } from "../components/ui.tsx";
import { putDocument } from "../alerts/put.ts";
import type { ReelView } from "../shared/reels.ts";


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

export function MoreSheet({ reel, context, confirm, open, onClose, rate, onRate, autoScroll, onAutoScroll, captions, onCaptions, onFullscreen }: {
  open: boolean;
  onClose: () => void;
  reel: ReelView;
  context: string;
  confirm(user: string, run: () => void): void;
  rate: number;
  onRate: (rate: number) => void;
  autoScroll: boolean;
  onAutoScroll: (on: boolean) => void;
  /** Whether captions show; null when the reel has none. */
  captions: boolean | null;
  onCaptions: (on: boolean) => void;
  onFullscreen(): void;
}) {
  const hacklet = useHacklet();
  const save = useReelWrite("save", reel.code, reel.id, reel.saved, reel.code, context);
  const follow = useReelWrite("follow", reel.user.toLowerCase(), null, !!reel.following, reel.code, context);
  const fullscreen = () => {
    onClose();
    onFullscreen();
  };
  return <BottomSheet open={open} onClose={onClose} label="Reel options" tone="dark" low={0.72} high={0.92} className="rl-sheet">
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
      <button type="button" className="rl-option" onClick={() => { onClose(); save.set(!save.shown); }}>{save.shown ? "Unsave" : "Save"}</button>
      {follow.shown && <button type="button" className="rl-option danger" onClick={() => confirm(reel.user, () => follow.set(false))}>Unfollow</button>}
      <button type="button" className="rl-option" onClick={() => { onClose(); reviewWebsite(reel.url, context); }}>Go to post <Icon name="external" /></button>
      <WebsiteOptions post={reel} context={context} close={onClose} />
    </div>
    <LinkActions url={reel.url} context={context} close={onClose} />
  </BottomSheet>;
}

// ---- Share ----------------------------------------------------------------------------------------

export function ShareSheet({ reel, open, onClose, context }: {
  reel: ReelView; open: boolean; onClose(): void; context: string;
}) {
  return <BottomSheet open={open} onClose={onClose} label="Share" tone="dark" low={0.42} high={0.6} className="rl-sheet"
    header={<h2 className="rl-sheet-title">Share</h2>}>
    <LinkActions url={reel.url} context={context} close={onClose} />
  </BottomSheet>;
}
