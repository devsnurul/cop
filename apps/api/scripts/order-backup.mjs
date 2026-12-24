// Puts a `wrangler d1 export` file in an order that can be restored: tables, rows, indexes, triggers.
// The export writes a table's rows before the tables they refer to exist, and D1 refuses that.
// Triggers come last, because they would refuse rows that were posted long ago.
// Usage: node scripts/order-backup.mjs backup.sql ordered.sql
import { readFileSync, writeFileSync } from "node:fs";

/** Splits on `;` outside quotes, and outside BEGIN ... END and CASE ... END. */
export function split(sql) {
  const statements = [];
  let start = 0;
  let depth = 0;
  for (const m of sql.matchAll(/'(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|--[^\n]*|\b(?:BEGIN|CASE|END)\b|;/gi)) {
    const token = m[0].toUpperCase();
    if (token === "BEGIN" || token === "CASE") depth++;
    else if (token === "END") depth--;
    else if (token === ";" && depth === 0) {
      statements.push(sql.slice(start, m.index + 1).trim());
      start = m.index + 1;
    }
  }
  if (sql.slice(start).trim()) throw new Error("The file ends in the middle of a statement, so it is not complete.");
  return statements;
}

export function order(sql) {
  const statements = split(sql);
  const kinds = { table: /^CREATE TABLE/i, row: /^(INSERT|DELETE FROM sqlite_sequence)/i, index: /^CREATE (UNIQUE )?INDEX/i, trigger: /^CREATE TRIGGER/i, pragma: /^PRAGMA/i };
  const of = (kind) => statements.filter((s) => kinds[kind].test(s));
  const unknown = statements.find((s) => !Object.values(kinds).some((k) => k.test(s)));
  if (unknown) throw new Error(`Unknown statement: ${unknown.slice(0, 80)}`);
  const name = (s) => /^(?:CREATE TABLE(?: IF NOT EXISTS)?|INSERT INTO|DELETE FROM)\s+["`]?(\w+)/i.exec(s)?.[1];
  const needs = new Map(of("table").map((s) => [name(s), [...s.matchAll(/REFERENCES\s+["`]?(\w+)/gi)].map((m) => m[1])]));
  const sorted = new Set();
  const visit = (table, path = []) => {
    if (sorted.has(table) || path.includes(table)) return;
    for (const other of needs.get(table) ?? []) visit(other, [...path, table]);
    sorted.add(table);
  };
  for (const table of needs.keys()) visit(table);
  const at = new Map([...sorted].map((table, i) => [table, i]));
  const byTable = (a, b) => (at.get(name(a)) ?? 0) - (at.get(name(b)) ?? 0);
  return [...of("pragma"), ...of("table").sort(byTable), ...of("row").sort(byTable), ...of("index"), ...of("trigger")].join("\n") + "\n";
}

const [from, to] = process.argv.slice(2);
if (from && to) writeFileSync(to, order(readFileSync(from, "utf8")));
