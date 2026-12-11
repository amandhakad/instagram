// The write commands on constructed pages: they prove the target, fail closed, and a dry run
// clicks nothing. The markup is made up in the shapes Instagram's page uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { act, comment, confirmUnfollow, locate, reveal } from "../src/page/act.ts";
import { sendMessage } from "../src/adapter/pages.ts";
import { answer, answerOf, resetExpected, resultOf } from "../src/page/mutations.ts";

// The readers use the DOM's `Node` and `Element`, as a page has them.
const dom = parseHTML("<html></html>");
globalThis.Node ??= dom.Node;
globalThis.Element ??= dom.Element;

const article = (code, liked = false) => `<article>
  <header><a href="/test.author/">test.author</a></header>
  <img src="https://scontent.cdninstagram.com/${code}.jpg" alt="photo">
  <section>
    <div role="button"><svg aria-label="${liked ? "Unlike" : "Like"}"></svg></div>
    <div role="button"><svg aria-label="Comment"></svg></div>
    <div role="button"><svg aria-label="Save"></svg></div>
  </section>
  <a href="/p/${code}/"><time datetime="2026-12-01T00:00:00Z">1w</time></a>
</article>`;

function page(body, path = "/") {
  const { document } = parseHTML(`<!doctype html><html><body><main>${body}</main></body></html>`);
  Object.defineProperty(document, "location", { value: new URL(`https://www.instagram.com${path}`), configurable: true });
  return document;
}

test("a dry run proves the post and clicks nothing", () => {
  const doc = page(article("ABCDE12345") + article("FGHIJ67890"));
  const report = act(doc, { action: "like", code: "ABCDE12345", on: true, dryRun: true });
  assert.equal(report.status, "would-click");
  assert.equal(report.proven, 1);
  assert.equal(report.state, "off");
  assert.equal(doc.querySelector("[data-hacklet-act]"), null);
});

test("a post already in the wanted state is satisfied", () => {
  const doc = page(article("ABCDE12345", true));
  assert.equal(locate(doc, { action: "like", code: "ABCDE12345", on: true }).report.status, "satisfied");
  assert.equal(locate(doc, { action: "save", code: "ABCDE12345", on: false }).report.status, "satisfied");
});

test("a post not on the page, or twice, fails closed", () => {
  assert.equal(locate(page(article("ABCDE12345")), { action: "like", code: "ZZZZZ99999", on: true }).report.status, "not-found");
  assert.equal(locate(page(article("ABCDE12345") + article("ABCDE12345")), { action: "like", code: "ABCDE12345", on: true }).report.status, "ambiguous");
  assert.equal(locate(page(article("ABCDE12345")), { action: "like", on: true }).report.status, "bad-args");
  assert.equal(locate(page(article("ABCDE12345") + '<div role="dialog"></div>'), { action: "like", code: "ABCDE12345", on: true }).report.status, "busy");
});

test("a write marks the one control and waits for Instagram's answer", () => {
  resetExpected();
  const doc = page(article("ABCDE12345"));
  const steps = act(doc, { action: "like", code: "ABCDE12345", on: true, id: "310" });
  assert.equal(steps.steps.length, 1);
  const marked = doc.querySelectorAll("[data-hacklet-act]");
  assert.equal(marked.length, 1);
  assert.equal(marked[0].querySelector("svg").getAttribute("aria-label"), "Like");
  assert.equal(steps.until(doc), false);
  answer({ action: "like", on: true, id: "310", ok: true, status: 200, at: Date.now() });
  assert.equal(steps.until(doc), true);
  assert.equal(doc.querySelector("[data-hacklet-act]"), null);
});

test("follow finds the profile header's button; unfollow confirms only when a dialog asks", () => {
  resetExpected();
  const doc = page('<header><h2>test.author</h2><button>Following</button></header>', "/test.author/");
  assert.equal(locate(doc, { action: "follow", user: "test.author", on: true }).report.status, "satisfied");
  const steps = act(doc, { action: "follow", user: "test.author", on: false, id: "1001" });
  assert.equal(steps.steps.length, 1);
  assert.equal(steps.until(doc), false);
  // No dialog (a withdrawn request): nothing to confirm, the answer decides.
  assert.equal(confirmUnfollow(doc).status, "no-dialog");
  // The dialog ends the click; confirmUnfollow clicks its button and waits for the answer.
  doc.body.insertAdjacentHTML("beforeend", '<div role="dialog"><button>Unfollow</button><button>Cancel</button></div>');
  assert.equal(steps.until(doc), true);
  const confirm = confirmUnfollow(doc);
  assert.equal(confirm.steps[0].target.text, "Unfollow");
  assert.equal(confirm.until(doc), false);
  answer({ action: "follow", on: false, id: "1001", ok: true, status: 200, at: Date.now() });
  assert.equal(confirm.until(doc), true);
  assert.equal(confirmUnfollow(doc).status, "answered");
});

test("reveal scrolls toward a post the page took off, by the feed's order", () => {
  const order = ["AAAAA11111", "BBBBB22222", "CCCCC33333", "DDDDD44444"];
  const doc = page(article("BBBBB22222") + article("CCCCC33333"));
  assert.equal(reveal(doc, { code: "BBBBB22222" }, order).status, "shown");
  const down = reveal(doc, { code: "DDDDD44444" }, order);
  assert.ok(down.steps[0].to.by.y > 0);
  assert.equal(down.until(doc), false);
  assert.ok(reveal(doc, { code: "AAAAA11111" }, order).steps[0].to.by.y < 0);
  assert.equal(reveal(doc, { code: "ZZZZZ99999" }, order).status, "not-found");
  assert.equal(reveal(doc, { code: "x" }, order).status, "bad-args");
  doc.querySelector("main").insertAdjacentHTML("beforeend", article("DDDDD44444"));
  assert.equal(down.until(doc), true);
});

