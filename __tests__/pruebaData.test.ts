// Module scope: keeps these helpers from clashing with globals declared by other test scripts.
export {};

const {Buffer} = require('node:buffer');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');

type Bytes = Uint8Array;
type Adb = (args: string[], input?: Bytes) => Bytes;
const {main} = require('../scripts/pruebaData') as {
  main: (argv: string[], options: {adb: Adb; print: (text: string) => void}) => void;
};

const EMULATOR = 'emulator-5554';
const DATABASE = 'databases/smartfin.db';
const LOCATION = 'no_backup/smartfin-database-location.json';
const RUN_AS = /^run-as com\.smartfin\.prueba sh -c '([^']*)'$/;
let work: string;
let sql: string;
let files: Map<string, Bytes>;
let calls: string[][];
let printed: string[];
let model: string;
/** Runs just before the given device command, to interfere with a run in progress. */
let interfere: ((command: string) => void) | undefined;

const sha = (bytes: Bytes) => createHash('sha1').update(bytes).digest('hex');
const copies = () => fs.readdirSync(os.tmpdir()).filter((name: string) => name.startsWith('smartfin-prueba-'));

/** adb on Windows: line endings are rewritten on the way out; CR and 0x1A are lost on the way in. */
const adb: Adb = (args, input) => {
  const sent = Buffer.from(input ?? '').toString('latin1');
  const received = device(args, sent.replace(/\r/g, '').split('\x1a')[0]);
  return Buffer.from(Buffer.from(received).toString('latin1').replace(/\n/g, '\r\n'), 'latin1');
};

/** The few device commands the script uses, over an in-memory app folder. Anything else fails the test. */
const device = (args: string[], input: string): Bytes => {
  calls.push(args);
  const command = args[4] ?? '';
  interfere?.(command);
  if (command === 'getprop ro.product.model') return Buffer.from(`${model}\n`);
  if (command === 'am force-stop com.smartfin.prueba') return Buffer.from('');
  if (command === 'pm clear com.smartfin.prueba') return Buffer.from('Success\n');
  const inner = RUN_AS.exec(command)?.[1];
  if (!inner) throw new Error(`Unexpected device command: ${command}`);
  const read = (name: string) => {
    const bytes = files.get(name);
    if (!bytes) throw new Error(`${name}: No such file`);
    return bytes;
  };
  const match = (pattern: RegExp) => pattern.exec(inner)?.slice(1) as [string, string, string, string, string] | undefined;
  let parts: ReturnType<typeof match>;
  if ((parts = match(/^sha1sum (.+?)( 2>\/dev\/null; true)?$/))) {
    const names = parts[0].split(' ').filter(name => files.has(name));
    return Buffer.from(names.map(name => `${sha(read(name))}  ${name}\n`).join(''));
  }
  if ((parts = match(/^rm -f (\S+) (\S+) (\S+) && cat (\S+) > (\S+)$/))) {
    parts.slice(0, 3).forEach(name => files.delete(name));
    files.set(parts[4], read(parts[3]));
    return Buffer.from('');
  }
  if ((parts = match(/^rm -f (\S+)$/))) {
    files.delete(parts[0]);
    return Buffer.from('');
  }
  if ((parts = match(/^base64 -d > (\S+)$/))) {
    files.set(parts[0], Buffer.from(input, 'base64'));
    return Buffer.from('');
  }
  if ((parts = match(/^base64 (\S+)$/)))
    return Buffer.from(Buffer.from(read(parts[0])).toString('base64').replace(/.{76}/g, '$&\n'));
  if ((parts = match(/^cat (\S+)$/))) return read(parts[0]);
  throw new Error(`Unexpected run-as command: ${inner}`);
};

const run = (...argv: string[]) => main(argv, {adb, print: text => printed.push(text)});
const apply = (text: string) => {
  fs.writeFileSync(sql, text);
  run('--serial', EMULATOR, 'apply', sql);
};
const names = () => {
  printed = [];
  run('--serial', EMULATOR, 'query', 'SELECT name FROM accounts ORDER BY id');
  return JSON.parse(printed[0] ?? '').map((row: {name: string}) => row.name);
};

