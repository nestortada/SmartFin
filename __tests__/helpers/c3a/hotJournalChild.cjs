'use strict';
// C3A r11 (tests only): child process used by sqliteHotJournalEngineC3AR11.test.ts. It is killed for real while it holds
// an open SQLite transaction, so the rollback journal on disk is the one SQLite itself wrote. Synthetic data only.
//   write <file> <marker> <journalMode>  BEGIN + uncommitted financial changes (pages spilled to the file), then waits.
//   wal   <file> <marker>                same in WAL mode.
//   recover <file> <marker>              read-write WITHOUT CREATE (URI mode=rw), rollback journal mode PERSIST, one read
//                                        of sqlite_master (SQLite rolls the hot journal back), then exits.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const [mode, file, marker, journalMode] = process.argv.slice(2);
const uri = target => 'file:' + target.split(path.sep).join('/') + '?mode=rw';

function uncommitted(db) {
  db.exec('PRAGMA cache_size=2');
  db.exec('BEGIN IMMEDIATE');
  db.exec("UPDATE accounts SET balance = balance + 1000000, name = name || ' (uncommitted)'");
  db.exec('DELETE FROM transactions WHERE id % 3 = 0');
  db.exec("INSERT INTO transactions(account_id, category_id, amount, occurred_on, note) SELECT account_id, category_id, amount * 7, '2026-11-21', 'uncommitted' FROM transactions LIMIT 500");
  db.exec('UPDATE financial_data_revision SET revision = revision + 99 WHERE id = 1');
  db.exec('PRAGMA user_version = 77');
}

if (mode === 'write') {
  const db = new DatabaseSync(uri(file));
  db.exec(`PRAGMA journal_mode=${journalMode}`);
  uncommitted(db);
  fs.writeFileSync(marker, 'ready');
  setInterval(() => {}, 1000);
} else if (mode === 'wal') {
  const db = new DatabaseSync(uri(file));
  db.exec('PRAGMA journal_mode=WAL');
  uncommitted(db);
  fs.writeFileSync(marker, 'ready');
  setInterval(() => {}, 1000);
} else if (mode === 'recover') {
  fs.writeFileSync(marker + '.started', 'started');
  try {
    const db = new DatabaseSync(uri(file));
    db.exec('PRAGMA journal_mode=PERSIST');
    db.prepare('SELECT count(*) AS n FROM sqlite_master').get();
    db.close();
    fs.writeFileSync(marker, JSON.stringify({ result: 'recovered' }));
  } catch (error) {
    fs.writeFileSync(marker, JSON.stringify({ result: 'error', errcode: error.errcode }));
  }
} else {
  throw new Error('unknown mode ' + mode);
}
