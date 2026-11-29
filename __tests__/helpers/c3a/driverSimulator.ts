// C3A r5 (D-5): Node stand-in for react-native-sqlite-storage 6.0.1 as it behaves on the device: the promise runtime of
// sqlite.js, lib/sqlite.core.js and the patched SQLitePlugin.java (C3A r2). Every route is listed in driverFidelity.json,
// whose pinned hashes are checked by __tests__/driverSimulatorFidelityC3AR5.test.ts.
//
// Rule: this simulator NEVER transmits information the real driver does not. In particular the native exception message
// of a failed open only reaches `nativeLog` (the logcat stand-in); JavaScript receives Error('Could not open database').
import type { SmartFinSQLiteDatabase } from '../../../src/database/sqliteDatabase';

type Fs = { existsSync: (f: string) => boolean; statSync: (f: string) => { isFile: () => boolean; size: number };
  readFileSync: (f: string) => Uint8Array; writeFileSync: (f: string, d: Uint8Array) => void };
const fs = require('node:fs') as Fs;
const { join } = require('node:path') as { join: (...p: string[]) => string };

/** A real node:sqlite connection behind the simulated native DBRunner (the realSQLite fixture). */
export type NativeConnection = { database: SmartFinSQLiteDatabase; close: () => void };
export type OpenParams = { name?: unknown; location?: string; smartfinOpenExisting?: boolean; createFromLocation?: unknown };
export type DriverEnvironment = {
  directory: string;
  /** Opens the real SQLite file (only called once the simulated native layer decided the open succeeds). */
  connect: (name: string, file: string) => NativeConnection;
  /** CREATE_IF_NECESSARY created the file: lets the test record its physical identity. */
  onCreate?: (name: string) => void;
  /** Injected native exception for the next open of `name` (permission, I/O, lock...): its message never reaches JS. */
  nativeFailure?: (name: string) => string | null;
  /** Runs right before the native open of `name` (the resolution → open race of the tests). */
  beforeNativeOpen?: (name: string, openExisting: boolean) => void;
  onSql?: (sql: string) => void;
  /** The native open of `name` never answers (a lost receipt): neither callback is ever called. */
  stallNativeOpen?: (name: string) => boolean;
  /** Defense-in-depth tests only: a driver WITHOUT the C3A patch (ignores smartfinOpenExisting and creates the file). */
  ignoreOpenExisting?: () => boolean;
};

const SQLITE_HEADER = 'SQLite format 3\u0000';
const never = <T>() => new Promise<T>(() => undefined);
const nextTick = (operation: () => void) => setImmediate(operation);
/** lib/sqlite.core.js newSQLError(message): an Error whose code is 0. */
function newSQLError(message: string): Error & { code: number } {
  return Object.assign(new Error(message), { code: 0 });
}

