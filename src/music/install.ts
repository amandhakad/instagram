/**
 * The music feature's wiring (decision-0017): one `MusicData` per connection, found from any
 * component through `useMusic()`, and the way a service's website is shown and left.
 *
 * Showing a service's website (to connect, or to open a playlist) makes its context the active one,
 * which clears the overlay screens. The screen in front is remembered, and once the service's
 * website is no longer shown (Done, or Back) the applet returns to it; the sheet's state lives in
 * `MusicData`, so the sheet is open again as it was.
 */
import { useHacklet } from "hacklet/sdk/react";
import type { Hacklet } from "hacklet/sdk";
import type { Router } from "hacklet/sdk/router";
import { createMusicData, type MusicData } from "../data/music.ts";
import { MUSIC_CONTEXT_IDS, SERVICES, type ServiceId } from "../shared/music.ts";

interface Installed {
  data: MusicData;
  router: Router;
  /** Where the applet was before a service's website showed. */
  back: { context: string; overlay: { id: string; params: Record<string, string> } | null } | null;
}

const installed = new WeakMap<Hacklet, Installed>();

const isMusicContext = (id: string | null | undefined) => !!id && MUSIC_CONTEXT_IDS.includes(id);

/** Creates the music data and the return from a service's website. Call once, after the router. */
export function installMusic(hacklet: Hacklet, router: Router) {
  let data: MusicData | undefined;
  const entry: Installed = {
    get data() { return data ??= createMusicData(hacklet); },
    router, back: null,
  };
  installed.set(hacklet, entry);
  // A music context is active only while its website shows; once it does not, go back.
  let returning = false;
  const unsubscribe = router.subscribe(() => {
    const active = router.state.active;
    if (returning || !isMusicContext(active) || router.presentation(active) === "website") return;
    returning = true;
    // After the router's own Done handling, which runs in the same task.
    setTimeout(() => {
      returning = false;
      const to = entry.back;
      entry.back = null;
      if (!isMusicContext(router.state.active) || router.presentation(router.state.active) === "website") return;
      router.select(to?.context ?? "primary");
      if (to?.overlay) router.navigate({ screen: to.overlay.id, params: to.overlay.params });
      data?.setConnecting(null);
    }, 0);
  });
  hacklet.onRetired(() => {
    unsubscribe();
    data?.dispose();
    installed.delete(hacklet);
  });
}

function entryOf(hacklet: Hacklet): Installed {
  const entry = installed.get(hacklet);
  if (!entry) throw new Error("installMusic was not called");
  return entry;
}

/** The music data, for components. */
export function useMusic(): MusicData {
  return entryOf(useHacklet()).data;
}

/**
 * Shows the service's website at `url` (its sign-in page by default) in its own context. The
 * person signs in on the site itself; the applet never sees the password. Done returns.
 */
export function showService(hacklet: Hacklet, service: ServiceId, url: string = SERVICES[service].signIn): void {
  const entry = entryOf(hacklet);
  const { router, data } = entry;
  const state = router.state;
  if (!isMusicContext(state.active)) {
    const top = state.overlay[state.overlay.length - 1];
    entry.back = { context: state.active, overlay: top ? { id: top.id, params: { ...top.params } } : null };
  }
  data.setConnecting(service);
  void hacklet.context(service).navigate(url).catch(() => hacklet.debug("music.show", { service, failed: true }));
  router.viewWebsite(service);
}

export { isMusicContext };
