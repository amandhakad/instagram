export const checkpointPath = (path: string) =>
  /^\/(?:challenge|checkpoint|accounts\/(?:suspended|challenge|checkpoint))(?:\/|$)/i.test(path);

export const CHECK_HEADINGS = 'h1, h2, [role="heading"]';
export const CHECK_DIALOGS = '[role="dialog"], [role="alertdialog"]';

export function challenged(doc: Document) {
  if (checkpointPath(doc.location.pathname)) return true;
  return [...doc.querySelectorAll(CHECK_HEADINGS + ", " + CHECK_DIALOGS)]
    .some(node => (!node.closest("article") || node.closest(CHECK_DIALOGS)) &&
      /^(?:confirm you['’]re human\b|confirm your identity\b|we suspended your account\b)/i.test(node.textContent?.trim() ?? ""));
}
