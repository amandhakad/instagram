import { ORIGIN } from "../model.ts";

export interface RingDeps {
  /** The page's `openStory` command: clicks the ring when the page still shows it. */
  openStory(args: { user: string }): Promise<{ outcome: string }>;
  navigate(to: { url: string; context: string }): void;
  viewWebsite(context: string): void;
}

/**
 * Opens a story ring in Instagram's own viewer: by clicking the page's ring, or, when the page
 * no longer shows it, by opening the story's own page. False when neither could start.
 */
export async function openRing(deps: RingDeps, user: string, context: string): Promise<boolean> {
  try {
    const result = await deps.openStory({ user });
    if (result.outcome !== "failed") {
      deps.viewWebsite(context);
      return true;
    }
  } catch { /* the story's page, below */ }
  try {
    deps.navigate({ url: `${ORIGIN}/stories/${encodeURIComponent(user)}/`, context });
    deps.viewWebsite(context);
    return true;
  } catch {
    return false;
  }
}
