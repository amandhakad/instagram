import { useLayoutEffect, useState } from "react";
import { useRouterActions, useScreen, useScreenActive } from "hacklet/sdk/react";
import { CommentsSheet } from "../comments/sheet";
import { stepsBack } from "../reels/session";
import { useScreenPage } from "../screen";

/**
 * A post's comments (`/p/<code>/comments/`), as a sheet over the post (decision-0021): it opens at
 * half height, drags up to full, and Back, the backdrop or a drag down close it. The stack presents
 * the screen as a sheet; the sheet itself is the comments sheet the Reels use, in the theme's tone.
 */
export function CommentsScreen() {
  const { page, context, here } = useScreenPage("comments");
  const screen = useScreen();
  const active = useScreenActive();
  const { back } = useRouterActions();
  const code = screen?.params.code ?? (here ? page.params.code ?? null : null);
  const [open, setOpen] = useState(true);
  // The page went to the comments for the Reels' sheet; Back after closing a pager steps past it.
  const [leaving, setLeaving] = useState(false);
  useLayoutEffect(() => {
    if (!active || !stepsBack(context)) return;
    setLeaving(true);
    back();
  }, [active, back, context]);
  if (!code || leaving) return null;
  return <CommentsSheet code={code} context={context} open={open && active} tone="theme"
    onClose={() => setOpen(false)} onClosed={() => { if (!open) back(); }} />;
}
