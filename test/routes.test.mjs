// The route table's account rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROUTES } from "../src/routes.ts";

test("Home asks for no account, so Done on the sign-in page returns to it", () => {
  const home = ROUTES.find(route => route.id === "home");
  assert.equal(home.requiresAccount, undefined);
  // The account's own pages still send a signed-out person to sign in.
  for (const id of ["activity", "inbox", "thread", "profile"]) assert.equal(ROUTES.find(route => route.id === id).requiresAccount, true, id);
});

test("the tab bar marks the tab of the page the primary context shows", async () => {
  const { primaryTabOf } = await import("../src/routes.ts");
  assert.equal(primaryTabOf("/", "me"), "home");
  assert.equal(primaryTabOf("/Me/", "me"), "profile");
  // The website view's own tab bar took the primary context to the inbox: Messages, not Home.
  assert.equal(primaryTabOf("/direct/inbox/", "me"), "messages");
  assert.equal(primaryTabOf("/explore/", "me"), "search");
  assert.equal(primaryTabOf("/reels/", "me"), "reels");
  assert.equal(primaryTabOf("/p/abc/", "me"), null);
  assert.equal(primaryTabOf("/someone/", null), null);
});

test("an empty Favorites or Following page counts as empty, a loading one does not", async () => {
  const { parseHTML } = await import("linkedom");
  const { emptyVariant } = await import("../src/adapter/pages.ts");
  const docAt = (search, body) => {
    const { document } = parseHTML(`<html><body><main>${body}</main></body></html>`);
    Object.defineProperty(document, "location", { value: { search, pathname: "/" } });
    return document;
  };
  const empty = docAt("?variant=favorites", "<h3><span>Choose the accounts you can't miss out on</span></h3>");
  assert.equal(emptyVariant(empty, empty.querySelector("main")), true);
  const posts = docAt("?variant=favorites", "<h3>x</h3><article></article>");
  assert.equal(emptyVariant(posts, posts.querySelector("main")), false);
  const forYou = docAt("", "<h3>Suggested</h3>");
  assert.equal(emptyVariant(forYou, forYou.querySelector("main")), false);
});
