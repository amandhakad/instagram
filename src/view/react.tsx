import { installMusic } from "../music/install";
import { boot } from "../data/metrics.ts";
import { useLayoutEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { HackletProvider } from "hacklet/sdk/react";
import type { Hacklet } from "hacklet/sdk";
import { App } from "../app";
import { DataContext } from "../ui/data";
import type { Renderer } from "./renderer";

/** Tells Hacklet the applet drew its first frame, so it can show it. */
function Ready({ hacklet, children }: { hacklet: Hacklet; children: ReactNode }) {
  useLayoutEffect(() => {
    boot("shell");
    hacklet.ready();
    boot("ready");
  }, [hacklet]);
  return children;
}

/** The React renderer: the screens read the data layer through `DataContext` and the router through the SDK's provider. */
export const renderReact: Renderer = (container, { hacklet, router, data }) => {
  installMusic(hacklet, router);
  const root = createRoot(container);
  root.render(<HackletProvider hacklet={hacklet} router={router}>
    <DataContext.Provider value={data}>
      <Ready hacklet={hacklet}><App /></Ready>
    </DataContext.Provider>
  </HackletProvider>);
  return () => root.unmount();
};
