import { useLayoutEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { HackletProvider } from "@nirvanacp/sdk/react";
import type { Hacklet } from "@nirvanacp/sdk";
import { App } from "../app";
import { DataContext } from "../ui/data";
import type { Renderer } from "./renderer";

/** Tells Hacklet the applet drew its first frame, so it can show it. */
function Ready({ hacklet, children }: { hacklet: Hacklet; children: ReactNode }) {
  useLayoutEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => hacklet.ready()));
  }, [hacklet]);
  return children;
}

/** The React renderer: the screens read the data layer through `DataContext` and the router through the SDK's provider. */
export const renderReact: Renderer = (container, { hacklet, router, data }) => {
  const root = createRoot(container);
  root.render(<HackletProvider hacklet={hacklet} router={router}>
    <DataContext.Provider value={data}>
      <Ready hacklet={hacklet}><App /></Ready>
    </DataContext.Provider>
  </HackletProvider>);
  return () => root.unmount();
};
