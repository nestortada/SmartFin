// Phase 2.2 (D-F3 a-c, D-F4): «Tarjeta por clasificar» is a bankAccount, so it is treated as a debit account.
// Each defect has a characterization (current behavior) and a test.failing acceptance. Synthetic in-memory SQLite.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from '../helpers/financialIntegrityFixture';
import { buildDebitCardsOverview } from '../../src/modules/accounts/useCases/getDebitCardsOverview';
import { deleteDebitCard, saveDebitCardFromForm } from '../../src/modules/accounts/useCases/manageDebitCards';
import {
  registerCreditCardPayment, UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID as UNCLASSIFIED,
} from '../../src/modules/creditCards/useCases/creditCardTransactionRelations';

beforeEach(() => { jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] }); jest.setSystemTime(FINANCIAL_TEST_DATE); });
afterEach(() => jest.useRealTimers());

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
/** A fixture where an unmatched credit purchase already created «Tarjeta por clasificar». */
async function withUnclassified() {
  const f = await financialIntegrityFixture();
  await f.save({ accountId: undefined, merchantName: 'Compra sin tarjeta', operationType: 'Crédito', amount: 50000 });
  const unclassified = () => f.native.prepare('SELECT * FROM accounts WHERE id = ?').get(UNCLASSIFIED) as Record<string, unknown>;
  expect(unclassified()).toMatchObject({ type: 'bankAccount', status: 'active', institution_name: 'Pendiente', name: 'Tarjeta por clasificar' });
  return { ...f, unclassified };
}
function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}
async function rejection(promise: Promise<unknown>) {
  try { await promise; return undefined; } catch (error) { return (error as Error).message; }
}
const overviewIds = async (f: Fixture) => buildDebitCardsOverview(
  await f.accountRepository.getAccounts(), await f.transactionRepository.getTransactions(), FINANCIAL_TEST_DATE,
).cards.map(card => card.account.id);
async function payFromUnclassified(f: Fixture) {
  // Synthetic legacy state: a positive balance, so only the source-account rule can reject the payment.
  f.native.exec(`UPDATE accounts SET balance_amount = 100000 WHERE id = '${UNCLASSIFIED}';`);
  await f.save({ accountId: 'card', merchantName: 'Visa', operationType: 'Crédito', amount: 80000 });
  const before = tables(f);
  const error = await rejection(registerCreditCardPayment({
    accountId: 'card', accountRepository: f.accountRepository, amount: 30000, creditCardRepository: f.creditCardRepository,
    currentDate: FINANCIAL_TEST_DATE, sourceAccountId: UNCLASSIFIED, transactionRepository: f.transactionRepository,
  }));
  return { error, unchanged: JSON.stringify(tables(f)) === JSON.stringify(before) };
}
async function closeThenBuyWithoutCard(f: Fixture & { unclassified: () => Record<string, unknown> }) {
  f.native.exec(`UPDATE accounts SET status = 'closed' WHERE id = '${UNCLASSIFIED}';`);
  const before = f.unclassified();
  const transactionsBefore = f.native.prepare('SELECT * FROM transactions ORDER BY rowid').all();
  const error = await rejection(f.save({ accountId: undefined, merchantName: 'Otra compra sin tarjeta', operationType: 'Crédito', amount: 20000 }));
  const tx = f.native.prepare("SELECT account_id FROM transactions WHERE description = 'Otra compra sin tarjeta'").get() as { account_id: string } | undefined;
  const transactionsAfter = f.native.prepare('SELECT * FROM transactions ORDER BY rowid').all();
  return { before, after: f.unclassified(), error, accountId: tx?.account_id, transactionsBefore, transactionsAfter };
}

// 1. Debit screen and debit summary.
test('characterization: «Tarjeta por clasificar» appears in the debit overview', async () => {
  const f = await withUnclassified();
  try { expect(await overviewIds(f)).toEqual(['bank', 'target', UNCLASSIFIED]); } finally { f.native.close(); }
});
test.failing('acceptance: «Tarjeta por clasificar» is not in the debit overview', async () => {
  const f = await withUnclassified();
  try { expect(await overviewIds(f)).toEqual(['bank', 'target']); } finally { f.native.close(); }
});

