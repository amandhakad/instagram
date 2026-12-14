/**
 * The music services' page modules (decision-0017), chosen by the page's host. `src/page.ts`
 * declares their feeds and commands next to Instagram's; on any other page a music command reports
 * `not-found` and `start` does nothing.
 */
import type { CommandContext, PageRuntime } from "hacklet/sdk/page";
import { serviceOfUrl, type MusicReport } from "../../shared/music.ts";
import * as spotify from "./spotify.ts";
import * as ytmusic from "./ytmusic.ts";

const MODULES = { spotify, ytmusic } as const;

/** Whether the page is a music service's, where `startMusic` runs instead of Instagram's `start`. */
export const isMusicPage = (url: string) => serviceOfUrl(url) !== null;

export function startMusic(page: PageRuntime): void {
  const service = serviceOfUrl(page.location.href);
  if (service === "spotify") spotify.startSpotify(page);
  else if (service === "ytmusic") ytmusic.startYtmusic(page);
}

type Name = "openAdd" | "add" | "like" | "result" | "close";

const elsewhere = (args: unknown): MusicReport => ({ dryRun: (args as { dryRun?: unknown })?.dryRun === true, status: "not-found", reason: "not a music service's page" });

/** A music command run by the module of the page's service. */
export const musicCommand = (name: Name) => ({ document }: CommandContext, args: unknown): unknown => {
  const service = serviceOfUrl(document.location?.href);
  if (!service) return elsewhere(args);
  const module = MODULES[service];
  return (module[name] as (doc: Document, args: never) => unknown)(document, args as never);
};
