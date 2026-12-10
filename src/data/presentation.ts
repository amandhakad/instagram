import type { RouterOptions } from "@nirvanacp/sdk/router";

/**
 * When the website shows instead of the applet, decided here and nowhere else: the person chose
 * View website (or the router sent them to sign in), the page needs an account it does not have,
 * or the URL has no applet screen, such as Reels, stories, settings or creating a post. A slow or
 * failed page never shows the website: the screen draws its own loading and error states.
 */
export const decide: NonNullable<RouterOptions["decide"]> = (context, route) => {
  if (context.pin !== "none") return "website";
  if (context.url === null) return "custom";
  if (route === null || route.website) return "website";
  return context.page.status === "auth" ? "website" : "custom";
};
