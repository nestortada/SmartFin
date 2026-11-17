// C3A r6: initialization of the installed SQLite driver in the Android harness (phasec3a-driver-open-existing).
// Runs the REAL JS of react-native-sqlite-storage 6.0.1 (sqlite.js + lib/sqlite.core.js, unmodified) over a fake native
// SQLite module whose answers arrive on setImmediate, like the bridge. The first record of the campaign is executed from
// the harness source itself (scripts/c3a/phaseC3AHarness.js). Capa: Node. Kotlin, the patched SQLitePlugin.java and Hermes
// are NOT exercised here: the device run of the campaign remains the only proof on the real driver.
type Fs = { readFileSync: (f: string, e: 'utf8') => string };
const fs = require('node:fs') as Fs;
const vm = require('node:vm') as { runInThisContext: (source: string) => unknown };
export {};

type Callback = (...args: unknown[]) => unknown;
type Receiver = (value: never) => void;
type Connection = {
  executeSql: (sql: string, params?: unknown[], ok?: Callback, error?: Callback) => unknown;
  close: (ok?: Callback, error?: Callback) => unknown;
};
type Driver = {
  openDatabase: (params: object, ok?: Receiver, error?: Receiver) => unknown;
  enablePromise: (enable: boolean) => void;
};
type Core = { SQLitePlugin: { prototype: { openDBs: Record<string, unknown>; executeSql: Callback; close: Callback } } };
type Runtime = {
  open: (name: string, extra?: object) => Promise<Connection>;
  withPromiseRuntime: <T>(body: (open: Runtime['open']) => Promise<T>) => Promise<T>;
  mode: () => string;
  openConnections: () => string[];
  events: string[];
};
type Batch = { dbargs: { dbname: string }; executes: Array<{ sql: string }> };

const HARNESS = fs.readFileSync('scripts/c3a/phaseC3AHarness.js', 'utf8');
const RUNTIME_SOURCE = fs.readFileSync('scripts/c3a/phaseC3ADriverRuntime.js', 'utf8');
const { createDriverRuntime } = require('../scripts/c3a/phaseC3ADriverRuntime') as {
  createDriverRuntime: (driver: Driver) => Runtime;
};

const code = (text: string) => text.replace(/\/\/.*$/gm, '');
const TRY_CATCH = /\bcatch\s*(\(\s*\w+\s*\))?\s*\{/;
const between = (text: string, start: string, end: string) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw Error('Marker not found: ' + start);
  return text.slice(from, to);
};

/** Fresh copy of the real driver (module registry isolated) over a fake native module; every call is logged in order. */
function loadDriver(options: { holdBatches?: boolean; failClose?: boolean } = {}) {
  const log: string[] = [];
  const files = new Set<string>();
  const tables = new Map<string, Set<string>>();
  const nativeOpen = new Set<string>();
  const held: Array<() => void> = [];
  const executeSqlArity: number[] = [];
  const later = (fn: () => void) => setImmediate(fn);
  const native = {
    open(o: { name: string; smartfinOpenExisting?: boolean }, ok: Callback, error: Callback) {
      log.push('native.open:' + o.name);
      later(() => {
        // Patched SQLitePlugin.java (C3A r2): a missing file with smartfinOpenExisting is refused and never created.
        if (o.smartfinOpenExisting === true && !files.has(o.name)) { error('SmartFin: registered database missing'); return; }
        files.add(o.name);
        nativeOpen.add(o.name);
        ok('Database opened');
      });
    },
    close(o: { path: string }, ok: Callback, error: Callback) {
      log.push('native.close:' + o.path);
      later(() => {
        if (options.failClose) { error('synthetic close failure'); return; }
        if (!nativeOpen.delete(o.path)) { error('database not open'); return; }
        ok('Database closed');
      });
    },
    backgroundExecuteSqlBatch(o: Batch, ok: Callback) {
      const name = o.dbargs.dbname;
      log.push('native.batch:' + name);
      const answer = () => {
        log.push('native.batch-answered:' + name);
        ok(o.executes.map(({ sql }) => {
          const known = tables.get(name) ?? new Set<string>();
          tables.set(name, known);
          if (sql === 'CREATE TABLE IF NOT EXISTS t(id INTEGER)') known.add('t');
          const rows = sql === "SELECT count(*) AS n FROM sqlite_master WHERE name='t'" ? [{ n: known.has('t') ? 1 : 0 }] : [];
          return { type: 'success', result: { rows, rowsAffected: 0 } };
        }));
      };
      if (options.holdBatches) held.push(answer);
      else later(answer);
    },
  };
  let driver: Driver | undefined;
  let core: Core | undefined;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ NativeModules: { SQLite: native } }));
    core = jest.requireActual('react-native-sqlite-storage/lib/sqlite.core.js') as Core;
    // Counts the arguments reaching the ORIGINAL executeSql: 4 with one promise wrapper, 6 with two. Installed before
    // sqlite.js captures its originals, so it sits below every wrapper.
    const original = core.SQLitePlugin.prototype.executeSql;
    core.SQLitePlugin.prototype.executeSql = function counted(this: unknown, ...args: unknown[]) {
      executeSqlArity.push(args.length);
      return original.apply(this, args);
    };
    driver = jest.requireActual('react-native-sqlite-storage') as Driver;
  });
  const realEnable = driver!.enablePromise;
  driver!.enablePromise = (enable: boolean) => { log.push('enablePromise(' + enable + ')'); realEnable.call(driver, enable); };
  return { driver: driver!, core: core!, log, files, nativeOpen, held, executeSqlArity };
}

