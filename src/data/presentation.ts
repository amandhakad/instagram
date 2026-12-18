import { checkpoint } from "./checkpoint.ts";
import type { RouterOptions } from "hacklet/sdk/router";
import { MUSIC_CONTEXT_IDS } from "../shared/music-contexts.ts";

export const storyReturn = { pending: false };

/**
 * When the website shows instead of the applet, decided here and nowhere else: the person chose
 * View website (or the router sent them to sign in), the page needs an account it does not have,
 * or the URL has no applet screen, such as Reels, stories, settings or creating a post. A slow or
 * failed page never shows the website: the screen draws its own loading and error states.
 */
export const decide: NonNullable<RouterOptions["decide"]> = (context, route) => {
  // A music service's context (decision-0017) never has an applet screen: its website shows only
  // when the person asked for it (Connect, Open), and its pages match Instagram's routes by path alone.
  if (MUSIC_CONTEXT_IDS.includes(context.id)) return context.pin === "user" ? "website" : "custom";
  if (checkpoint.getSnapshot() === context.id && context.pin !== "user") return "custom";
  if (context.pin !== "none") return "website";
  if (context.url === null) return "custom";
  if (storyReturn.pending && context.id === "primary" && new URL(context.url).pathname.startsWith("/stories/")) return "custom";
  if (route === null || route.website) return "website";
  return context.page.status === "auth" ? "website" : "custom";
};
