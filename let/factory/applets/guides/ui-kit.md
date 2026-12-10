# UI kit

The `create` templates start with plain text notices and a few color tokens. A native-feeling applet needs more before its first screen: motion tokens, skeletons that shimmer, a screen stack that animates screen changes, toasts with Undo, a delayed progress bar, buttons that stay busy long enough to be seen, a website cue and pull to refresh. This guide gives that foundation as code to copy into `src/`. The code is React with the router helper and is the shape the bundled applets were verified with on a device; with another framework, port the same behavior ([frameworks](frameworks.md)).

Copy the foundation before writing the first screen, then change the tokens to the product's look. Keep the behavior: each piece implements a rule from [native feel](native-feel.md), [motion](motion.md), [presentation](presentation.md) or [defaults](defaults.md), and a replacement must keep the same behavior. An existing applet that already has equivalents keeps its own; add only the missing pieces.

| File | Contents |
| --- | --- |
| [`src/theme.css`](#theme) | Color, layout and motion tokens in light and dark, base element styles, and the classes the components use |
| [`src/ui/feedback.tsx`](#feedback) | `ToastProvider`, `useToast`, `ToastRegion`, `ProgressBar`, `useBusy` and `RetryButton` |
| [`src/ui/states.tsx`](#states) | `Skeleton` shapes, `useSawLoading`, `Notice`, `LoadError` and `WebsiteCue` |
| [`src/ui/pull.tsx`](#pull-to-refresh) | `usePullToRefresh` and `PullIndicator` |
| [`src/app.tsx`](#wiring) | The shell that wires the screen stack, the tabs and the toast region |

Screen motion is not copied: `ScreenStack` and `SheetHost` from `@nirvanacp/sdk/react` keep the screens under the front one mounted and animate push, pop, tabs, sheets, drawers, modals and viewers ([motion](motion.md#the-screen-stack)).

## Theme

Replace the color values with the product's palette and keep the token names, so every component and screen uses them. Every color has a dark value; the applet follows the system theme unless the product has its own setting, which sets `data-theme` on `html`.

```css
:root {
  color-scheme: light dark;
  /* Color: the product's palette */
  --canvas: #ffffff;        /* the page behind every screen */
  --surface: #f4f5f7;       /* cards, inputs, inline errors */
  --ink: #111418;           /* primary text */
  --ink-2: #5b6570;         /* secondary text */
  --ink-3: #8a939c;         /* tertiary text, icons at rest */
  --line: #e3e6ea;          /* separators and borders */
  --accent: #1a73e8;        /* the brand color; also shell.accent in applet.json */
  --on-accent: #ffffff;
  --danger: #c5221f;
  --press: rgba(0, 0, 0, .08);      /* the pressed state layer */
  --skeleton: #eceef1;              /* placeholder shapes: neutral, never the accent */
  --shimmer: rgba(255, 255, 255, .7);
  --toast: #1f2328;
  --on-toast: #ffffff;
  --shadow: 0 6px 24px rgba(0, 0, 0, .18);
  /* Layout */
  --edge: 16px;             /* screen side padding */
  --radius: 12px;
  --menu-corner: 60px;      /* the shell's 44 dp menu button, 8 dp from the edge, plus a gap */
  /* Motion */
  --ease-out: cubic-bezier(.2, 0, 0, 1);         /* entrances: fast start, gentle stop */
  --ease-in: cubic-bezier(.3, 0, .8, .15);       /* exits: leave quickly */
  --ease-spring: cubic-bezier(.34, 1.4, .64, 1); /* small pops: badges, checks, stars */
  --dur-short: .15s;        /* pressed states, color changes */
  --dur-medium: .25s;       /* popovers, toasts, crossfades */
  --dur-long: .35s;         /* sheets, the drawer */
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --canvas: #101214; --surface: #1b1e22; --ink: #eef0f2; --ink-2: #a9b1ba; --ink-3: #7c858e; --line: #2a2e33;
    --accent: #8ab4f8; --on-accent: #101214; --danger: #f28b82;
    --press: rgba(255, 255, 255, .1); --skeleton: #22262a; --shimmer: rgba(255, 255, 255, .08);
    --toast: #e8eaed; --on-toast: #101214; --shadow: 0 6px 24px rgba(0, 0, 0, .5);
  }
}
:root[data-theme="dark"] {
  --canvas: #101214; --surface: #1b1e22; --ink: #eef0f2; --ink-2: #a9b1ba; --ink-3: #7c858e; --line: #2a2e33;
  --accent: #8ab4f8; --on-accent: #101214; --danger: #f28b82;
  --press: rgba(255, 255, 255, .1); --skeleton: #22262a; --shimmer: rgba(255, 255, 255, .08);
  --toast: #e8eaed; --on-toast: #101214; --shadow: 0 6px 24px rgba(0, 0, 0, .5);
}

/* Base: explicit colors, no web tap flash, no double-tap zoom delay, no text selection on controls. */
html, body { margin: 0; height: 100%; background: var(--canvas); color: var(--ink); -webkit-text-size-adjust: 100%; }
body { font: 16px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; overscroll-behavior: none; }
#root { height: 100%; }
button, input, textarea, select { font: inherit; color: inherit; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
button { margin: 0; padding: 0; border: 0; background: none; cursor: pointer; }
button, .row, .tab { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
a, [role="button"], .row, .tab { -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
button:disabled { cursor: default; opacity: .5; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
img { display: block; max-width: 100%; height: auto; } /* width and height attributes reserve the box */

/* App frame: one content area that holds the screen stack, and the tab bar under it. */
.app { position: fixed; inset: 0; display: flex; flex-direction: column; }
.content { position: relative; flex: 1; min-height: 0; overflow: hidden; isolation: isolate; }
.screen { position: relative; flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding-bottom: calc(24px + env(safe-area-inset-bottom)); }
.menu-corner { float: right; width: 44px; height: 44px; }      /* first row of a screen without a header */
.top-bar { display: flex; align-items: center; gap: 4px; min-height: 56px; padding: 4px var(--menu-corner) 4px 4px; }
.top-bar h1 { flex: 1; margin: 0; font-size: 20px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Pressed states answer every tap at once. They change only transform and opacity: the press layer is a
   pseudo-element that fades in, so a tap never repaints the row or runs layout. */
.row, .icon-button { position: relative; }
.row::after, .icon-button::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: var(--press); opacity: 0; transition: opacity var(--dur-short); pointer-events: none; }
.row:active::after, .icon-button:active:not(:disabled)::after { opacity: 1; transition-duration: 0s; }
.row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; padding: 12px var(--edge); text-align: start; }
.button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 44px; padding: 0 18px; border-radius: 999px; font-weight: 600; transition: transform var(--dur-short) var(--ease-out); }
.button.primary { background: var(--accent); color: var(--on-accent); }
.button.secondary { background: var(--surface); }
.button:active:not(:disabled) { transform: scale(.97); }
.icon-button { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%; transition: transform var(--dur-short) var(--ease-out); }
.icon-button:active:not(:disabled) { transform: scale(.92); }
.icon-button svg, .website-cue { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.icon-button svg { width: 24px; height: 24px; }

/* Tabs */
.tabs { display: flex; flex: none; padding-bottom: env(safe-area-inset-bottom); border-top: 1px solid var(--line); background: var(--canvas); animation: rise var(--dur-medium) var(--ease-out); }
.tab { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 64px; font-size: 12px; color: var(--ink-2); }
.tab[aria-current="page"] { color: var(--ink); font-weight: 600; }

/* Skeletons fade in after a moment, so fast loads never flash, then shimmer.
   Only .sk paints and animates; shape classes set size only, so no selector can outrank the shimmer.
   The shine is a pseudo-element moved by transform, which the compositor runs without repainting. */
.skeleton { animation: fade .2s .12s both; }
.sk { position: relative; display: block; overflow: hidden; border-radius: 6px; background: var(--skeleton); }
.sk::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, var(--shimmer), transparent); transform: translateX(-100%); animation: shimmer 1.4s linear infinite; }
.sk-line { height: 12px; }
.sk-title { height: 20px; border-radius: 8px; }
.sk-avatar { flex: none; width: 40px; height: 40px; border-radius: 50%; }
.sk-media { aspect-ratio: 16 / 9; border-radius: var(--radius); }
.skeleton-row { display: flex; gap: 12px; padding: 12px var(--edge); }
.skeleton-row > div { flex: 1; display: flex; flex-direction: column; gap: 8px; }
.reveal { animation: fade .24s var(--ease-out); }                 /* content replacing a skeleton */

/* A thin bar under the header for work on content already shown; appears only after 250 ms. */
.progress-bar { position: relative; flex: none; height: 3px; margin-bottom: -3px; z-index: 2; overflow: hidden; opacity: 0; transition: opacity .2s; pointer-events: none; }
.progress-bar.active { opacity: 1; transition-delay: .25s; }
.progress-bar.active::before { content: ""; position: absolute; inset: 0 auto 0 0; width: 40%; border-radius: 2px; background: var(--accent); animation: progress 1.2s var(--ease-out) infinite; }

/* Toasts slide up above the tab bar and slide away. */
.toast-region { position: absolute; left: 12px; right: 12px; bottom: calc(16px + env(safe-area-inset-bottom)); z-index: 40; display: flex; justify-content: center; pointer-events: none; }
.app.has-tabs .toast-region { bottom: calc(80px + env(safe-area-inset-bottom)); }
.toast { pointer-events: auto; display: flex; align-items: center; gap: 4px; width: 100%; max-width: 520px; min-height: 52px; padding: 4px 4px 4px 16px; border-radius: 16px; background: var(--toast); color: var(--on-toast); box-shadow: var(--shadow); animation: toast-in var(--dur-medium) var(--ease-out); }
.toast > span { flex: 1; }
.toast button { min-height: 48px; padding: 0 12px; color: inherit; font-weight: 700; }
.toast.leaving { animation: toast-out .18s var(--ease-in) forwards; }

/* Notices and errors */
.notice { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px var(--edge); text-align: center; }
.notice h2 { margin: 0; font-size: 18px; }
.notice p { margin: 0; color: var(--ink-2); }
.row-buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 8px; }
.inline-error { margin: 8px var(--edge); padding: 10px 12px; border-radius: var(--radius); background: var(--surface); color: var(--ink-2); font-size: 14px; }
.website-cue { width: 16px; height: 16px; flex: none; vertical-align: -3px; }

/* Pull to refresh: a disc that follows the finger, turns with the pull and spins while loading. */
.pull-indicator { position: absolute; top: -44px; left: 50%; z-index: 3; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--canvas); color: var(--ink-3); box-shadow: 0 2px 8px rgba(0, 0, 0, .18); pointer-events: none; }
.pull-indicator.armed, .pull-indicator.active { color: var(--accent); }
.pull-indicator.active { transition: transform .25s var(--ease-out); }
.pull-indicator span { display: block; width: 22px; height: 22px; transform: rotate(var(--turn, 0deg)); }
.pull-indicator.active span { animation: spin .8s linear infinite; }
.pull-indicator svg { display: block; width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; }

@keyframes fade { from { opacity: 0; } }
@keyframes rise { from { transform: translateY(100%); } }
@keyframes shimmer { to { transform: translateX(100%); } }
@keyframes progress { from { transform: translateX(-100%); } to { transform: translateX(250%); } }
@keyframes spin { from { transform: rotate(var(--turn, 0deg)); } to { transform: rotate(calc(var(--turn, 0deg) + 360deg)); } }
@keyframes toast-in { from { opacity: 0; transform: translateY(24px) scale(.96); } }
@keyframes toast-out { to { opacity: 0; transform: translateY(16px) scale(.96); } }

/* Reduced motion: every state still shows, nothing moves. Pseudo-elements animate too, so cover them. */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0s !important; animation-iteration-count: 1 !important; transition-duration: 0s !important; scroll-behavior: auto !important; }
  .progress-bar.active::before { width: 100%; opacity: .5; animation: none !important; }
}
```

Reduced motion sets durations to zero instead of `animation: none`, so an animation with `forwards` or `both` still lands on its end state and `animationend` still fires. `ScreenStack` reads the setting itself, because the Web Animations API ignores CSS.

Every image in a screen carries its `width` and `height` (the website's values, or the slot's size), `loading="lazy"` and `decoding="async"`, so the box is reserved before the file arrives and decoding stays off the main thread: `<img src={item.image} width={64} height={64} loading="lazy" decoding="async" alt="" />`. An image in the first screenful may drop `loading="lazy"`.

`ScreenStack` owns screen motion, so an applet built on it leaves the router's `viewTransitions` option off. An applet without React can pass `viewTransitions: true` for a short cross-fade instead.

## Feedback

Toasts carry the outcome of an action and its Undo. `useBusy` keeps a control in its ongoing state from the tap until the work settles, and for at least 800 ms, so a fast failure still shows that the tap did something. `RetryButton` does the same for `reload()`, which returns nothing: it stays busy until the error changes or 4 seconds pass. While busy, the control is disabled, which also stops a second tap from sending a second write.

```tsx
// src/ui/feedback.tsx
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export interface Toast { id: number; text: string; action?: { label: string; run(): unknown } }
interface Toasts { toast: Toast | null; show(toast: Omit<Toast, "id">): void; clear(): void }
const ToastContext = createContext<Toasts | null>(null);
let nextToast = 1;

/** One toast at a time; a new one replaces the old. A toast with an action stays longer. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef(0);
  const clear = useCallback(() => { window.clearTimeout(timer.current); setToast(null); }, []);
  const show = useCallback((next: Omit<Toast, "id">) => {
    window.clearTimeout(timer.current);
    const shown = { ...next, id: nextToast++ };
    setToast(shown);
    timer.current = window.setTimeout(() => setToast(current => current?.id === shown.id ? null : current), next.action ? 6000 : 4000);
  }, []);
  const value = useMemo(() => ({ toast, show, clear }), [toast, show, clear]);
  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToast(): Toasts {
  const toasts = useContext(ToastContext);
  if (!toasts) throw new Error("useToast needs a ToastProvider");
  return toasts;
}

/** Keeps the toast mounted for its exit. A failed action says so instead of disappearing. */
export function ToastRegion() {
  const { toast, show, clear } = useToast();
  const [shown, setShown] = useState<{ toast: Toast; leaving: boolean } | null>(null);
  useEffect(() => {
    if (toast) { setShown({ toast, leaving: false }); return; }
    setShown(current => current && { ...current, leaving: true });
    const timer = window.setTimeout(() => setShown(current => current?.leaving ? null : current), 180);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const run = (action: NonNullable<Toast["action"]>) => {
    clear();
    const fail = () => show({ text: `Couldn't ${action.label.toLowerCase()}. Try again.` });
    try { Promise.resolve(action.run()).catch(fail); } catch { fail(); }
  };
  const current = shown?.toast;
  return <div className="toast-region" role="status" aria-live="polite">
    {current && <div className={`toast${shown.leaving ? " leaving" : ""}`} key={current.id}>
      <span>{current.text}</span>
      {current.action && <button type="button" disabled={shown.leaving} onClick={() => run(current.action!)}>{current.action.label}</button>}
    </div>}
  </div>;
}

/** Work on content the screen already shows: reloads, stale refreshes, commands. */
export function ProgressBar({ active, label = "Loading" }: { active: boolean; label?: string }) {
  return <div className={`progress-bar${active ? " active" : ""}`} role="progressbar" aria-label={label} aria-hidden={!active} aria-busy={active} />;
}

export const MIN_BUSY_MS = 800;
export const MAX_BUSY_MS = 4000;

/** `[busy, run]`: `run(work)` shows busy from the tap until the work settles, for at least MIN_BUSY_MS. */
export function useBusy(): [boolean, (work: () => unknown) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (work: () => unknown) => {
    if (running.current) return;                       // a second tap never sends a second write
    running.current = true;
    const started = Date.now();
    setBusy(true);
    try { await work(); } finally {
      window.setTimeout(() => { running.current = false; setBusy(false); }, Math.max(0, started + MIN_BUSY_MS - Date.now()));
    }
  }, []);
  return [busy, run];
}

/** Retry for `reload()`, which resolves nothing: busy until `error` changes (at least MIN_BUSY_MS) or MAX_BUSY_MS. */
export function RetryButton({ error, onRetry, label = "Try again" }: { error: unknown; onRetry(): void; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [answered, setAnswered] = useState(false);
  const tapped = useRef(0);
  useEffect(() => setAnswered(true), [error]);
  useEffect(() => {
    if (!busy) return;
    const wait = answered ? Math.max(0, tapped.current + MIN_BUSY_MS - Date.now()) : MAX_BUSY_MS;
    const timer = window.setTimeout(() => setBusy(false), wait);
    return () => window.clearTimeout(timer);
  }, [busy, answered]);
  const retry = () => { tapped.current = Date.now(); setAnswered(false); setBusy(true); onRetry(); };
  return <button type="button" className="button secondary" disabled={busy} aria-busy={busy} onClick={retry}>
    {busy ? "Trying again…" : label}
  </button>;
}
```

Use them like this:

```tsx
const { show } = useToast();
const [saving, run] = useBusy();
const archive = useCommand("archive");
const unarchive = useCommand("unarchive");

<button type="button" className="button primary" disabled={saving} aria-busy={saving}
  onClick={() => run(async () => {
    const result = await archive({ id });
    if (result.outcome === "observed") show({ text: "Archived", action: { label: "Undo", run: () => unarchive({ id }) } });
    else if (result.outcome === "unknown") show({ text: "Not sure it was archived. Check on the website." });
    else show({ text: result.message ?? "Couldn't archive." });
  })}>{saving ? "Archiving…" : "Archive"}</button>
```

Choose the message from the [input outcomes](interactions.md); never show a success for `unknown`.

## States

A skeleton is drawn per screen, shaped like that screen's content, from the `.sk` shapes. The `Skeleton` below is a starting point for list screens; detail, profile, grid and search screens each get their own shape. Never reuse a list skeleton for a grid.

```tsx
// src/ui/states.tsx
import { useRef, type ReactNode } from "react";
import { useRouter } from "@nirvanacp/sdk/react";
import type { ErrorBody } from "@nirvanacp/sdk";
import { RetryButton } from "./feedback";

/** A list placeholder: avatar and text rows. Build other shapes from the same .sk classes. */
export function Skeleton({ label, rows = 7, avatar = true }: { label: string; rows?: number; avatar?: boolean }) {
  return <div className="skeleton" role="status" aria-busy="true" aria-label={label}>
    {Array.from({ length: rows }, (_, index) => <div key={index} className="skeleton-row" aria-hidden="true">
      {avatar && <span className="sk sk-avatar" />}
      <div><span className="sk sk-line" style={{ width: "40%" }} /><span className="sk sk-line" /><span className="sk sk-line" style={{ width: index % 3 === 2 ? "55%" : "75%" }} /></div>
    </div>)}
  </div>;
}

/** True once a loading state was shown, so the content that replaces it fades in; cached content does not. */
export function useSawLoading(loading: boolean): boolean {
  const saw = useRef(loading);
  if (loading) saw.current = true;
  return saw.current;
}

export function Notice({ title, children, role }: { title: string; children?: ReactNode; role?: "alert" | "status" }) {
  return <section className="notice" role={role}><h2>{title}</h2>{children}</section>;
}

/** The external-arrow cue on every control that shows the website. */
export function WebsiteCue() {
  return <svg className="website-cue" viewBox="0 0 24 24" role="img" aria-label="opens website"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></svg>;
}

/** A failed load with nothing to show: the reason, Retry, and the website. */
export function LoadError({ error, site }: { error: ErrorBody | null | undefined; site: string }) {
  const { reload, viewWebsite } = useRouter();
  const message = error?.code === "NOT_READY" || error?.code === "DEADLINE" ? `${site} did not answer in time.`
    : error?.message || "This page could not be read.";
  return <Notice title={`Couldn't load ${site}`} role="alert">
    <p>{message}</p>
    <div className="row-buttons">
      <RetryButton error={error} onRetry={() => reload()} />
      <button type="button" className="button secondary" onClick={() => viewWebsite()}>View website <WebsiteCue /></button>
    </div>
  </Notice>;
}
```

## Pull to refresh

`reload()` returns nothing, so the hook watches the route: it spins until the page has gone to loading and come back, with a 10 second limit.

```tsx
// src/ui/pull.tsx
import { useEffect, useRef, useState, type CSSProperties, type TouchEvent } from "react";
import { useRouter } from "@nirvanacp/sdk/react";

const PULL_TRIGGER = 72; // px of indicator travel that arms a refresh
const PULL_MAX = 112;

export interface PullState {
  pull: number; active: boolean;
  handlers: { onTouchStart(event: TouchEvent<HTMLElement>): void; onTouchMove(event: TouchEvent<HTMLElement>): void; onTouchEnd(): void; onTouchCancel(): void };
}

/** Spread `handlers` on the screen's scroller. `loading` is `status.status === "loading" || status.stale`. */
export function usePullToRefresh(loading: boolean, contextId?: string): PullState {
  const { reload } = useRouter();
  const [pull, setPull] = useState(0);
  const [active, setActive] = useState(false);
  const origin = useRef<number | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!active) return;
    if (loading) started.current = true;
    else if (started.current) { setActive(false); return; }
    const limit = window.setTimeout(() => setActive(false), 10000);
    return () => window.clearTimeout(limit);
  }, [active, loading]);

  const run = () => { if (active) return; setActive(true); started.current = false; reload(contextId); };
  const reset = () => { origin.current = null; setPull(0); };
  return {
    pull, active,
    handlers: {
      onTouchStart: event => { origin.current = event.currentTarget.scrollTop <= 0 && !active ? event.touches[0]!.clientY : null; },
      onTouchMove: event => {
        if (origin.current === null) return;
        const dy = event.touches[0]!.clientY - origin.current;
        if (dy <= 0 || event.currentTarget.scrollTop > 0) { reset(); return; }
        setPull(Math.min(PULL_MAX, dy * 0.5));
      },
      onTouchEnd: () => { if (origin.current !== null && pull >= PULL_TRIGGER) run(); reset(); },
      onTouchCancel: reset,
    },
  };
}

export function PullIndicator({ state }: { state: PullState }) {
  const { pull, active } = state;
  if (!pull && !active) return null;
  const turn = Math.min(1, pull / PULL_TRIGGER);
  return <div className={`pull-indicator${active ? " active" : ""}${pull >= PULL_TRIGGER ? " armed" : ""}`} aria-hidden="true"
    style={{ transform: `translate(-50%, ${active ? 56 : pull}px)`, opacity: active ? 1 : turn }}>
    <span style={{ "--turn": `${(active ? 1 : turn) * 270}deg` } as CSSProperties}>
      <svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 0-2.3 5.7M20 5v7h-7" /></svg>
    </span>
  </div>;
}
```

Keep a labeled Refresh control as well, for people who do not pull ([defaults](defaults.md)).

## Wiring

The shell renders the screen stack, the tab bar on tab roots and the toast region. The stack gives each history entry its own screen element and keeps the few under the front one mounted, so Back returns to a screen with its state. Screens presented as sheets, drawers or modals render inside a `SheetHost`, over the screen under them ([motion](motion.md#sheets-drawers-and-modals)).

```tsx
// src/app.tsx
import type { ComponentType } from "react";
import { ScreenStack, useRouterActions, useScreen, type ScreenPresentation, type StackChange, type StackMotion } from "@nirvanacp/sdk/react";
import { ToastProvider, ToastRegion } from "./ui/feedback";
import { FeedScreen } from "./screens/feed";
import { ItemScreen } from "./screens/item";
import { SavedScreen } from "./screens/saved";
import { ShareScreen } from "./screens/share";

const SCREENS: Record<string, ComponentType> = { feed: FeedScreen, item: ItemScreen, saved: SavedScreen, share: ShareScreen };
const PRESENTATIONS: Record<string, ScreenPresentation> = { share: "sheet" };
const TAB_ROOTS = new Set(["feed", "saved"]); // the screens the tab bar opens
// A change between two tab roots is a tab switch: it fades through instead of sliding.
const tabFade = ({ from, to }: StackChange): StackMotion | undefined =>
  from && TAB_ROOTS.has(from.id) && TAB_ROOTS.has(to.id) ? "fade" : undefined;

export function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}

function Shell() {
  // The shell re-renders only when the screen changes, not on every page status.
  const screen = useScreen();
  const { select, navigate } = useRouterActions();
  const tab = !!screen && TAB_ROOTS.has(screen.id);

  return <div className={`app${tab ? " has-tabs" : ""}`}>
    <main className="content">
      <ScreenStack screens={SCREENS} presentations={PRESENTATIONS} motion={tabFade} />
    </main>
    {tab && <nav className="tabs" aria-label="Sections">
      <button type="button" className="tab" aria-current={screen!.id === "feed" ? "page" : undefined} onClick={() => select("primary")}>Feed</button>
      <button type="button" className="tab" aria-current={screen!.id === "saved" ? "page" : undefined} onClick={() => navigate({ screen: "saved", mode: "root" })}>Saved</button>
    </nav>}
    <ToastRegion />
  </div>;
}
```

A screen renders its states in a fixed order: error with nothing to show, a confirmed empty page, the skeleton, then the content with its refreshing state.

```tsx
// src/screens/feed.tsx
import { memo } from "react";
import { ScrollMemory, useRouter, useStore } from "@nirvanacp/sdk/react";
import type { Post } from "../shared/types";
import { useData } from "../ui/data";
import { ProgressBar } from "../ui/feedback";
import { LoadError, Notice, Skeleton, useSawLoading } from "../ui/states";
import { PullIndicator, usePullToRefresh } from "../ui/pull";

const PostRow = memo(function PostRow({ post, open }: { post: Post; open: (url: string) => void }) {
  // Open the detail from its URL: the router shows the item screen and its skeleton at once.
  return <li><button type="button" className="row" onClick={() => open(post.url)}>{post.title}</button></li>;
});

export function FeedScreen() {
  const { status, navigate, reload } = useRouter();
  const page = status();
  const posts = useStore(useData().posts);
  const refreshing = page.status === "loading" || posts.status === "stale";
  const pull = usePullToRefresh(refreshing);
  const none = posts.items.length === 0;
  const fadeIn = useSawLoading(none);
  const open = (url: string) => navigate({ url });

  if (none) {
    if (posts.status === "error") return <LoadError error={posts.error} site="Example" />;
    if (posts.status === "ready") return <Notice title="No posts yet">
      <button type="button" className="button secondary" onClick={() => reload()}>Refresh</button>
    </Notice>;
    return <Skeleton label="Loading posts" />;
  }
  return <>
    <ProgressBar active={refreshing} />
    <ScrollMemory className="screen" aria-busy={refreshing} {...pull.handlers}>
      <PullIndicator state={pull} />
      <span className="menu-corner" aria-hidden="true" />
      {page.status === "error" && <p className="inline-error" role="alert">Couldn't refresh. Showing the last copy.</p>}
      <ul className={fadeIn ? "reveal" : undefined}>
        {posts.items.map((post, i) => <PostRow key={posts.keys[i]} post={post} open={open} />)}
      </ul>
    </ScrollMemory>
  </>;
}
```

`Post` is the feed's record type in `src/shared/types.ts`, with a `url` the normalizer validated, and `posts` is a feed store of the [data layer](patterns.md#the-data-layer). The feed store keeps the last posts while the next page loads, so a reload never blanks the list. Opening a row stays enabled on a stale copy, because it only navigates; a write control stays enabled too, because the write targets the post itself, not the page on screen ([interactions](interactions.md#writes)).
