'use strict';
// Integrity before migrations (tests only): child process killed for real while it holds an open SQLite transaction, so
// the rollback journal (or WAL) left on disk is the one SQLite itself wrote. Synthetic data only.
//   <file> <marker> <statements.json>   read-write WITHOUT CREATE (URI mode=rw), BEGIN IMMEDIATE, the statements
//                                         (pages spilled to the database file), marker written, then waits to be killed.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const [file, marker, statementsFile] = process.argv.slice(2);
const statements = JSON.parse(fs.readFileSync(statementsFile, 'utf8'));
const db = new DatabaseSync('file:' + file.split(path.sep).join('/') + '?mode=rw');
db.exec('PRAGMA cache_size=2');
db.exec('BEGIN IMMEDIATE');
for (const sql of statements) db.exec(sql);
fs.writeFileSync(marker, 'ready');
setInterval(() => {}, 1000);
