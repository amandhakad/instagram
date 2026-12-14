import { useCallback } from "react";
import { useCommand, useHacklet, useRouterActions } from "hacklet/sdk/react";
import { ORIGIN, reelKey } from "../model.ts";

/** The context whose page plays the website's story viewer behind the native one. */
export const STORY_CONTEXT = "primary";

/** What a story link names: a user's story (with an item, from its own URL) or a highlight. */
export type StoryTarget = { user: string; item?: string } | { highlight: string };

const USER = /^[A-Za-z0-9._]{1,30}$/;

/** The story a website URL names, or null: `/stories/<user>/[<item>/]` or `/stories/highlights/<id>/`. */
export function storyTargetOf(url: string): StoryTarget | null {
  let path: string;
  try {
    const parsed = new URL(url, ORIGIN);
    if (parsed.origin !== ORIGIN) return null;
    path = parsed.pathname;
  } catch { return null; }
  const highlight = /^\/stories\/highlights\/(\d{1,30})\/?$/.exec(path);
  if (highlight) return { highlight: highlight[1]! };
  const story = /^\/stories\/([^/]+)\/(?:(\d{1,30})\/?)?$/.exec(path);
  if (!story || !USER.test(story[1]!) || story[1] === "highlights") return null;
  return story[2] ? { user: story[1]!, item: story[2] } : { user: story[1]! };
}

/** The reel key of a target, as the `stories.media` feed keys it. */
export const targetKey = (target: StoryTarget) => ("highlight" in target ? `highlight:${target.highlight}` : reelKey(target.user));

/** The website URL of a reel key (and item), which the context behind loads. */
export function storyUrl(key: string, user: string, item?: string): string {
  if (key.startsWith("highlight:")) return `${ORIGIN}/stories/highlights/${key.slice("highlight:".length)}/`;
  return `${ORIGIN}/stories/${encodeURIComponent(user)}/${item ? `${item}/` : ""}`;
}

/**
 * Opens the native story viewer (decision-0020). The viewer opens at once, grown from the tapped
 * ring; then, without waiting, the page behind shows the same story, by clicking its ring when it
 * shows it and by loading the story's own page when it does not. Instagram's answers to that page
 * fill the viewer, and Instagram counts the view there.
 *
 * `order` is the tray's order of reel keys, which a sideways swipe follows.
 */
export function useOpenStory() {
  const { navigate } = useRouterActions();
  const hacklet = useHacklet();
  const openStory = useCommand<{ user: string }>("openStory", STORY_CONTEXT);
  return useCallback((target: StoryTarget, order: readonly string[] = []) => {
    const key = targetKey(target);
    const user = "user" in target ? target.user : "";
    const context = hacklet.context(STORY_CONTEXT);
    const keys = order.includes(key) ? order : [key];
    navigate({
      screen: "story",
      params: { key, user, order: keys.slice(0, 40).join(","), from: String(context.state.index), ...("item" in target && target.item ? { item: target.item } : {}) },
    });
    const load = () => { void context.navigate(storyUrl(key, user, "item" in target ? target.item : undefined), { sameDocument: true }).catch(() => {}); };
    if ("user" in target && !target.item && new URL(context.state.url || ORIGIN).pathname === "/") {
      void openStory({ user: target.user }).then(result => { if ((result as { outcome?: string })?.outcome === "failed") load(); }, load);
    } else load();
  }, [hacklet, navigate, openStory]);
}
