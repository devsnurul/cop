// Runs ledger.sql on D1's local runtime and tries to break each rule.
// Run from the project folder: npm run test:rules
import { getPlatformProxy } from 'wrangler';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('./ledger.sql', import.meta.url), 'utf8').replace(/^\s*--.*$/gm, '');
const statements = [];
let current = '';
for (const line of sql.split(/\r?\n/)) {
  current += line + '\n';
  const done = /CREATE TRIGGER/.test(current) ? /END;\s*$/.test(line) : /;\s*$/.test(line);
  if (done) { statements.push(current.trim().replace(/;$/, '')); current = ''; }
}

// persist: false gives an empty in-memory database, separate from the one used in development.
const local = await getPlatformProxy({ configPath: 'apps/api/wrangler.jsonc', persist: false });
const db = local.env.DB;
const q = (s, ...b) => db.prepare(s).bind(...b);
const run = (s, ...b) => q(s, ...b).run();
for (const s of statements) await run(s);

let failures = 0, checks = 0;
const ok = (name, pass, info = '') => { checks++; if (!pass) failures++; console.log(pass ? 'PASS' : 'FAIL', name, info); };
const rejects = async (name, action, pattern) => {
  try { await action(); ok(name, false, 'was accepted'); }
  catch (e) { ok(name, pattern.test(e.message), pattern.test(e.message) ? '' : e.message); }
};
const wins = async (actions) => (await Promise.allSettled(actions)).filter((r) => r.status === 'fulfilled').length;

await run(`INSERT INTO financial_periods (org_id,id,start_date,end_date,status) VALUES
  ('A','p','2026-01-01','2026-12-31','open'),('A','c','2025-01-01','2025-12-31','closed'),('A','n','2027-01-01','2027-12-31','open')`);
await run(`INSERT INTO accounts VALUES ('A','cash','1','Cash','asset'),('A','cap','3','Capital','equity'),('A','new','9','Unused','asset'),('B','bcash','1','Cash','asset')`);
await run(`INSERT INTO pools VALUES ('A','f1','F1'),('A','f2','F2'),('A','f3','F3')`);

let no = 0;
const draft = (id, { period = 'p', date = '2026-06-01', key = id, rev = null, entryNo = ++no, verb = 'INSERT' } = {}) => q(
  `${verb} INTO journal_entries (org_id,id,entry_no,period_id,entry_date,source_type,source_id,reversal_of,idempotency_key,description,created_by,created_at)
   VALUES ('A',?,?,?,?,'t','t',?,?,'d','u',0)`, id, entryNo, period, date, rev, key);
const lines = (id, rows) => q(
  `INSERT INTO journal_lines (org_id,entry_id,line_no,account_id,pool_id,debit,credit)
   SELECT 'A',?,key+1,value->>0,value->>1,value->>2,value->>3 FROM json_each(?)`, id, JSON.stringify(rows));
const post = (id, rows, opts = {}) => db.batch([...(opts.pre ?? []), draft(id, opts), lines(id, rows),
  q(`UPDATE journal_entries SET status='posted' WHERE org_id='A' AND id=?`, id)]);
const move = (amount, debit = 'cash', credit = 'cap', pool = 'f1') => [[debit, pool, amount, 0], [credit, pool, 0, amount]];
const back = (amount) => move(amount, 'cap', 'cash');

// Posting
await post('e1', move(100)); await post('e2', move(80)); await post('e3', back(80));
ok('balanced entries post', true);
await rejects('unbalanced', () => post('x1', [['cash', 'f1', 5, 0], ['cap', 'f1', 0, 4]]), /unbalanced/);
await rejects('balanced in total but not per pool', () => post('x2', [['cash', 'f1', 5, 0], ['cap', 'f2', 0, 5]]), /unbalanced/);
await rejects('single line', () => post('x3', [['cash', 'f1', 5, 0]]), /two lines/);
const n = await q(`SELECT COUNT(*) c FROM journal_entries`).first();
ok('rejected batches leave nothing behind', n.c === 3);
await rejects('closed period', () => post('x4', move(5), { period: 'c', date: '2025-06-01' }), /period/);
await rejects('date outside period', () => post('x5', move(5), { date: '2027-01-01' }), /period/);
await rejects('another organization\'s account', () => post('x6', move(5, 'bcash')), /FOREIGN/);
await rejects('fractional amount', () => post('x7', move(1.5)), /CHECK/);
await rejects('repeated idempotency key', () => post('x8', move(5), { key: 'e1' }), /already exists/);