/** The harness's first record of phasec3a-driver-open-existing, evaluated from its own source with stubbed natives. */
function harnessRecordOne(env: ReturnType<typeof loadDriver>, runtime: Runtime) {
  const body = between(HARNESS, "await d.record('driver-reports-only-generic-open-failure', ", "\n  await d.record('registered-database-lost");
  const callback = body.slice("await d.record('driver-reports-only-generic-open-failure', ".length).replace(/\);\s*$/, '');
  const refusal = between(HARNESS, 'async function refusal(operation) {', '\nasync function runFresh');
  const canonical = between(HARNESS, 'const canonical = value =>', '\n\n');
  const check = between(HARNESS, 'const check = (condition, message) =>', '\n');
  const c3a = { arrange: async (kind: string) => { env.log.push('arrange:' + kind); if (kind === 'reset') env.files.clear(); return '{}'; } };
  const state = async () => ({ files: [...env.files] });
  type Factory = (...deps: unknown[]) => () => Promise<Record<string, unknown>>;
  // Error is the test realm's (the driver's errors are created there), so the harness's instanceof checks keep their meaning.
  const factory = vm.runInThisContext(`(function (c3a, state, driverRuntime, Error) {
${check}\n${canonical}\n${refusal}\nreturn (${callback});\n})`) as Factory;
  return factory(c3a, state, runtime, Error)();
}

describe('C3A r6 — reproducción del fallo r5 con el driver real', () => {
  test('en el runtime de callbacks executeSql y close devuelven undefined; con la transacción en curso, close() llama a su callback de error ausente (TypeError, lib/sqlite.core.js:302)', async () => {
    const env = loadDriver({ holdBatches: true });
    // r5 sequence (copied verbatim from the r5 harness: open helper over the named openDatabase import, no enablePromise).
    const open = (name: string, extra = {}) => new Promise<Connection>((resolve, reject) => {
      const provisional = env.driver.openDatabase({ name, location: 'default', ...extra }, resolve, reject);
      Promise.resolve(provisional).catch(reject);
    });
    const created = await open('c3a-existing.db');
    const pending = created.executeSql('CREATE TABLE IF NOT EXISTS t(id INTEGER)');
    expect(pending).toBeUndefined();
    // On Hermes the await continuation is queued behind the driver's setImmediate that starts the transaction; this
    // reproduces that order. The native batch has not answered yet: the CREATE transaction is in progress.
    await new Promise<void>(resolve => setImmediate(() => resolve()));
    expect(env.log).toEqual(['native.open:c3a-existing.db', 'native.batch:c3a-existing.db']);
    expect(env.held).toHaveLength(1);
    expect(() => created.close()).toThrow(TypeError);
    expect(env.log).not.toContain('native.close:c3a-existing.db');
    expect(env.nativeOpen.has('c3a-existing.db')).toBe(true); // the connection stays open: the resource r5 leaked
    env.held.splice(0).forEach(answer => answer());
  });
});

