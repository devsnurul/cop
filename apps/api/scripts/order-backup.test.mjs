import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { order } from "./order-backup.mjs";

const backup = `PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE lines (id INTEGER, entry_id INTEGER, note TEXT, FOREIGN KEY (entry_id) REFERENCES entries(id));
INSERT INTO "lines" VALUES(1,7,'It''s; BEGIN');
CREATE TRIGGER fixed BEFORE INSERT ON lines BEGIN SELECT CASE WHEN NEW.id > 0 THEN RAISE(ABORT, 'no; more') END; END;
CREATE TABLE entries (id INTEGER PRIMARY KEY);
INSERT INTO "entries" VALUES(7);
CREATE INDEX by_entry ON lines (entry_id);
`;

test("a backup in the export's order can be restored, with its triggers", () => {
  const db = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
  db.exec(order(backup));
  assert.equal(db.prepare("SELECT note FROM lines").get().note, "It's; BEGIN");
  assert.throws(() => db.exec("INSERT INTO lines VALUES (2, 7, '')"), /no; more/);
});
test("half a file is refused", () => assert.throws(() => order(backup.slice(0, -10)), /not complete/));
