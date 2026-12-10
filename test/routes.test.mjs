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
