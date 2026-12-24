import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { split as apiSplit } from "../../api/src/modules/capital/split.ts";
import { localIn, toUtc } from "../../../packages/contracts/src/dates.ts";
import { split, withheld } from "../components/split.ts";
import { TO_HTTPS } from "../lib/to-https.ts";
import worker, { pageFile } from "../worker.ts";
import { addPolicy, flatName, withoutNext } from "./finish-build.mjs";

test("one built page serves every organization and item", () => {
  const cases = {
    "/organizations/0a1b": "/organizations/_", "/organizations/0a1b/funds": "/organizations/_/funds", "/organizations/0a1b/funds/9f": "/organizations/_/funds/_",
    "/organizations/0a1b/members/9f.txt": "/organizations/_/members/_.txt", "/organizations/0a1b.txt": "/organizations/_.txt",
    "/organizations/0a1b/people/9f": "/organizations/_/people/_", "/organizations/0a1b/events/9f": "/organizations/_/events/_", "/organizations/0a1b/teams/9f.txt": "/organizations/_/teams/_.txt",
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

test("a missing file is the page for that, without the headers of the address that was asked for", async () => {
  const ASSETS = { fetch: ({ url }) => Promise.resolve(new URL(url).pathname === "/404" ? new Response("not found page", { headers: { "Cache-Control": "max-age=0" } }) : new Response(null, { status: 404, headers: { "Cache-Control": "immutable" } })) };
  const reply = await worker.fetch(new Request("https://a.example/_next/static/chunks/gone.js"), { ASSETS });
  assert.deepEqual([reply.status, reply.headers.get("cache-control"), await reply.text()], [404, "max-age=0", "not found page"]);
});

test("the Android app is the only file read from the download storage", async () => {
  const asked = [];
  const DOWNLOADS = { get: (name) => (asked.push(name), Promise.resolve({ body: new Blob(["apk"]).stream(), size: 3, httpEtag: '"e"' })) };
  const ASSETS = { fetch: () => Promise.resolve(new Response("page")) };
  const ask = (path, method = "GET", env = { ASSETS, DOWNLOADS }) => worker.fetch(new Request(`https://a.example/download/${path}`, { method }), env);
  const apk = await ask("joint-venture.apk");
  assert.deepEqual([apk.headers.get("content-type"), apk.headers.get("content-length"), await apk.text()], ["application/vnd.android.package-archive", "3", "apk"]);
  assert.equal(await (await ask("joint-venture.apk", "HEAD")).text(), "");
  for (const [path, method] of [["other.apk"], ["joint-venture.apk", "POST"]]) assert.equal(await (await ask(path, method)).text(), "page");
  assert.equal(await (await ask("joint-venture.apk", "GET", { ASSETS })).text(), "page");
  assert.deepEqual(asked, ["joint-venture.apk", "joint-venture.apk"]);
});

test("a time typed in the organization's timezone is sent as UTC, also when the clocks change", () => {
  const cases = [["2026-12-24T18:30", "Asia/Dhaka", "2026-12-24T12:30:00.000Z"], ["2026-12-24T03:00", "Asia/Dhaka", "2026-12-23T21:00:00.000Z"], ["2026-03-29T03:30", "Europe/Berlin", "2026-03-29T01:30:00.000Z"], ["2026-03-29T01:30", "Europe/Berlin", "2026-03-29T00:30:00.000Z"], ["2026-03-08T12:00", "America/New_York", "2026-03-08T16:00:00.000Z"]];
  for (const [local, zone, utc] of cases) {
    assert.equal(toUtc(local, zone), utc);
    assert.equal(localIn(utc, zone), local);
  }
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

test("a page that only shows text keeps its own scripts and loses Next.js's", () => {
  const page = withoutNext('<html><head><link rel="preload" as="script" href="/a.js"/><link rel="preload" href="/f.woff2" as="font"/><script src="/a.js" async=""></script><script>theme()</script></head><body><script type="application/ld+json">{}</script><script>next()</script><script id="_R_">more()</script></body></html>');
  assert.equal(page, '<html><head><link rel="preload" href="/f.woff2" as="font"/><script>theme()</script></head><body><script type="application/ld+json">{}</script></body></html>');
});

/** Where the first script of every page sends someone, or null when they stay. */
const visit = (address) => {
  const { protocol, hostname, href, pathname, search, hash } = new URL(address);
  let to = null;
  runInNewContext(TO_HTTPS, { location: { protocol, hostname, href, pathname, search, hash, replace: (url) => (to = url) } });
  return to;
};

test("plain http visits move to https, but not on this computer", () => {
  assert.equal(visit("http://a.example/join?x=1#token=t"), "https://a.example/join?x=1#token=t");
  assert.equal(visit("http://localhost.a.example/"), "https://localhost.a.example/");
  for (const address of ["https://a.example/", "http://localhost:3000/login", "http://127.0.0.1:3000/", "http://[::1]:3000/"]) assert.equal(visit(address), null);
});

test("the other production addresses lead to the same page on the main one, once", () => {
  for (const host of ["https://www.jointventure.space", "http://www.jointventure.space", "https://cop-web-production.devs-nirimon.workers.dev"]) {
    const to = visit(`${host}/organizations/0a1b/funds?tab=x&y=%20z#token=t`);
    assert.equal(to, "https://jointventure.space/organizations/0a1b/funds?tab=x&y=%20z#token=t");
    assert.equal(visit(to), null);
    // A path that looks like another site stays a path.
    assert.equal(visit(`${host}//evil.example/`), "https://jointventure.space//evil.example/");
  }
  for (const host of ["jointventure.space", "cop-web-staging.devs-nirimon.workers.dev", "www.jointventure.space.evil.example", "wwwxjointventure.space"]) assert.equal(visit(`https://${host}/login`), null);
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