// Immutability
for (const [name, s] of Object.entries({
  'edit posted entry': `UPDATE journal_entries SET description='x' WHERE id='e1'`,
  'un-post': `UPDATE journal_entries SET status='draft' WHERE id='e1'`,
  'delete posted entry': `DELETE FROM journal_entries WHERE id='e1'`,
  'edit posted line': `UPDATE journal_lines SET debit=9 WHERE entry_id='e1' AND line_no=1`,
  'delete posted line': `DELETE FROM journal_lines WHERE entry_id='e1'`,
  'add line to posted entry': `INSERT INTO journal_lines (org_id,entry_id,line_no,account_id,debit) VALUES ('A','e1',3,'cash',1)`,
  'replace posted line': `INSERT OR REPLACE INTO journal_lines (org_id,entry_id,line_no,account_id,debit) VALUES ('A','e1',1,'cash',1)`,
})) await rejects(name, () => run(s), /immutable/);
const R = { verb: 'INSERT OR REPLACE' };
await rejects('replace entry by id', () => draft('e1', { ...R, key: 'k1' }).run(), /already exists/);
await rejects('replace entry by number', () => draft('z', { ...R, entryNo: 1 }).run(), /already exists/);
await rejects('replace entry by idempotency key', () => draft('z', { ...R, key: 'e1' }).run(), /already exists/);
await draft('d1').run();
await run(`INSERT INTO journal_lines (org_id,entry_id,line_no,account_id,debit) VALUES ('A','d1',9,'cash',1)`);
await rejects('move draft line into posted entry', () => run(`UPDATE journal_lines SET entry_id='e1' WHERE entry_id='d1'`), /immutable/);
await draft('d2').run();
await rejects('UPDATE OR REPLACE draft onto posted entry', () => run(`UPDATE OR REPLACE journal_entries SET id='e2' WHERE id='d2'`), /keys are fixed/);
await rejects('insert an entry as already posted', () => run(`INSERT INTO journal_entries (org_id,id,entry_no,period_id,entry_date,status,source_type,source_id,idempotency_key,description,created_by,created_at)
  VALUES ('A','x9',990,'p','2026-06-01','posted','t','t','x9','d','u',0)`), /start as draft/);

// Reversals
await rejects('partial reversal', () => post('r1', back(40), { rev: 'e1' }), /does not cancel/);
await rejects('reversal of a draft', () => post('r2', back(1), { rev: 'd1' }), /only a posted/);
await post('r3', back(80), { rev: 'e2' }); ok('exact reversal posts', true);
await rejects('second reversal', () => post('r4', back(80), { rev: 'e2' }), /already exists/);
await post('e4', move(80)); // restore cash to 100

// Accounts and periods
await rejects('change type of used account', () => run(`UPDATE accounts SET type='expense' WHERE id='cash'`), /in use/);
await rejects('replace used account', () => run(`INSERT OR REPLACE INTO accounts VALUES ('A','cash','1','Cash','expense')`), /in use/);
await run(`UPDATE accounts SET type='expense' WHERE id='new'`); await run(`UPDATE accounts SET name='Main cash' WHERE id='cash'`);
ok('unused account type and used account name can change', true);
await rejects('move dates of period in use', () => run(`UPDATE financial_periods SET start_date='2026-08-01' WHERE id='p'`), /in use/);
await rejects('reopen without approval', () => run(`UPDATE financial_periods SET status='open' WHERE id='c'`), /new approval/);
await rejects('replace closed period', () => run(`INSERT OR REPLACE INTO financial_periods (org_id,id,start_date,end_date) VALUES ('A','c','2025-01-01','2025-12-31')`), /already exists/);
await rejects('delete closed period', () => run(`DELETE FROM financial_periods WHERE id='c'`), /in use/);
await run(`UPDATE financial_periods SET status='open', reopen_approval_id='ap1' WHERE id='c'`);
await run(`UPDATE financial_periods SET status='closed' WHERE id='c'`);
await rejects('reuse an old reopening approval', () => run(`UPDATE financial_periods SET status='open' WHERE id='c'`), /new approval/);

