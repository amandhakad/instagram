import type { CommandSteps } from "hacklet/sdk/page";
import { accountEvidence } from "../adapter/pages.ts";
import { ORIGIN, validUser } from "../model.ts";
import { cssPath } from "../page/reels.ts";

const control = 'button,[role="button"],[role="link"]';
const ownsProfile = (doc: Document, account: unknown) => typeof account === "string" && validUser(account) &&
  doc.location.pathname.toLowerCase().replace(/\/$/, "") === "/" + account &&
  typeof accountEvidence(doc) === "string" && String(accountEvidence(doc)).toLowerCase() === account;

// The two-account list still needs a live capture. Do not read form fields.
// Only an explicit switcher with avatar-labelled controls can identify a target.
export function readAccounts(doc: Document) {
  const dialogs = doc.querySelectorAll('[role="dialog"]');
  const dialog = dialogs.length === 1 ? dialogs[0] : null;
  const login = !!dialog?.querySelector('a[href*="/accounts/password/reset"],svg[aria-label="Instagram"]');
  const title = dialog?.getAttribute("aria-label") || dialog?.querySelector("h1,h2,[role=heading]")?.textContent?.trim();
  const list = !!title && /^switch accounts?$/i.test(title) && !login;
  const buttons = list ? [...dialog!.querySelectorAll(control)].filter(button => !button.closest("form")) : [];
  const rows = buttons.flatMap(button => {
    const images = button.querySelectorAll("img[alt]");
    const user = images.length === 1 ? /^([a-z0-9._]{1,30})'s profile picture$/i.exec(images[0].getAttribute("alt") ?? "")?.[1] : undefined;
    if (!validUser(user) || ![...button.querySelectorAll("span")].some(span => span.textContent?.trim() === user)) return [];
    return [{ user: user.toLowerCase(), button }];
  });
  const add = buttons.filter(button => /^(Add (Instagram )?account|Log into another account)$/i.test(button.textContent?.trim() ?? ""));
  return { rows, add, summary: { dialogs: dialogs.length, login, list, buttons: buttons.length, rows: rows.length, add: add.length } };
}

export function accountDialog(doc: Document, operation: string, args?: Record<string, unknown>) {
  if (doc.location.origin !== ORIGIN) return { status: "unverified" };
  if (operation === "read") {
    const { rows, summary } = readAccounts(doc);
    if (summary.login) return { names: [], summary };
    if (!ownsProfile(doc, args?.account)) return { status: "unverified" };
    return { names: rows.map(row => row.user), summary };
  }
  if (!ownsProfile(doc, args?.account)) return { status: "unverified" };
  const target = args?.target;
  const button = () => {
    const { rows, add, summary } = readAccounts(doc);
    if (operation === "open") {
      if (summary.dialogs) return null;
      const icons = doc.querySelectorAll(':is(header, main) svg[aria-label="Down chevron icon"]');
      return icons.length === 1 ? icons[0].closest(control) : null;
    }
    if (operation === "add") return add.length === 1 ? add[0] : null;
    if (!validUser(target) || target === args?.account) return null;
    const matches = rows.filter(row => row.user === target);
    return matches.length === 1 ? matches[0].button : null;
  };
  const element = button();
  if (!element) return { status: "missing" };
  return {
    steps: [{ op: "click", target: { css: cssPath(element), strict: true } }],
    guard: node => node === element && ownsProfile(doc, args?.account) && button() === node,
    until: now => operation === "open" ? !!now.querySelector('[role="dialog"]')
      : operation === "add" ? readAccounts(now).summary.login
      : String(accountEvidence(now)).toLowerCase() === target || readAccounts(now).summary.login,
    deadlineMs: 6000,
  } satisfies CommandSteps;
}