describe('C3A r6 — primer registro de la campaña ejecutado desde el arnés', () => {
  test('enablePromise(true) antes de la primera apertura; rechazo genérico sin crear el archivo; cierre completo; runtime devuelto', async () => {
    const env = loadDriver();
    const runtime = createDriverRuntime(env.driver);
    const result = await harnessRecordOne(env, runtime);
    expect(env.log).toEqual([
      'arrange:reset',
      'enablePromise(true)',
      'native.open:c3a-missing.db',
      'native.open:c3a-existing.db',
      'native.batch:c3a-existing.db',
      'native.batch-answered:c3a-existing.db',
      'native.close:c3a-existing.db',
      'native.open:c3a-existing.db',
      'native.batch:c3a-existing.db',
      'native.batch-answered:c3a-existing.db',
      'native.close:c3a-existing.db',
      'enablePromise(false)',
      'arrange:reset',
    ]);
    expect(result).toEqual({
      missing: 'Could not open database', code: 0, files: [],
      driverRuntime: ['enablePromise(true)', 'open:c3a-missing.db', 'open:c3a-existing.db', 'open:c3a-existing.db', 'enablePromise(false)'],
      runtimeAfter: 'callback',
    });
    // No connection, open handle or transaction left by the probe.
    expect(Object.keys(env.core.SQLitePlugin.prototype.openDBs)).toEqual([]);
    expect(env.nativeOpen.size).toBe(0);
    expect(env.held).toHaveLength(0);
  });

  test('después del registro, el enablePromise(true) único de producción envuelve el driver una sola vez', async () => {
    const env = loadDriver();
    const runtime = createDriverRuntime(env.driver);
    await harnessRecordOne(env, runtime);
    env.driver.enablePromise(true); // sqliteDatabase.ts: once per process (promiseRuntimeEnabled)
    const db = await runtime.open('c3a-other.db');
    env.executeSqlArity.length = 0;
    await db.executeSql('SELECT 1');
    expect(env.executeSqlArity).toEqual([4]);
    await db.close();
  });

  test('control: sin devolver el runtime, el enablePromise(true) de producción envolvería el driver dos veces', async () => {
    const env = loadDriver();
    env.driver.enablePromise(true);
    env.driver.enablePromise(true);
    const db = await new Promise<Connection>((resolve, reject) => { env.driver.openDatabase({ name: 'x.db', location: 'default' }, resolve, reject); });
    env.executeSqlArity.length = 0;
    await db.executeSql('SELECT 1');
    expect(env.executeSqlArity).toEqual([6]);
  });

  test('si producción ya activó el runtime, el arnés lo usa sin volver a llamar a enablePromise ni restaurarlo', async () => {
    const env = loadDriver();
    const runtime = createDriverRuntime(env.driver);
    env.driver.enablePromise(true);
    const result = await harnessRecordOne(env, runtime);
    expect(env.log.filter(line => line.startsWith('enablePromise'))).toEqual(['enablePromise(true)']);
    expect(result.driverRuntime).toEqual(['promise-runtime-present', 'open:c3a-missing.db', 'open:c3a-existing.db', 'open:c3a-existing.db']);
    expect(result.runtimeAfter).toBe('promise');
  });
});

