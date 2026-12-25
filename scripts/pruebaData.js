/**
 * Synthetic data for the test app (docs: CLAUDE.md, "Datos sintéticos en la app de prueba").
 *
 *   node scripts/pruebaData.js --serial <serial> query "SELECT ..."   read only, prints JSON
 *   node scripts/pruebaData.js --serial <serial> apply <file.sql>     edits the active database
 *   node scripts/pruebaData.js --serial <serial> clear                deletes ALL the app data (Gemini key included)
 *
 * query runs only the first statement. ATTACH and VACUUM are refused. If apply is killed while it writes, the database
 * may be incomplete: use clear before opening the app.
 *
 * The package is fixed on purpose: com.smartfin (real data) must never be reachable from here, so do not add an option
 * for it. query and apply need the debuggable `prueba` build, because run-as only enters debuggable apps.
 */
const {Buffer} = require('node:buffer');
const {spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {parseArgs} = require('node:util');

const PACKAGE = 'com.smartfin.prueba';
const PHONE_MODEL = 'CRT-NX3'; // The owner's Honor: the only physical device authorized.
const LOCATION = 'no_backup/smartfin-database-location.json';
const STAGED = 'cache/smartfin-prueba-staged.db';
const DATABASE_FILE = /^smartfin(-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})?\.db$/;
const WORK_PREFIX = 'smartfin-prueba-';
const USAGE = 'Usage: node scripts/pruebaData.js --serial <serial> query "<one statement>" | apply <file.sql, no VACUUM> | clear';

const sha1 = bytes => createHash('sha1').update(bytes).digest('hex');

function parse(argv) {
  // strict: any other option (for example --package) is an error.
  const {values, positionals} = parseArgs({
    args: argv,
    options: {serial: {type: 'string', multiple: true}},
    allowPositionals: true,
  });
  const [command, argument] = positionals;
  const operands = {query: 2, apply: 2, clear: 1}[command];
  if (values.serial?.length !== 1 || !/^[A-Za-z0-9][\w.:-]*$/.test(values.serial[0]) || positionals.length !== operands)
    throw new Error(USAGE);
  return {serial: values.serial[0], command, argument};
}

function spawnAdb(args, input) {
  const result = spawnSync('adb', args, {input, maxBuffer: 1024 ** 3, timeout: 120000, windowsHide: true});
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`adb failed (${result.status}): ${result.stderr.toString().trim() || result.stdout.toString().trim()}`);
  return result.stdout;
}

function connect(serial, adb) {
  // Text only: adb on Windows rewrites line endings and stops the input at 0x1A, hence base64 for the database.
  const shell = (command, input) => adb(['-s', serial, 'shell', '-T', command], input);
  if (!/^emulator-\d+$/.test(serial)) {
    const model = shell('getprop ro.product.model').toString().trim();
    if (model !== PHONE_MODEL) throw new Error(`${serial} is "${model}": only an emulator or the ${PHONE_MODEL} is authorized`);
  }
  return {
    stopApp: () => shell(`am force-stop ${PACKAGE}`),
    clear: () => {
      const answer = shell(`pm clear ${PACKAGE}`).toString().trim();
      if (answer !== 'Success') throw new Error(`pm clear: ${answer}`);
    },
    // Commands are built only from constants and names checked against DATABASE_FILE: nothing to escape.
    runAs: (command, input) => shell(`run-as ${PACKAGE} sh -c '${command}'`, input),
  };
}

function activeDatabase(device) {
  let active;
  try {
    active = JSON.parse(device.runAs(`cat ${LOCATION}`).toString()).activeGeneration;
  } catch (error) {
    throw new Error(`No readable database in ${PACKAGE}: install the prueba build and open it once (${error.message})`);
  }
  if (active?.status !== 'active' || !DATABASE_FILE.test(active.fileName))
    throw new Error('The database is not ready: open the app once and wait for the start screen');
  return `databases/${active.fileName}`;
}

/** SHA-1 (Android 7 has no sha256sum) of the database and of the journals that exist, by suffix. */
function fingerprint(device, database) {
  const files = ['', '-wal', '-journal'].map(suffix => database + suffix).join(' ');
  const lines = device.runAs(`sha1sum ${files} 2>/dev/null; true`).toString().trim().split(/\r?\n/);
  const hashes = Object.fromEntries(lines.map(line => {
    const [hash, file = ''] = line.trim().split(/\s+/);
    return [file.slice(database.length), hash];
  }));
  if (!/^[0-9a-f]{40}$/.test(hashes[''])) throw new Error(`${database} is missing on the device`);
  return hashes;
}

