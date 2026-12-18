import type { ComponentType } from "react";
import { useScreen } from "hacklet/sdk/react";
import { MUSIC_CONTEXT_IDS } from "../shared/music-contexts.ts";

/**
 * The screens with a guard: a music context's page matches Instagram's routes by path (its "/" is
 * Home's), but never shows an applet screen, so a screen of a music context draws nothing for the
 * moment before the applet returns (`installMusic`).
 */
export function guardMusic(screens: Record<string, ComponentType>): Record<string, ComponentType> {
  const out: Record<string, ComponentType> = {};
  for (const [id, Screen] of Object.entries(screens)) {
    const Guarded = () => (MUSIC_CONTEXT_IDS.includes(useScreen()?.context ?? "") ? null : <Screen />);
    Guarded.displayName = `Guarded(${Screen.displayName ?? Screen.name ?? id})`;
    out[id] = Guarded;
  }
  return out;
}