// Holdings and distributions, same rules for pool units and organization shares
for (const [table, column, delta, type, id] of [
  ['pool_unit_transactions', 'pool_id', 'delta_units', 'pool', 'f1'],
  ['share_transactions', 'share_class_id', 'delta_shares', 'share_class', 's1'],
]) {
  let t = 0;
  const hold = (who, amount, date = '2026-03-01') => q(`INSERT INTO ${table} (org_id,id,${column},shareholder_id,${delta},effective_date) VALUES ('A',?,?,?,?,?)`, 'm' + ++t, id, who, amount, date);
  const dist = (d, date) => run(`INSERT INTO distributions (org_id,id,target_type,target_id,record_date,declared) VALUES ('A',?,?,?,?,100)`, d, type, id, date);
  const set = (d, status) => run(`UPDATE distributions SET status=? WHERE id=?`, status, d);
  await hold('rahim', 100).run(); await hold('karim', 100).run();
  const send = () => db.batch([hold('rahim', -100), hold('karim', 100)]);
  ok(`${type}: 1 of 2 simultaneous transfers of the full holding wins`, await wins([send(), send()]) === 1);
  await rejects(`${type}: transfer more than held`, () => hold('karim', -201).run(), /not enough/);
  await rejects(`${type}: edit history`, () => run(`UPDATE ${table} SET ${delta}=1 WHERE id='m1'`), /append-only/);
  await rejects(`${type}: delete history`, () => run(`DELETE FROM ${table} WHERE id='m1'`), /append-only/);
  await rejects(`${type}: replace history`, () => run(`INSERT OR REPLACE INTO ${table} (org_id,id,${column},shareholder_id,${delta},effective_date) VALUES ('A','m1',?,'rahim',5,'2026-03-01')`, id), /append-only/);
  await rejects(`${type}: backdate into closed period`, () => hold('rahim', 5, '2025-06-01').run(), /settled/);
  await dist(type + '0', '2026-02-01');
  await rejects(`${type}: record date before latest movement`, () => set(type + '0', 'pending'), /after the record date/);
  await dist(type + '1', '2026-06-30'); await dist(type + '2', '2026-06-30');
  ok(`${type}: 1 of 2 simultaneous distributions can be submitted`, await wins([set(type + '1', 'pending'), set(type + '2', 'pending')]) === 1);
  await rejects(`${type}: movement while distribution pending`, () => hold('karim', -5, '2026-07-01').run(), /frozen/);
  const { id: live } = await q(`SELECT id FROM distributions WHERE status='pending' AND target_type=?`, type).first();
  await rejects(`${type}: change submitted amount`, () => run(`UPDATE distributions SET declared=999 WHERE id=?`, live), /fixed/);
  await set(live, 'approved');
  await rejects(`${type}: reopen approved distribution`, () => set(live, 'draft'), /not allowed/);
  await rejects(`${type}: backdate before paid record date`, () => hold('karim', -5, '2026-06-30').run(), /settled/);
  await hold('karim', -5, '2026-07-01').run(); ok(`${type}: movement after approval works`, true);
}
const direct = (verb, id, status) => run(`${verb} INTO distributions (org_id,id,target_type,target_id,record_date,declared,status) VALUES ('A',?,'pool','f3','2026-06-30',100,?)`, id, status);
await rejects('insert a distribution as approved', () => direct('INSERT', 'px', 'approved'), /new draft/);
await rejects('replace an existing distribution', () => direct('INSERT OR REPLACE', 'pool0', 'draft'), /new draft/);
await rejects('move a distribution onto another', () => run(`UPDATE OR REPLACE distributions SET id=(SELECT id FROM distributions WHERE status='approved' LIMIT 1) WHERE id='pool0'`), /keys are fixed/);
await rejects('delete an approved distribution', () => run(`DELETE FROM distributions WHERE status='approved'`), /are kept/);
await rejects('approve a distribution without submitting it', () => run(`UPDATE distributions SET status='approved' WHERE id='pool0'`), /not allowed/);

