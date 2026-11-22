// Contract of the realSQLite test helper's callback transaction (the adapter behind runSQLiteTransaction in Node tests).
// Layer: Node with real SQLite (node:sqlite). Defect: synchronous re-entrant callbacks grew the JS stack one level per
// statement, so long maintenance batches (subscriptionAtomicityPhase4, ~1.500 statements) overflowed the stack depending
// on JIT state (docs/diagnostico-subscriptionAtomicityPhase4/diagnostico.md). Statements must still run at call time,
// in order, with failures thrown to the caller; success callbacks are drained iteratively, FIFO, exactly once.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { realSQLite, InjectedSQLiteFailure } from './helpers/realSQLite';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';
import { financialState, requireIntegralRollback } from './helpers/financialState';
import { runSQLiteTransaction } from '../src/database/atomicSQLite';
import type { SQLiteProgram } from '../src/database/atomicSQLite';

type CallbackTx = { executeSql: (sql: string, values?: unknown[], callback?: (tx: CallbackTx, result: { rows: { item: (i: number) => Record<string, unknown> } }) => void) => void };
const ABORT = 'smartfin_transaction_abort_missing_table';

function sequenceFixture() {
  const sql = realSQLite();
  sql.native.exec('CREATE TABLE seq (n INTEGER PRIMARY KEY, label TEXT NOT NULL);');
  return sql;
}
const transaction = (sql: ReturnType<typeof realSQLite>, operation: (tx: CallbackTx) => void) =>
  (sql.database.transaction as unknown as (op: (tx: CallbackTx) => void) => Promise<void>)(operation);
const rows = (sql: ReturnType<typeof realSQLite>) => sql.native.prepare('SELECT n FROM seq ORDER BY n').all().map(row => row.n);
// node:sqlite DatabaseSync exposes isTransaction; the helper's NativeDatabase type does not declare it.
const inTransaction = (sql: ReturnType<typeof realSQLite>) => (sql.native as unknown as { isTransaction: boolean }).isTransaction;
const statementsOf = (sql: ReturnType<typeof realSQLite>) => sql.trace.map(entry => entry.sql);
// JS stack depth of the current frame, measured independently of Error.stackTraceLimit and of the stack size.
function stackDepth(): number {
  const v8Error = Error as unknown as { stackTraceLimit: number }; // V8-only property, absent from the RN typings
  const limit = v8Error.stackTraceLimit;
  v8Error.stackTraceLimit = Infinity;
  try { return (new Error().stack ?? '').split('\n').length; } finally { v8Error.stackTraceLimit = limit; }
}
function* inserts(count: number, depths?: number[]): SQLiteProgram<number> {
  for (let n = 1; n <= count; n += 1) {
    // Step 1 starts inside the operation; steps 2..N all start from the callback drain, so compare 2 with N.
    if (depths && (n === 2 || n === count)) depths.push(stackDepth());
    yield { sql: 'INSERT INTO seq (n, label) VALUES (?, ?);', values: [n, `row-${n}`] };
  }
  return count;
}

