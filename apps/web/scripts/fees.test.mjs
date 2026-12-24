import assert from "node:assert/strict";
import test from "node:test";
import { otherMoney, periodsFor, spread } from "../lib/fees.ts";

const fees = [{ id: "oct", outstanding: "20000", waiting: "0" }, { id: "nov", outstanding: "50000", waiting: "0" }, { id: "dec", outstanding: "50000", waiting: "0" }];

test("a payment goes on the oldest fees first, to the last poisha", () => {
  const cases = [
    [0n, []], [1n, [["oct", 1n]]], [20000n, [["oct", 20000n]]], [70001n, [["oct", 20000n], ["nov", 50000n], ["dec", 1n]]],
    [120000n, [["oct", 20000n], ["nov", 50000n], ["dec", 50000n]]],
    // More than is owed stays off the fees.
    [999999999999999n, [["oct", 20000n], ["nov", 50000n], ["dec", 50000n]]],
  ];
  for (const [received, parts] of cases) assert.deepEqual([...spread(received, fees)], parts);
  assert.equal(spread(100n, []).size, 0);
});

test("money goes only on what is owed and not already waiting, also when more waits than is owed", () => {
  const waits = (...amounts) => fees.map((f, i) => ({ ...f, waiting: amounts[i] }));
  assert.deepEqual([...spread(60000n, waits("20000", "30000", "0"))], [["nov", 20000n], ["dec", 40000n]]);
  assert.deepEqual([...spread(60000n, waits("40000", "50000", "0"))], [["dec", 50000n]]);
  assert.equal(spread(100n, waits("20000", "50000", "100000")).size, 0);
});

test("an approver hears about other money on the same fee, and not about the request itself", () => {
  const line = [{ dueId: "oct", amount: "50000" }];
  const fee = (paid, waiting) => [{ id: "oct", paid, waiting }];
  assert.deepEqual(otherMoney(line, fee("0", "50000")), []);
  assert.deepEqual(otherMoney(line, fee("0", "100000")), [{ dueId: "oct", paid: "0", waiting: "50000" }]);
  assert.deepEqual(otherMoney(line, fee("50000", "50000")), [{ dueId: "oct", paid: "50000", waiting: "0" }]);
  assert.deepEqual(otherMoney(line, []), []);
});

test("a fee is for a whole month, quarter or year, also around New Year", () => {
  const values = (period, today) => periodsFor(period, today).options.map((o) => o.value);
  assert.equal(periodsFor("monthly", "2026-12-31").now, "2026-12-01");
  assert.equal(periodsFor("quarterly", "2026-12-24").now, "2026-10-01");
  assert.equal(periodsFor("quarterly", "2027-01-01").now, "2027-01-01");
  assert.equal(periodsFor("yearly", "2026-12-24").now, "2026-01-01");
  assert.deepEqual(values("monthly", "2026-12-24").slice(-4), ["2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01"]);
  assert.deepEqual(values("yearly", "2026-12-24"), ["2024-01-01", "2025-01-01", "2026-01-01", "2027-01-01"]);
  assert.match(periodsFor("quarterly", "2026-12-24").options.at(-3).label, /2026$/);
});
