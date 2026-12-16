// Phase 2.2C reproduction (D-F3 b, owner decision of 2026-12-15): saveManualTransaction accepts a card payment whose
// target is «Tarjeta por clasificar», on create and on edit, and a legacy payment with that target still takes edits that
// move money. The bank goes down and no debt goes down. Each case has a characterization of today's behavior and a
// `test.failing` acceptance of the fix. Real SQLite in Node, synthetic data, no doubles.
import { financialIntegrityFixture } from '../helpers/financialIntegrityFixture';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID as UNCLASSIFIED } from '../../src/modules/accounts/useCases/systemAccounts';
import type { Transaction } from '../../src/modules/transactions/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({}));

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
type Row = Record<string, unknown>;
const one = (f: Fixture, sql: string, ...params: string[]) => f.native.prepare(sql).all(...params)[0] as Row | undefined;
const bankBalance = (f: Fixture) => one(f, "SELECT balance_amount FROM accounts WHERE id = 'bank'")?.balance_amount;

function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}
async function rejectedWithoutWrites(f: Fixture, command: () => Promise<unknown>) {
  const before = tables(f);
  let message: string | undefined;
  try { await command(); } catch (error) { message = (error as Error).message; }
  expect(message).toEqual(expect.any(String));
  expect(tables(f)).toEqual(before);
}

/** «Tarjeta por clasificar» exists, the Visa card owes 80,000 and a real payment of 10,000 was made to it from the bank. */
async function withPayment() {
  const f = await financialIntegrityFixture();
  await f.save({ accountId: undefined, merchantName: 'Compra sin tarjeta', operationType: 'Crédito', amount: 50000 });
  await f.save({ accountId: 'card', merchantName: 'Compra Visa', operationType: 'Crédito', amount: 80000 });
  const { transaction: payment } = await f.save({ accountId: 'bank', targetAccountId: 'card', transactionType: 'creditCardPayment',
    merchantName: 'Pago Visa', amount: 10000 });
  const edit = (base: Transaction, changes: Parameters<Fixture['save']>[0]) => f.save({ editingTransaction: base,
    accountId: 'bank', targetAccountId: base.targetAccountId, transactionType: 'creditCardPayment', merchantName: base.merchantName,
    amount: base.amount, ...changes });
  return { f, payment, edit };
}
/** The same payment with «Tarjeta por clasificar» as its target, as an installation from before 2.2C can have (by SQL). */
async function withLegacyPayment() {
  const context = await withPayment();
  context.f.native.exec(`UPDATE transactions SET target_account_id = '${UNCLASSIFIED}' WHERE id = '${context.payment.id}';`);
  return { ...context, legacy: { ...context.payment, targetAccountId: UNCLASSIFIED } as Transaction };
}

const newPayment = (f: Fixture) => f.save({ accountId: 'bank', targetAccountId: UNCLASSIFIED, transactionType: 'creditCardPayment',
  merchantName: 'Pago', amount: 10000 });

describe('a new card payment to «Tarjeta por clasificar»', () => {
  test('characterization: it is accepted, the bank goes down and nothing else does', async () => {
    const { f } = await withPayment();
    try {
      const { transaction } = await newPayment(f);
      expect(one(f, 'SELECT target_account_id FROM transactions WHERE id = ?', transaction.id))
        .toEqual({ target_account_id: UNCLASSIFIED });
      expect(bankBalance(f)).toBe(980000);
    } finally { f.native.close(); }
  });
  test.failing('acceptance: it is rejected with zero writes', async () => {
    const { f } = await withPayment();
    try { await rejectedWithoutWrites(f, () => newPayment(f)); } finally { f.native.close(); }
  });
});

describe('an edit that moves a real card payment to «Tarjeta por clasificar»', () => {
  test('characterization: it is accepted', async () => {
    const { f, payment, edit } = await withPayment();
    try {
      await edit(payment, { targetAccountId: UNCLASSIFIED });
      expect(one(f, 'SELECT target_account_id FROM transactions WHERE id = ?', payment.id))
        .toEqual({ target_account_id: UNCLASSIFIED });
    } finally { f.native.close(); }
  });
  test.failing('acceptance: it is rejected with zero writes', async () => {
    const { f, payment, edit } = await withPayment();
    try { await rejectedWithoutWrites(f, () => edit(payment, { targetAccountId: UNCLASSIFIED })); } finally { f.native.close(); }
  });
});

describe('a legacy card payment to «Tarjeta por clasificar» edited with a new amount', () => {
  test('characterization: it is accepted and the bank moves again', async () => {
    const { f, legacy, edit } = await withLegacyPayment();
    try {
      await edit(legacy, { amount: 12000 });
      expect(bankBalance(f)).toBe(988000);
    } finally { f.native.close(); }
  });
  test.failing('acceptance: it is rejected with zero writes', async () => {
    const { f, legacy, edit } = await withLegacyPayment();
    try { await rejectedWithoutWrites(f, () => edit(legacy, { amount: 12000 })); } finally { f.native.close(); }
  });
});
