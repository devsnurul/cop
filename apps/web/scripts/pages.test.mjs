import assert from "node:assert/strict";
import test from "node:test";
import { GUIDES } from "../lib/guides.ts";
import { MOBILE_APP } from "../lib/mobile-app.ts";
import { withLanguage } from "./finish-build.mjs";

test("every public page has its own title and description, short enough for a search result", () => {
  for (const { path, title, description } of GUIDES) {
    assert.ok(title.length <= 60, `${path}: title has ${title.length} characters`);
    assert.ok(description.length <= 155, `${path}: description has ${description.length} characters`);
  }
  for (const key of ["path", "title", "description"]) assert.equal(new Set(GUIDES.map((g) => g[key])).size, GUIDES.length);
});

test("two pages that translate each other both say so", () => {
  for (const { path, lang, twin } of GUIDES) {
    assert.equal(path.startsWith("/bn/"), lang === "bn");
    if (!twin) continue;
    const other = GUIDES.find((g) => g.path === twin);
    assert.equal(other?.twin, path);
    assert.notEqual(other?.lang, lang);
  }
});

test("a page under /bn says it is in Bangla, and no other page does", () => {
  const html = '<!DOCTYPE html><html lang="en" class="a"><p lang="en">';
  assert.equal(withLanguage(html, "bn/somiti-hisab.html"), '<!DOCTYPE html><html lang="bn" class="a"><p lang="en">');
  assert.equal(withLanguage(html, "index.html"), html);
});

test("the Android app is offered only together with what someone needs to check it", () => {
  if (MOBILE_APP.available) {
    assert.match(MOBILE_APP.version, /^\d+\.\d+/);
    assert.match(MOBILE_APP.size, /^\d/);
    assert.match(MOBILE_APP.sha256, /^[0-9a-f]{64}$/i);
  }
});
