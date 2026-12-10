import { useLayoutEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { GenesisProvider } from "@nirvanacp/sdk/react";
import type { Genesis } from "@nirvanacp/sdk";
import { App } from "../app";
import { DataContext } from "../ui/data";
import type { Renderer } from "./renderer";

/** Tells Genesis the applet drew its first frame, so it can show it. */
function Ready({ genesis, children }: { genesis: Genesis; children: ReactNode }) {
  useLayoutEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => genesis.ready()));
  }, [genesis]);
  return children;
}

/** The React renderer: the screens read the data layer through `DataContext` and the router through the SDK's provider. */
export const renderReact: Renderer = (container, { genesis, router, data }) => {
  const root = createRoot(container);
  root.render(<GenesisProvider genesis={genesis} router={router}>
    <DataContext.Provider value={data}>
      <Ready genesis={genesis}><App /></Ready>
    </DataContext.Provider>
  </GenesisProvider>);
  return () => root.unmount();
};