function openCopy(file) {
  const {DatabaseSync, constants} = require('node:sqlite');
  const db = new DatabaseSync(file);
  // ATTACH (also used by VACUUM INTO) could write a copy outside the temporary folder.
  db.setAuthorizer(action => (action === constants.SQLITE_ATTACH ? constants.SQLITE_DENY : constants.SQLITE_OK));
  return db;
}

function query(file, sql) {
  const db = openCopy(file);
  try {
    db.exec('PRAGMA query_only = ON');
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

function edit(file, sql) {
  const db = openCopy(file);
  try {
    // Only a disposable copy: durability is not needed and a large load is much faster.
    db.exec('PRAGMA synchronous = OFF');
    db.exec(sql);
    if (db.isTransaction) throw new Error('The SQL leaves a transaction open');
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') throw new Error('integrity_check failed');
    const orphans = db.prepare('PRAGMA foreign_key_check').all();
    if (orphans.length) throw new Error(`foreign_key_check: ${orphans.length} rows, first ${JSON.stringify(orphans[0])}`);
  } finally {
    db.close();
  }
  if (fs.existsSync(`${file}-wal`)) throw new Error('The copy still has a WAL after closing it');
}

function push(device, database, file, before) {
  const bytes = fs.readFileSync(file);
  try {
    device.runAs(`base64 -d > ${STAGED}`, bytes.toString('base64'));
    const staged = device.runAs(`sha1sum ${STAGED}`).toString().slice(0, 40);
    if (staged !== sha1(bytes)) throw new Error('The copy sent to the device is not identical');
    device.stopApp();
    if (JSON.stringify(fingerprint(device, database)) !== JSON.stringify(before))
      throw new Error('The app changed its database meanwhile: nothing was written, run it again');
    // Same inode on purpose: the app registers device:inode and refuses a replaced file (FILE_IDENTITY_MISMATCH).
    try {
      device.runAs(`rm -f ${database}-wal ${database}-shm ${database}-journal && cat ${STAGED} > ${database}`);
      if (fingerprint(device, database)[''] !== sha1(bytes)) throw new Error('it is not the edited one');
    } catch (error) {
      throw new Error(`The database on the device may be incomplete, do not open the app and use clear: ${error.message}`);
    }
  } finally {
    // A failure here must not hide the error above, nor report an edit that did succeed as failed.
    try {
      device.runAs(`rm -f ${STAGED}`);
    } catch (error) {
      console.warn(`${STAGED} was not removed from the device: ${error.message}`);
    }
  }
}

/** Removes copies left by a run that was killed; the age spares a run in progress on another device. */
function sweepOldCopies() {
  for (const name of fs.readdirSync(os.tmpdir()).filter(entry => entry.startsWith(WORK_PREFIX))) {
    const folder = path.join(os.tmpdir(), name);
    try {
      if (Date.now() - fs.statSync(folder).mtimeMs > 3600000) fs.rmSync(folder, {recursive: true, force: true});
    } catch (error) {
      console.warn(`Old copy not removed: ${folder} (${error.message})`);
    }
  }
}

function main(argv, {adb = spawnAdb, print = console.log} = {}) {
  const {serial, command, argument} = parse(argv);
  const sql = command === 'apply' ? fs.readFileSync(argument, 'utf8') : argument;
  sweepOldCopies();
  const device = connect(serial, adb);
  if (command === 'clear') {
    device.clear();
    print(`${PACKAGE} cleared on ${serial}`);
    return;
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), WORK_PREFIX));
  try {
    const inRepo = path.relative(path.resolve(__dirname, '..'), work);
    if (!inRepo.startsWith('..') && !path.isAbsolute(inRepo)) throw new Error('The temporary folder is inside the repository');
    device.stopApp();
    const database = activeDatabase(device);
    const before = fingerprint(device, database);
    const copy = path.join(work, 'copy.db');
    for (const [suffix, hash] of Object.entries(before)) {
      const bytes = Buffer.from(device.runAs(`base64 ${database}${suffix}`).toString(), 'base64');
      if (sha1(bytes) !== hash) throw new Error('The copy read from the device is not identical');
      fs.writeFileSync(copy + suffix, bytes);
    }
    if (command === 'query') {
      print(JSON.stringify(query(copy, sql), null, 2));
      return;
    }
    edit(copy, sql);
    push(device, database, copy, before);
    print(`${argument} applied to ${PACKAGE} on ${serial}`);
  } finally {
    fs.rmSync(work, {recursive: true, force: true});
  }
}

module.exports = {main};

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