describe('C3A r6 — la inicialización no puede eliminarse ni desplazarse', () => {
  test('una apertura directa fuera de la sección se rechaza antes de llegar al nativo', async () => {
    const env = loadDriver();
    const runtime = createDriverRuntime(env.driver);
    await expect(runtime.open('c3a-existing.db')).rejects.toThrow('Direct driver open outside the promise runtime (callback)');
    expect(env.log).toEqual([]);
  });

  test('si enablePromise no instala el runtime de promesas, la sección falla antes de abrir', async () => {
    const env = loadDriver();
    const runtime = createDriverRuntime(env.driver);
    env.driver.enablePromise = () => { env.log.push('enablePromise(noop)'); };
    await expect(harnessRecordOne(env, runtime)).rejects.toThrow('enablePromise(true) did not install the promise runtime');
    expect(env.log.some(line => line.startsWith('native.'))).toBe(false);
  });

  test('un error de cierre llega al registro sin ocultarse y el runtime se devuelve igualmente', async () => {
    const env = loadDriver({ failClose: true });
    const runtime = createDriverRuntime(env.driver);
    // Driver characteristic (unchanged, not corrected here): CallbackContext.error(String) invokes the JS callback with ONE
    // argument and lib/sqlite.core.js close() forwards the SECOND (myerror(t, e) -> error(e)), so the promise rejects with
    // undefined. The record still fails: the rejection is never swallowed.
    await expect(harnessRecordOne(env, runtime)).rejects.toBeUndefined();
    expect(env.log).toContain('native.close:c3a-existing.db');
    expect(env.log[env.log.length - 1]).toBe('enablePromise(false)');
    expect(runtime.mode()).toBe('callback');
  });

  test('estático: el arnés no abre el driver por su cuenta ni llama a enablePromise; orden de inicialización en la campaña', () => {
    expect(HARNESS).not.toMatch(/import \{[^}]*openDatabase[^}]*\} from 'react-native-sqlite-storage'/);
    // Only the runtime module calls the driver's enablePromise; the harness merely reads its event names ('enablePromise(true)').
    expect(code(HARNESS)).not.toMatch(/(^|[^'\w])enablePromise\s*\(/m);
    expect(code(HARNESS)).not.toMatch(/\benablePromise\b(?!\((true|false)\)')/);
    expect(code(HARNESS).match(/\bopenDatabase\(/g)).toBeNull();
    expect(HARNESS).toContain("import {createDriverRuntime} from './phaseC3ADriverRuntime';");
    const runtimeAt = HARNESS.indexOf('const driverRuntime = createDriverRuntime(sqliteDriver);');
    expect(runtimeAt).toBeGreaterThan(HARNESS.indexOf('sqliteDriver.openDatabase = function phaseC3AOpenDatabase'));
    expect(runtimeAt).toBeLessThan(HARNESS.indexOf('async function runDriverOpenExisting(d) {'));
    const campaign = between(HARNESS, 'async function runDriverOpenExisting(d) {', '\nasync function runStale(d) {');
    const first = between(campaign, "'driver-reports-only-generic-open-failure'", "'registered-database-lost");
    expect(first.indexOf('driverRuntime.withPromiseRuntime(async open => {')).toBeGreaterThan(0);
    expect(first.indexOf('driverRuntime.withPromiseRuntime(')).toBeLessThan(first.indexOf("open('c3a-missing.db'"));
    expect(first).toContain('await created.close();');
    expect(first).toContain('await existing.close();');
    expect(code(first)).not.toMatch(TRY_CATCH);
    const lost = between(campaign, "'registered-database-lost-between-resolution-and-open'", "'registered-database-corrupted");
    expect(lost.indexOf('await d.seed();')).toBeLessThan(lost.indexOf("driverRuntime.open('c3a-other.db')"));
    expect(lost).toContain('await other.close();');
  });

  test('estático: el módulo usa el enablePromise real del driver instalado y no captura errores', () => {
    expect(RUNTIME_SOURCE).toContain('driver.enablePromise(true);');
    expect(RUNTIME_SOURCE).toContain('driver.enablePromise(false);');
    expect(code(RUNTIME_SOURCE)).not.toMatch(TRY_CATCH);
    // The only .catch forwards the provisional promise's rejection to the same reject (no value is replaced).
    expect(code(RUNTIME_SOURCE).match(/\.catch\(/g)).toEqual(['.catch(']);
    expect(code(RUNTIME_SOURCE)).toContain('Promise.resolve(provisional).catch(reject);');
    expect(code(RUNTIME_SOURCE)).not.toMatch(/\bimport\b|require\(/);
  });

  test('estático: ni el arnés ni el módulo cargan un subarchivo del driver (el workspace solo mapea el nombre del paquete a vendor/sqlite)', () => {
    // scripts/c3a workspace metro.config.js resolves ONLY 'react-native-sqlite-storage' to vendor/sqlite/sqlite.js; a subpath
    // would load another copy of lib/sqlite.core.js from node_modules, unrelated to the driver production uses.
    expect(code(HARNESS)).not.toMatch(/react-native-sqlite-storage\//);
    expect(code(RUNTIME_SOURCE)).not.toMatch(/react-native-sqlite-storage/);
    expect(code(HARNESS).match(/require\('react-native-sqlite-storage'\)/g)).toEqual(["require('react-native-sqlite-storage')"]);
  });

  test('el runtime se lee solo del objeto driver recibido: otra copia del driver no altera la detección ni las conexiones', async () => {
    const env = loadDriver();
    const other = loadDriver();
    const runtime = createDriverRuntime(env.driver);
    other.driver.enablePromise(true);
    expect(runtime.mode()).toBe('callback');
    const result = await harnessRecordOne(env, runtime);
    expect(result.driverRuntime).toEqual(['enablePromise(true)', 'open:c3a-missing.db', 'open:c3a-existing.db', 'open:c3a-existing.db', 'enablePromise(false)']);
    expect(runtime.openConnections()).toEqual([]);
    expect(other.log.filter(line => line.startsWith('native.'))).toEqual([]);
  });
});