describe('runSQLiteTransaction over the realSQLite helper', () => {
  test('3.000 chained statements commit in order with a constant stack depth (no growth per statement)', async () => {
    const sql = sequenceFixture();
    try {
      const depths: number[] = [];
      await expect(runSQLiteTransaction(sql.database, () => inserts(3000, depths))).resolves.toBe(3000);
      expect(rows(sql)).toEqual(Array.from({ length: 3000 }, (_, i) => i + 1));
      // Same depth at statement 2 and at statement 3.000: the bound is structural, not "enough stack available".
      expect(depths).toHaveLength(2);
      expect(depths[1]).toBe(depths[0]);
      expect(statementsOf(sql)[0]).toBe('BEGIN;');
      expect(statementsOf(sql).at(-1)).toBe('COMMIT;');
      expect(sql.trace.filter(entry => entry.write !== undefined).map(entry => entry.values[0])).toEqual(rows(sql));
      expect(inTransaction(sql)).toBe(false);
    } finally { sql.native.close(); }
  });

  test('small batches: an empty program and a single statement both commit exactly once', async () => {
    const sql = sequenceFixture();
    try {
      await expect(runSQLiteTransaction(sql.database, function* () { return 'empty'; })).resolves.toBe('empty');
      expect(statementsOf(sql)).toEqual(['BEGIN;', 'COMMIT;']);
      sql.resetTrace();
      await expect(runSQLiteTransaction(sql.database, () => inserts(1))).resolves.toBe(1);
      expect(statementsOf(sql)).toEqual(['BEGIN;', 'INSERT INTO seq (n, label) VALUES (?, ?);', 'COMMIT;']);
      expect(rows(sql)).toEqual([1]);
    } finally { sql.native.close(); }
  });

  test('each step receives the result of its own statement, in program order', async () => {
    const sql = sequenceFixture();
    try {
      const seen: unknown[] = [];
      await runSQLiteTransaction(sql.database, function* () {
        for (let n = 1; n <= 500; n += 1) {
          yield { sql: 'INSERT INTO seq (n, label) VALUES (?, ?);', values: [n, `row-${n}`] };
          const [row] = yield { sql: 'SELECT COUNT(*) AS c, MAX(n) AS m FROM seq;' };
          seen.push([row?.c, row?.m]);
        }
      });
      expect(seen).toEqual(Array.from({ length: 500 }, (_, i) => [i + 1, i + 1]));
    } finally { sql.native.close(); }
  });

  test('a domain error at statement 1.500 reaches the consumer, rolls back everything and never commits', async () => {
    const sql = sequenceFixture();
    try {
      const failure = new Error('domain failure at 1.500');
      await expect(runSQLiteTransaction(sql.database, function* () {
        yield* inserts(1500);
        throw failure;
      })).rejects.toBe(failure);
      expect(rows(sql)).toEqual([]);
      const statements = statementsOf(sql);
      expect(statements.filter(s => s.startsWith('INSERT'))).toHaveLength(1500);
      // After the failure: one abort statement (forces the rollback), then ROLLBACK. Nothing else, no COMMIT.
      expect(statements.slice(1501)).toEqual([`SELECT * FROM ${ABORT};`, 'ROLLBACK;']);
      expect(sql.trace.find(entry => entry.sql.includes(ABORT))?.outcome).toBe('sql-error');
      expect(statements).not.toContain('COMMIT;');
      expect(inTransaction(sql)).toBe(false);
      // The adapter stays usable and a retry commits exactly once (no partial rows left by the failed attempt).
      await expect(runSQLiteTransaction(sql.database, () => inserts(1500))).resolves.toBe(1500);
      expect(rows(sql)).toHaveLength(1500);
    } finally { sql.native.close(); }
  });

  test.each(['before', 'after'] as const)('a SQLite failure %s write 1.000 reaches the consumer; later statements never run', async phase => {
    const sql = sequenceFixture();
    try {
      sql.injectFault({ phase, write: 1000 });
      await expect(runSQLiteTransaction(sql.database, () => inserts(3000))).rejects.toBeInstanceOf(InjectedSQLiteFailure);
      const statements = statementsOf(sql);
      expect(statements.filter(s => s.startsWith('INSERT'))).toHaveLength(1000);
      expect(sql.trace.find(entry => entry.write === 1000)?.executed).toBe(phase === 'after');
      expect(statements.slice(1001)).toEqual([`SELECT * FROM ${ABORT};`, 'ROLLBACK;']);
      expect(statements).not.toContain('COMMIT;');
      expect(rows(sql)).toEqual([]);
      expect(inTransaction(sql)).toBe(false);
    } finally { sql.native.close(); }
  });

  test('financial writes before an abort are rolled back integrally (balances and trigger revision)', async () => {
    const f = await financialIntegrityFixture();
    try {
      const before = await financialState(f);
      f.resetTrace();
      f.injectFault({ phase: 'after', write: 2 });
      await expect(runSQLiteTransaction(f.database, function* () {
        yield { sql: 'UPDATE accounts SET balance_amount = 800000 WHERE id = ?;', values: ['bank'] };
        yield { sql: 'UPDATE accounts SET balance_amount = 200000 WHERE id = ?;', values: ['target'] };
        yield { sql: 'UPDATE accounts SET balance_amount = 1 WHERE id = ?;', values: ['bank'] };
      })).rejects.toBeInstanceOf(InjectedSQLiteFailure);
      expect(f.trace.filter(entry => entry.write !== undefined)).toHaveLength(2);
      expect(f.trace.at(-1)?.sql).toBe('ROLLBACK;');
      requireIntegralRollback(before, await financialState(f));
    } finally { f.native.close(); }
  });
});