// Approvals
await run(`INSERT INTO approval_requests (org_id,id,created_by) VALUES ('A','q1','ana'),('A','q2','ana'),('A','q3','ana')`);
let d = 0;
const decide = (request, actor, authority = actor, step = 1) => run(`INSERT INTO approval_decisions VALUES ('A',?,?,?,?,?,'approve')`, 'v' + ++d, request, step, actor, authority);
await rejects('creator approves', () => decide('q1', 'ana'), /creator/);
await rejects('delegate approves for creator', () => decide('q1', 'bob', 'ana'), /creator/);
await rejects('creator approves as a delegate', () => decide('q1', 'ana', 'bob'), /creator/);
await decide('q1', 'bob');
await rejects('same person approves a second step', () => decide('q1', 'bob', 'bob', 2), /already counted/);
await rejects('delegate repeats an approval', () => decide('q1', 'cara', 'bob', 2), /already counted/);
await decide('q1', 'cara', 'cara', 2); ok('a different person approves step 2', true);
await decide('q2', 'cara', 'bob');
await rejects('delegator approves after their delegate', () => decide('q2', 'bob', 'bob', 2), /already counted/);
await rejects('edit a decision', () => run(`UPDATE approval_decisions SET decision='reject'`), /append-only/);
await rejects('delete a decision', () => run(`DELETE FROM approval_decisions`), /append-only/);
await rejects('change who created a request', () => run(`UPDATE approval_requests SET created_by='zed' WHERE id='q3'`), /fixed/);
await rejects('replace a request', () => run(`INSERT OR REPLACE INTO approval_requests (org_id,id,created_by) VALUES ('A','q3','zed')`), /fixed/);
const finish = () => db.batch([q(`UPDATE approval_requests SET status='approved' WHERE org_id='A' AND id='q3' AND status='pending'`), q(`INSERT INTO guard (ok) SELECT changes()`)]);
ok('1 of 3 simultaneous final approvals wins', await wins([finish(), finish(), finish()]) === 1);
await rejects('decide on a finished request', () => decide('q3', 'bob'), /not pending/);

// Concurrency and size
const cashGuard = () => q(`INSERT INTO guard (ok) SELECT COALESCE(SUM(l.debit - l.credit), 0) >= 30
  FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
  WHERE l.org_id = 'A' AND l.account_id = 'cash' AND l.pool_id = 'f1'`);
ok('3 of 10 simultaneous withdrawals of 30 from 100 win',
  await wins(Array.from({ length: 10 }, (_, i) => post('w' + i, back(30), { pre: [cashGuard()] }))) === 3);
await post('big', Array.from({ length: 500 }, (_, i) => (i % 2 ? ['cap', 'f2', 0, 7] : ['cash', 'f2', 7, 0])));
ok('500 lines in one parameter', true);
await run(`INSERT INTO journal_entries (org_id,id,entry_no,period_id,entry_date,source_type,source_id,idempotency_key,description,created_by,created_at)
  WITH RECURSIVE s(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM s WHERE i < 4999) SELECT 'A','b'||i,10000+i,'p','2026-06-01','t','t','b'||i,'d','u',0 FROM s`);
const cost = (await post('last', move(5))).reduce((sum, r) => sum + r.meta.rows_read, 0);
ok('posting cost does not grow with the ledger', cost < 100, `${cost} rows read with 5,000 entries`);

await local.dispose();
console.log(`${checks} checks, ${failures} failures`);
process.exit(failures ? 1 : 0);
