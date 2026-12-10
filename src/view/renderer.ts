import type { Genesis } from "@nirvanacp/sdk";
import type { Router } from "@nirvanacp/sdk/router";
import type { AppData } from "../data/index.ts";

/**
 * The renderer seam. A UI reads the applet only through `data` (the data layer's stores) and
 * `router` (which screen shows, and navigation), so another renderer can replace the React one
 * without touching the page module or the data layer.
 */
export interface RendererInput {
  genesis: Genesis;
  router: Router;
  data: AppData;
}

/** Draws the UI into `root` and calls `genesis.ready()` after its first frame; the returned function removes it. */
export type Renderer = (root: HTMLElement, input: RendererInput) => () => void;