describe('helper callback queue (direct callback transactions)', () => {
  test('statements run at call time; callbacks run FIFO, exactly once, including ones queued from a callback', async () => {
    const sql = sequenceFixture();
    try {
      const events: string[] = [];
      const insert = (n: number) => `INSERT INTO seq (n, label) VALUES (${n}, 'r${n}');`;
      await transaction(sql, tx => {
        tx.executeSql(insert(1), [], inner => {
          events.push('cb1');
          inner.executeSql(insert(4), [], () => events.push('cb4'));
        });
        tx.executeSql(insert(2), [], () => events.push('cb2'));
        tx.executeSql(insert(3), [], () => events.push('cb3'));
        events.push('operation returned');
      });
      expect(events).toEqual(['operation returned', 'cb1', 'cb2', 'cb3', 'cb4']);
      expect(statementsOf(sql)).toEqual(['BEGIN;', insert(1), insert(2), insert(3), insert(4), 'COMMIT;']);
      expect(rows(sql)).toEqual([1, 2, 3, 4]);
    } finally { sql.native.close(); }
  });

  test('a throwing callback rolls back, drops the remaining callbacks and never commits', async () => {
    const sql = sequenceFixture();
    try {
      const events: string[] = [];
      const failure = new Error('callback failure');
      await expect(transaction(sql, tx => {
        tx.executeSql("INSERT INTO seq VALUES (1, 'a');", [], () => { events.push('cb1'); throw failure; });
        tx.executeSql("INSERT INTO seq VALUES (2, 'b');", [], () => events.push('cb2'));
      })).rejects.toBe(failure);
      expect(events).toEqual(['cb1']);
      // Like the driver's batch, statement 2 already ran before cb1 threw; the rollback undoes both.
      expect(statementsOf(sql)).toEqual(['BEGIN;', "INSERT INTO seq VALUES (1, 'a');", "INSERT INTO seq VALUES (2, 'b');", 'ROLLBACK;']);
      expect(rows(sql)).toEqual([]);
      expect(inTransaction(sql)).toBe(false);
    } finally { sql.native.close(); }
  });

  test('an operation that throws after queueing rolls back without running any queued callback', async () => {
    const sql = sequenceFixture();
    try {
      const events: string[] = [];
      const failure = new Error('operation failure');
      await expect(transaction(sql, tx => {
        tx.executeSql("INSERT INTO seq VALUES (1, 'a');", [], () => events.push('cb1'));
        throw failure;
      })).rejects.toBe(failure);
      expect(events).toEqual([]);
      expect(statementsOf(sql)).toEqual(['BEGIN;', "INSERT INTO seq VALUES (1, 'a');", 'ROLLBACK;']);
      expect(rows(sql)).toEqual([]);
      expect(inTransaction(sql)).toBe(false);
    } finally { sql.native.close(); }
  });

  test.each(['before', 'after'] as const)('a COMMIT failure %s execution is never reported as a successful rollback', async phase => {
    const sql = sequenceFixture();
    try {
      sql.injectFault({ phase, sql: 'COMMIT' });
      await expect(runSQLiteTransaction(sql.database, () => inserts(3))).rejects.toBeInstanceOf(InjectedSQLiteFailure);
      // before: COMMIT never ran, so the helper rolls back; after: COMMIT applied and its response was "lost": no ROLLBACK.
      expect(statementsOf(sql).slice(-2)).toEqual(phase === 'before' ? ['COMMIT;', 'ROLLBACK;'] : ['INSERT INTO seq (n, label) VALUES (?, ?);', 'COMMIT;']);
      expect(rows(sql)).toEqual(phase === 'before' ? [] : [1, 2, 3]);
      expect(inTransaction(sql)).toBe(false);
    } finally { sql.native.close(); }
  });

  test('a statement without callback and an operation that queues nothing still commit', async () => {
    const sql = sequenceFixture();
    try {
      await transaction(sql, () => undefined);
      await transaction(sql, tx => tx.executeSql("INSERT INTO seq VALUES (7, 'g');"));
      expect(statementsOf(sql)).toEqual(['BEGIN;', 'COMMIT;', 'BEGIN;', "INSERT INTO seq VALUES (7, 'g');", 'COMMIT;']);
      expect(rows(sql)).toEqual([7]);
    } finally { sql.native.close(); }
  });

  test('an escaped handle cannot run statements after the transaction settles (nothing is executed or lost)', async () => {
    const sql = sequenceFixture();
    try {
      let escaped: CallbackTx | undefined;
      await transaction(sql, tx => { escaped = tx; });
      const traced = sql.trace.length;
      expect(() => escaped?.executeSql("INSERT INTO seq VALUES (9, 'late');")).toThrow('finalized');
      expect(sql.trace).toHaveLength(traced);
      expect(rows(sql)).toEqual([]);
    } finally { sql.native.close(); }
  });
});
