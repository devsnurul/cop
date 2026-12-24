import assert from "node:assert/strict";
import test from "node:test";
import { pageFile } from "../worker.ts";
import { addPolicy, flatName } from "./finish-build.mjs";

test("one built page serves every organization and item", () => {
  const cases = {
    "/organizations/0a1b": "/organizations/_", "/organizations/0a1b/funds": "/organizations/_/funds", "/organizations/0a1b/funds/9f": "/organizations/_/funds/_",
    "/organizations/0a1b/members/9f.txt": "/organizations/_/members/_.txt", "/organizations/0a1b.txt": "/organizations/_.txt",
    "/organizations/0a1b/funds/__next._tree.txt": "/organizations/_/funds/__next._tree.txt", "/organizations/__next._tree.txt": "/organizations/__next._tree.txt",
    "/login": "/login",
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(pageFile(from), to);
});

test("files have the names the browser asks for", () => {
  const name = "organizations/_/funds/__next.organizations.$d$orgId.funds.__PAGE__.txt";
  assert.equal(flatName("organizations\\_\\funds\\__next.organizations\\$d$orgId\\funds\\__PAGE__.txt"), name);
  assert.equal(flatName(name), name);
  assert.equal(flatName("__next._tree.txt"), "__next._tree.txt");
  assert.equal(flatName("organizations/_/funds.txt"), "organizations/_/funds.txt");
});

test("only the scripts in the built page may run", () => {
  const page = addPolicy('<html><head><script src="/a.js" async=""></script></head><body><script>one()</script><script id="x">two()</script></body></html>');
  const policy = /content="([^"]*)"/.exec(page)[1];
  assert.equal(policy.match(/sha256-/g).length, 2);
  assert.ok(!policy.includes("unsafe"));
  assert.ok(page.indexOf("Content-Security-Policy") < page.indexOf("<script"));
  assert.throws(() => addPolicy("<p>no head</p>"));
});