// 2. Source account of a card payment.
test('characterization: a card payment can be paid from «Tarjeta por clasificar»', async () => {
  const f = await withUnclassified();
  try { expect(await payFromUnclassified(f)).toEqual({ error: undefined, unchanged: false }); } finally { f.native.close(); }
});
test.failing('acceptance: a card payment from «Tarjeta por clasificar» is rejected with zero writes', async () => {
  const f = await withUnclassified();
  try { expect(await payFromUnclassified(f)).toEqual({ error: expect.any(String), unchanged: true }); } finally { f.native.close(); }
});

// 3. deleteDebitCard closes it.
test('characterization: deleteDebitCard closes «Tarjeta por clasificar»', async () => {
  const f = await withUnclassified();
  try {
    await deleteDebitCard(f.accountRepository, UNCLASSIFIED);
    expect(f.unclassified()).toMatchObject({ status: 'closed' });
  } finally { f.native.close(); }
});
test.failing('acceptance: deleteDebitCard rejects «Tarjeta por clasificar» with zero writes', async () => {
  const f = await withUnclassified();
  try {
    const before = tables(f);
    expect(await rejection(deleteDebitCard(f.accountRepository, UNCLASSIFIED))).toEqual(expect.any(String));
    expect(tables(f)).toEqual(before);
  } finally { f.native.close(); }
});

// 4. saveDebitCardFromForm renames it.
test('characterization: saveDebitCardFromForm renames «Tarjeta por clasificar»', async () => {
  const f = await withUnclassified();
  try {
    await saveDebitCardFromForm(f.accountRepository, { accountId: UNCLASSIFIED, bankName: 'Pendiente', name: 'Mi cuenta' });
    expect(f.unclassified()).toMatchObject({ name: 'Mi cuenta' });
  } finally { f.native.close(); }
});
test.failing('acceptance: saveDebitCardFromForm rejects an edit of «Tarjeta por clasificar» with zero writes', async () => {
  const f = await withUnclassified();
  try {
    const before = tables(f);
    expect(await rejection(saveDebitCardFromForm(f.accountRepository, { accountId: UNCLASSIFIED, bankName: 'Pendiente', name: 'Mi cuenta' })))
      .toEqual(expect.any(String));
    expect(tables(f)).toEqual(before);
  } finally { f.native.close(); }
});

// 5. A1 identity: a new debit account with its bank and name.
test('characterization: a new debit account with the bank and name of «Tarjeta por clasificar» is rejected by A1', async () => {
  const f = await withUnclassified();
  try {
    expect(await rejection(saveDebitCardFromForm(f.accountRepository, { bankName: 'Pendiente', name: 'Tarjeta por clasificar' })))
      .toBe('Ya existe una cuenta con ese banco y nombre.');
  } finally { f.native.close(); }
});
test.failing('acceptance: a new debit account with the bank and name of «Tarjeta por clasificar» does not collide with it', async () => {
  const f = await withUnclassified();
  try {
    const before = f.unclassified();
    const created = await saveDebitCardFromForm(f.accountRepository, { bankName: 'Pendiente', name: 'Tarjeta por clasificar' });
    expect(created.id).not.toBe(UNCLASSIFIED);
    expect(f.unclassified()).toEqual(before);
  } finally { f.native.close(); }
});

// 6. D-F4: once closed, a credit purchase without a card is rejected (the plan expected it to land on the closed account).
test('characterization: once closed, a credit purchase without a card is rejected and the account stays closed', async () => {
  const f = await withUnclassified();
  try {
    const result = await closeThenBuyWithoutCard(f);
    expect(result).toMatchObject({ error: 'Selecciona una cuenta activa con moneda compatible.', accountId: undefined, after: { status: 'closed' } });
    expect(result.transactionsAfter).toEqual(result.transactionsBefore);
  } finally { f.native.close(); }
});
test.failing('acceptance: once closed, a credit purchase without a card reactivates it, changing only status and updated_at', async () => {
  const f = await withUnclassified();
  try {
    const { before, after, accountId } = await closeThenBuyWithoutCard(f);
    expect(accountId).toBe(UNCLASSIFIED);
    expect(after).toEqual({ ...before, status: 'active', updated_at: after.updated_at });
  } finally { f.native.close(); }
});
