import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { strToU8, zipSync } from "fflate";
import { cellText, readSheetFile } from "../lib/sheet.ts";

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** The parts that Excel writes for a workbook. `s="1"` is a cell with a date format. */
function workbook(sheets) {
  const parts = {
    "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    "xl/workbook.xml": `<workbook ${NS} xmlns:r="${REL}"><sheets>${sheets.map(([name], i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId90" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId91" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    "xl/styles.xml": `<styleSheet ${NS}><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    "xl/sharedStrings.xml": `<sst ${NS}><si><t>Name</t></si><si><t>Joined on</t></si><si><r><t>রহিম </t></r><r><t>Uddin</t></r></si></sst>`,
  };
  sheets.forEach(([, rows], i) => (parts[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet ${NS}><sheetData>${rows}</sheetData></worksheet>`));
  return new Blob([zipSync(Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])))]);
}

test("an Excel sheet gives the text of its cells, with the line numbers Excel shows", async () => {
  const rows = '<row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="s"><v>1</v></c><c r="C2" t="inlineStr"><is><t>Amount</t></is></c></row>'
    + '<row r="4"><c r="A4" t="s"><v>2</v></c><c r="B4" s="1"><v>46023</v></c><c r="C4"><f>0.1+0.2</f><v>0.30000000000000004</v></c><c r="E4"><v>8801700000000</v></c></row>';
  const read = await readSheetFile(workbook([["Cover", ""], ["Members", rows]]));
  assert.equal(read.sheet, "Members");
  assert.deepEqual(read.rows.filter((r) => r.cells.some(Boolean)), [
    { line: 2, cells: ["Name", "Joined on", "Amount", "", ""] },
    { line: 4, cells: ["রহিম Uddin", "2026-01-01", "0.3", "", "8801700000000"] },
  ]);
});

test("other files are told apart by their content", async () => {
  assert.deepEqual(await readSheetFile(new Blob(["Name\nRina"])), { rows: "Name\nRina", sheet: null });
  assert.match((await readSheetFile(new Blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])]))).error, /old Excel file/);
  assert.match((await readSheetFile(new Blob([new Uint8Array([0x50, 0x4b, 3, 4, 9, 9])]))).error, /can't be read/);
  assert.match((await readSheetFile(new Blob([new Uint8Array([0x4e, 0xe9, 0x0a])]))).error, /letters/);
  assert.match((await readSheetFile(workbook([["Empty", ""]]))).error, /empty/);
  assert.match((await readSheetFile(new Blob([new Uint8Array(5_000_001)]))).error, /5 MB/);
  assert.deepEqual([1250.5, -115, 999999999999999, 19901234567890123, true, null, " a \n b "].map(cellText), ["1250.5", "-115", "999999999999999", "1.9901234567890124e+16", "true", "", "a b"]);
});

/** Runs public/sw.js with a pretend browser. */
function serviceWorker(fetch) {
  const [handlers, kept] = [{}, new Map()];
  const cache = { put: (key, value) => Promise.resolve(kept.set(key, value)), addAll: (keys) => Promise.resolve(keys.forEach((k) => kept.set(k, `file ${k}`))) };
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    URL, Response, Error, Set, fetch,
    caches: { open: () => Promise.resolve(cache), keys: () => Promise.resolve([]), match: (key) => Promise.resolve(kept.get(typeof key === "string" ? key : new URL(key.url).pathname)) },
    self: { location: { origin: "https://a.example" }, addEventListener: (name, run) => (handlers[name] = run), skipWaiting: () => Promise.resolve(), registration: {}, clients: { claim: () => Promise.resolve() } },
  });
  const ask = async (path, more = {}) => {
    let answer = null;
    handlers.fetch({ request: { url: new URL(path, "https://a.example").href, method: "GET", mode: "cors", ...more }, respondWith: (reply) => (answer = reply) });
    return answer;
  };
  const install = async () => {
    let work;
    handlers.install({ waitUntil: (promise) => (work = promise) });
    await work;
  };
  return { ask, install, kept };
}

test("without a connection a page becomes the offline page, and nothing from the API is kept", async () => {
  let online = true;
  const html = '<link href="/_next/static/css/a.css"/><script src="/_next/static/b.js"></script>';
  const worker = serviceWorker(() => (online ? Promise.resolve(new Response(html)) : Promise.reject(new Error("offline"))));
  await worker.install();
  assert.deepEqual([...worker.kept.keys()], ["/_next/static/css/a.css", "/offline"]);
  const page = { mode: "navigate" };
  assert.equal(await (await worker.ask("/organizations/1", page)).text(), html);
  online = false;
  assert.equal(await worker.ask("/organizations/1", page), worker.kept.get("/offline"));
  assert.equal(await worker.ask("/_next/static/css/a.css"), "file /_next/static/css/a.css");
  for (const [path, more] of [["/api/v1/users/me"], ["/api/v1/auth/callback/google", page], ["/organizations", { method: "POST", ...page }], ["https://b.example/", page], ["/_next/static/b.js"]]) assert.equal(await worker.ask(path, more), null);
  assert.equal(worker.kept.size, 2);
});