export function createDriverSimulator(env: DriverEnvironment) {
  /** SQLitePlugin.prototype.openDBs (shared by every JS handle). */
  const openDBs: Record<string, 'INIT' | 'OPEN'> = {};
  /** SQLitePlugin.java dbrmap: native DBRunner per name and its connection (null once the runner thread failed). */
  const runners = new Map<string, NativeConnection | null>();
  const waiting = new Map<string, Array<(ok: boolean) => void>>();
  const control = {
    /** logcat stand-in: native messages that JavaScript never receives. */
    nativeLog: [] as string[],
    opens: [] as { name: string; openExisting: boolean }[],
    openDBs,
    runners,
    /** O4: keep a failed DBRunner registered (the window before dbrmap.remove). */
    runnerLingers: false,
    /** C4: the next native close fails. */
    failNextNativeClose: false,
    transactionInProgress: new Set<string>(),
  };

  /** Patched SQLitePlugin.java openDatabase: throws the native exception, or returns the opened connection. */
  function nativeOpen(name: string, params: OpenParams): NativeConnection {
    const asset = params.createFromLocation !== undefined && params.createFromLocation !== null && params.createFromLocation !== false;
    const openExisting = params.smartfinOpenExisting === true && !asset && !env.ignoreOpenExisting?.();
    const injected = env.nativeFailure?.(name);
    if (injected) throw new Error(injected);
    const file = join(env.directory, name);
    const exists = fs.existsSync(file);
    if (openExisting && !(exists && fs.statSync(file).isFile()))
      throw new Error('java.lang.Exception: SmartFin: registered database missing; not created');
    if (!exists) { fs.writeFileSync(file, new Uint8Array(0)); env.onCreate?.(name); } // CREATE_IF_NECESSARY
    else if (fs.statSync(file).isFile()) {
      const bytes = fs.readFileSync(file);
      // Android's SQLiteDatabase.openDatabase runs PRAGMAs at open: a non-empty non-SQLite file is "file is not a database".
      if (bytes.length > 0 && (bytes.length < 16 || String.fromCharCode(...Array.from(bytes.subarray(0, 16))) !== SQLITE_HEADER))
        throw new Error('android.database.sqlite.SQLiteDatabaseCorruptException: file is not a database (code 26)');
    } else throw new Error('android.database.sqlite.SQLiteCantOpenDatabaseException: unknown error (code 14)');
    return env.connect(name, file);
  }

  function settleWaiting(name: string, ok: boolean) {
    const queue = waiting.get(name) ?? [];
    waiting.delete(name);
    for (const resume of queue) resume(ok);
  }

  function makeHandle(name: string): SmartFinSQLiteDatabase {
    const connection = () => runners.get(name) ?? null;
    const run = async (sql: string, values?: unknown[]) => {
      if (!(name in openDBs)) return never<never>(); // S3: '[stuck]' until the database is opened again
      if (openDBs[name] === 'INIT') {
        const ok = await new Promise<boolean>(resume => waiting.set(name, [...(waiting.get(name) ?? []), resume]));
        if (!ok) return never<never>(); // S3: the queued executeSql has no error callback
      }
      const native = connection();
      if (!native) return never<never>(); // S2: batch error 'database not open' is only logged
      env.onSql?.(sql);
      try { return await native.database.executeSql(sql, values as never); }
      catch (error) {
        // S1: the native result carries only `message`; newSQLError keeps the plain object and sets code 0.
        const message = error && typeof error === 'object' && 'message' in error ? String((error as { message: unknown }).message) : String(error);
        throw { message, code: 0 };
      }
    };
    const transaction = async (operation: Parameters<SmartFinSQLiteDatabase['transaction']>[0]) => {
      // T1: WebSQL transaction semantics are delegated to the realSQLite fixture (see driverFidelity.json).
      if (!(name in openDBs)) return never<never>();
      const native = connection();
      if (!native) return never<never>();
      control.transactionInProgress.add(name);
      try { return await (native.database.transaction as (op: typeof operation) => Promise<unknown>)(operation); }
      finally { control.transactionInProgress.delete(name); }
    };
    const close = () => new Promise<unknown[]>((resolve, reject) => {
      if (!(name in openDBs)) { nextTick(() => reject('cannot close: database is not open')); return; } // C2: a string
      if (control.transactionInProgress.has(name)) {
        reject(newSQLError('database cannot be closed while a transaction is in progress')); return; // C3
      }
      delete openDBs[name];
      nextTick(() => {
        if (control.failNextNativeClose) { control.failNextNativeClose = false; reject(undefined); return; } // C4
        if (!runners.has(name)) { resolve([undefined]); return; } // closeDatabase without runner: 'database closed'
        const native = runners.get(name);
        // A dead runner (thread exited after a failed open) never takes the close query: the close never settles.
        if (native === null) return;
        runners.delete(name);
        try { native?.close(); } catch { /* already closed */ }
        resolve([undefined]); // C1
      });
    });
    return { dbname: name, executeSql: run, transaction, readTransaction: transaction, close } as unknown as SmartFinSQLiteDatabase;
  }

  /** Promise runtime of SQLiteFactory.openDatabase (returnValueExpected=true): the provisional promise resolves with
   *  the handle before the native open; readiness and failure only reach the success/error callbacks. */
  function openDatabase(params: OpenParams, success?: (db: SmartFinSQLiteDatabase) => void, error?: (e: unknown) => void) {
    return new Promise<SmartFinSQLiteDatabase>(resolve => {
      if (!(params && params.name)) throw newSQLError('Cannot create a SQLitePlugin db instance without a db name'); // O5
      if (typeof params.name !== 'string') throw newSQLError('sqlite plugin database name must be a string'); // O5
      const name = params.name;
      const handle = makeHandle(name);
      if (openDBs[name] === 'OPEN') { nextTick(() => success?.(handle)); resolve(handle); return; } // O2
      openDBs[name] = 'INIT';
      const openExisting = params.smartfinOpenExisting === true;
      control.opens.push({ name, openExisting });
      if (runners.has(name)) {
        // O4: SQLitePlugin.startDatabase answers 'database started' without opening anything.
        nextTick(() => {
          if (name in openDBs) openDBs[name] = 'OPEN'; success?.(handle); settleWaiting(name, true);
          // The dying runner removes itself shortly after: from then on its SQL is answered by nobody (S2).
          nextTick(() => { if (runners.get(name) === null) runners.delete(name); });
        });
        resolve(handle); return;
      }
      runners.set(name, null);
      if (env.stallNativeOpen?.(name)) { resolve(handle); return; }
      nextTick(() => {
        try {
          env.beforeNativeOpen?.(name, openExisting);
          const native = nativeOpen(name, params);
          runners.set(name, native);
          if (name in openDBs) openDBs[name] = 'OPEN';
          success?.(handle);
          settleWaiting(name, true);
        } catch (failure) {
          control.nativeLog.push("Can't open database." + String((failure as Error).message ?? failure));
          // O3: openerrorcb discards the native message. DBRunner.run posts the error, then dbrmap.remove(name) runs on the
          // native thread right away, so JavaScript normally reacts after the removal; runnerLingers models the race.
          error?.(newSQLError('Could not open database'));
          delete openDBs[name];
          settleWaiting(name, false);
          if (!control.runnerLingers && runners.get(name) === null) runners.delete(name);
        }
      });
      resolve(handle);
    });
  }

  return { openDatabase, control };
}
