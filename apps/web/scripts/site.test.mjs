import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { split as apiSplit } from "../../api/src/modules/capital/split.ts";
import { split, withheld } from "../components/split.ts";
import { TO_HTTPS } from "../lib/to-https.ts";
import worker, { pageFile } from "../worker.ts";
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

test("the API gets its own addresses and the ones AI apps look for, unchanged", async () => {
  const to = (name) => ({ fetch: (request) => Promise.resolve(`${name} ${request.url}`) });
  const ask = (path) => worker.fetch(new Request(`https://a.example${path}`), { API: to("api"), ASSETS: to("files") });
  for (const path of ["/api/v1/mcp", "/.well-known/oauth-protected-resource/api/v1/mcp", "/.well-known/oauth-authorization-server/api/v1/auth"]) {
    assert.equal(await ask(path), `api https://a.example${path}`);
  }
  for (const path of ["/connect?a=1", "/.well-known/security.txt", "/apis"]) assert.equal(await ask(path), `files https://a.example${path}`);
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

test("plain http visits move to https, but not on this computer", () => {
  const visit = (address) => {
    const { protocol, hostname, href } = new URL(address);
    let to = null;
    runInNewContext(TO_HTTPS, { location: { protocol, hostname, href, replace: (url) => (to = url) } });
    return to;
  };
  assert.equal(visit("http://a.example/join?x=1#token=t"), "https://a.example/join?x=1#token=t");
  assert.equal(visit("http://localhost.a.example/"), "https://localhost.a.example/");
  for (const address of ["https://a.example/", "http://localhost:3000/login", "http://127.0.0.1:3000/", "http://[::1]:3000/"]) assert.equal(visit(address), null);
});

test("the preview of a profit share is what the API works out", () => {
  const parts = [{ id: "c", quantity: 1n }, { id: "a", quantity: 1n }, { id: "b", quantity: 1n }, { id: "d", quantity: 0n }];
  const uneven = [{ id: "a", quantity: 7n }, { id: "b", quantity: 13n }, { id: "c", quantity: 1n }];
  for (const amount of [1n, 2n, 100n, 10_000_000n, 999_999_999_999_999n]) {
    for (const holders of [parts, uneven]) {
      const mine = split(amount, holders);
      assert.deepEqual(mine, apiSplit(amount, holders));
      assert.equal([...mine.values()].reduce((sum, a) => sum + a), amount);
    }
  }
  assert.equal(split(100n, []).size, 0);
  assert.equal(withheld(5n, 1000), 1n); // 0.5 is rounded up.
  assert.equal(withheld(4n, 1000), 0n);
});
