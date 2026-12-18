export const checkpointPath = (path: string) =>
  /^\/(?:challenge|checkpoint|accounts\/(?:suspended|challenge|checkpoint))(?:\/|$)/i.test(path);

export function challenged(doc: Document) {
  if (checkpointPath(doc.location.pathname)) return true;
  return [...doc.querySelectorAll('h1, h2, [role="heading"], [role="dialog"], [role="alertdialog"]')]
    .some(node => /^(?:confirm you['’]re human\b|confirm your identity\b|we suspended your account\b)/i.test(node.textContent?.trim() ?? ""));
}