let previousCopies: string[];
beforeEach(() => {
  previousCopies = copies();
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'smartfin-test-prueba-'));
  sql = path.join(work, 'edit.sql');
  // A WAL with committed rows that are not yet in the main file, as a stopped app can leave it.
  const source = path.join(work, 'source.db');
  const db = new DatabaseSync(source);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE transactions (id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id));
    INSERT INTO accounts VALUES (1, 'Cuenta sintética');`);
  files = new Map([
    [LOCATION, Buffer.from(JSON.stringify({activeGeneration: {status: 'active', fileName: 'smartfin.db'}}))],
    [DATABASE, fs.readFileSync(source)],
    [`${DATABASE}-wal`, fs.readFileSync(`${source}-wal`)],
  ]);
  db.close();
  calls = [];
  printed = [];
  model = 'CRT-NX3';
  interfere = undefined;
});
afterEach(() => {
  fs.rmSync(work, {recursive: true, force: true});
  // Whatever the outcome, no copy of the database is left behind, here or on the device.
  expect(copies().filter((name: string) => !previousCopies.includes(name))).toEqual([]);
  expect(files.has('cache/smartfin-prueba-staged.db')).toBe(false);
  // Every device command names the serial, and none can reach the real app.
  for (const args of calls) {
    expect(args.slice(0, 4)).toEqual(['-s', args[1], 'shell', '-T']);
    expect(args[4]).not.toMatch(/com\.smartfin(?!\.prueba\b)/);
  }
});

test.each([
  [['query', 'SELECT 1']],
  [['--serial', EMULATOR, '--serial', 'emulator-5556', 'clear']],
  [['--serial', '-e', 'clear']],
  [['--serial=', 'clear']],
  [['--serial', EMULATOR, '--package', 'com.smartfin', 'clear']],
  [['--serial', EMULATOR, 'clear', 'com.smartfin']],
  [['--serial', EMULATOR, 'pull', 'x']],
  [['--serial', EMULATOR]],
])('rejects %j without calling adb', argv => {
  expect(() => run(...argv)).toThrow();
  expect(calls).toEqual([]);
});

test('accepts the authorized phone and refuses any other physical device', () => {
  run('--serial', 'SYNTHETIC01', 'clear');
  expect(calls.map(args => args[4])).toContain('pm clear com.smartfin.prueba');
  calls = [];
  model = 'Pixel 9';
  expect(() => run('--serial', 'SYNTHETIC01', 'clear')).toThrow(/only an emulator or the CRT-NX3/);
  expect(calls).toHaveLength(1);
});

test('reads committed rows still in the WAL and never writes from query', () => {
  const before = new Map(files);
  expect(names()).toEqual(['Cuenta sintética']);
  expect(() => run('--serial', EMULATOR, 'query', 'DELETE FROM accounts')).toThrow(/readonly/);
  expect(files).toEqual(before);
});

test('applies the SQL over the same file, keeping earlier rows, and drops the old journals', () => {
  apply("INSERT INTO accounts VALUES (2, 'Otra');");
  expect(files.has(`${DATABASE}-wal`)).toBe(false);
  // Redirection into the existing path: replacing the file would change the inode the app has registered.
  expect(calls.some(args => args[4]?.endsWith(`cat cache/smartfin-prueba-staged.db > ${DATABASE}'`))).toBe(true);
  expect(names()).toEqual(['Cuenta sintética', 'Otra']);
});

test.each([
  ['invalid SQL', "INSERT INTO accounts VALUES (2, 'Otra'); INSERT INTO nowhere VALUES (1);", /no such table/],
  ['an orphan row', 'PRAGMA foreign_keys = OFF; INSERT INTO transactions VALUES (1, 99);', /foreign_key_check/],
  ['an open transaction', "BEGIN; INSERT INTO accounts VALUES (2, 'Otra');", /transaction open/],
  ['a copy elsewhere', "ATTACH 'elsewhere.db' AS other;", /not authorized/],
])('leaves the device untouched after %s', (_case, text, message) => {
  const before = new Map(files);
  expect(() => apply(text)).toThrow(message);
  expect(files).toEqual(before);
});

test('writes nothing when the app changed its database meanwhile', () => {
  interfere = command => {
    if (command.includes('base64 -d > cache/')) files.set(`${DATABASE}-wal`, Buffer.from('newer'));
  };
  const original = files.get(DATABASE);
  expect(() => apply("INSERT INTO accounts VALUES (2, 'Otra');")).toThrow(/meanwhile/);
  expect(files.get(DATABASE)).toBe(original);
});

test('a failure while writing is the error reported, even if the cleanup fails too', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  interfere = command => {
    if (command.includes('&& cat ') || command.includes("'rm -f cache/")) throw new Error('device offline');
  };
  expect(() => apply("INSERT INTO accounts VALUES (2, 'Otra');")).toThrow(/may be incomplete.*device offline/);
  interfere = command => {
    if (command.includes("'rm -f cache/")) throw new Error('device offline');
  };
  apply("INSERT INTO accounts VALUES (2, 'Otra');");
  expect(warn).toHaveBeenCalledTimes(2);
  warn.mockRestore();
  files.delete('cache/smartfin-prueba-staged.db');
});

test('refuses a database name that the app would not use', () => {
  files.set(LOCATION, Buffer.from(JSON.stringify({activeGeneration: {status: 'active', fileName: '../../com.smartfin/x.db'}})));
  expect(() => run('--serial', EMULATOR, 'query', 'SELECT 1')).toThrow(/not ready/);
});