test("a comment needs its own post page and an empty box", () => {
  const box = '<form><textarea aria-label="Add a comment…"></textarea><div role="button">Post</div></form>';
  const withBox = code => article(code).replace("</article>", `${box}</article>`);
  assert.equal(comment(page(withBox("ABCDE12345"), "/p/ABCDE12345/"), { code: "ABCDE12345", text: "Nice", dryRun: true }).status, "would-click");
  assert.equal(comment(page(box, "/p/ABCDE12345/comments/"), { code: "ABCDE12345", text: "Nice", dryRun: true }).matched, "comments-page");
  assert.equal(comment(page(box, "/p/OTHER12345/"), { code: "ABCDE12345", text: "Nice", dryRun: true }).status, "not-found");
  assert.equal(comment(page(box, "/p/ABCDE12345/"), { code: "ABCDE12345", text: "", dryRun: true }).status, "bad-args");
});

test("a comment never lands in the box of the post shown before", () => {
  const box = '<form><textarea aria-label="Add a comment…"></textarea><div role="button">Post</div></form>';
  // The route already names the new post while the previous post's article and box are still there.
  const stale = page(article("OLDPO12345").replace("</article>", `${box}</article>`), "/p/ABCDE12345/");
  const report = comment(stale, { code: "ABCDE12345", text: "Nice", dryRun: true });
  assert.equal(report.status, "not-found");
  // The comments page with a lingering article proves nothing either.
  assert.equal(comment(page(article("OLDPO12345") + box, "/p/ABCDE12345/comments/"), { code: "ABCDE12345", text: "Nice", dryRun: true }).status, "not-found");
  // Two articles: the box is taken inside the proven one only, and the dry run says where.
  const both = page(article("OLDPO12345").replace("</article>", `${box}</article>`) + article("ABCDE12345").replace("</article>", `${box}</article>`), "/p/ABCDE12345/");
  const ok = comment(both, { code: "ABCDE12345", text: "Nice", dryRun: true });
  assert.equal(ok.status, "would-click");
  assert.equal(ok.matched, "article");
  resetExpected();
  const steps = comment(both, { code: "ABCDE12345", text: "Nice" });
  const marked = both.querySelectorAll("[data-hacklet-act]");
  assert.equal(marked.length, 1);
  assert.equal(marked[0].closest("article").querySelector('a[href^="/p/"]').getAttribute("href"), "/p/ABCDE12345/");
  assert.match(steps.steps[0].target.css, /data-hacklet-act/);
});

test("an answer without an id confirms no write", () => {
  const writes = [
    { token: "a", action: "like", on: true, id: "1", since: 0, result: null },
    { token: "b", action: "like", on: true, id: "2", since: 0, result: null },
  ];
  assert.equal(answerOf(writes, "like", true, null), null);
  assert.equal(answerOf(writes, "like", true, "2").token, "b");
  assert.equal(answerOf(writes.slice(0, 1), "like", true, null), null);
  const unnamed = [{ token: "c", action: "like", on: true, id: null, since: 0, result: null }];
  assert.equal(answerOf(unnamed, "like", true, "9").token, "c");
  assert.equal(answerOf(writes, "save", true, "1"), null);
  resetExpected();
  assert.equal(resultOf("missing"), null);
});

const chat = (held = "") => `<h2>chat</h2><div role="article" aria-roledescription="message">hi</div>
  <div role="textbox" contenteditable="true">${held}</div>`;

test("a message dry run finds the box of the chat named, and types nothing", () => {
  const doc = page(chat(), "/direct/t/1234567890/");
  const box = doc.querySelector('[role="textbox"]');
  let inputs = 0;
  box.addEventListener("input", () => { inputs += 1; });
  const report = sendMessage(doc, { thread: "1234567890", text: "Hello", dryRun: true });
  assert.equal(report.status, "would-send");
  assert.equal(report.dryRun, true);
  assert.equal(report.steps, undefined);
  assert.equal(inputs, 0);
  assert.equal(box.textContent, "");
});

test("a message goes only to the chat its id names", () => {
  assert.equal(sendMessage(page(chat(), "/direct/t/1234567890/"), { thread: "999", text: "Hello" }).status, "not-found");
  assert.equal(sendMessage(page(chat(), "/direct/inbox/"), { thread: "1234567890", text: "Hello" }).status, "not-found");
  assert.equal(sendMessage(page(chat(), "/direct/t/1234567890/"), { text: "Hello" }).status, "bad-args");
  assert.equal(sendMessage(page(chat("other"), "/direct/t/1234567890/"), { thread: "1234567890", text: "Hello" }).status, "busy");
  assert.equal(sendMessage(page(chat() + chat(), "/direct/t/1234567890/"), { thread: "1234567890", text: "Hello" }).status, "no-control");
  const steps = sendMessage(page(chat(), "/direct/t/1234567890/"), { thread: "1234567890", text: "Hello" });
  assert.deepEqual(steps.steps.map(step => step.op), ["click", "type", "press"]);
});
