// Phase 2.2 (D-F3 a-c, D-F4): «Tarjeta por clasificar» is a system account. Promoted from
// __tests__/reproductions/unclassifiedCardProtection.repro.ts; its characterizations were retired.
// Real SQLite in Node with synthetic data. The screens render with react-test-renderer; only native modules are mocked
// (and the credit card overview hook, as in creditCardPaymentScreen.test.tsx). Every rejection compares all tables.
// Out of scope here (2.2B): manual entry, transfers, shared expenses, subscriptions and D-F7.
import React from 'react';
import { Alert, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { buildDebitCardsOverview } from '../src/modules/accounts/useCases/getDebitCardsOverview';
import {
  deleteDebitCard, saveDebitCardFromForm,
} from '../src/modules/accounts/useCases/manageDebitCards';
import { isSystemAccount, SYSTEM_ACCOUNT_MESSAGE } from '../src/modules/accounts/useCases/systemAccounts';
import {
  ensureUnclassifiedCreditCardAccount, registerCreditCardPayment, UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID as UNCLASSIFIED,
} from '../src/modules/creditCards/useCases/creditCardTransactionRelations';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardPaymentAction, CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import * as creditCardHooks from '../src/modules/creditCards/hooks';
import type { Account } from '../src/modules/accounts';
import { updateTransactionQuickly } from '../src/modules/transactions/useCases/updateTransactionQuickly';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/modules/creditCards/hooks', () => ({ useCreditCardsOverview: jest.fn() }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);
beforeEach(() => { jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] }); jest.setSystemTime(FINANCIAL_TEST_DATE); });
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
type Row = Record<string, unknown>;
const one = (f: Fixture, sql: string, ...params: string[]) => f.native.prepare(sql).all(...params)[0] as Row | undefined;

/** A fixture where an unmatched credit purchase already created «Tarjeta por clasificar». */
async function withUnclassified() {
  const f = await financialIntegrityFixture();
  await f.save({ accountId: undefined, merchantName: 'Compra sin tarjeta', operationType: 'Crédito', amount: 50000 });
  const unclassified = () => one(f, 'SELECT * FROM accounts WHERE id = ?', UNCLASSIFIED)!;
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
const pay = (f: Fixture, sourceAccountId: string, amount = 30000) => registerCreditCardPayment({
  accountId: 'card', accountRepository: f.accountRepository, amount, creditCardRepository: f.creditCardRepository,
  currentDate: FINANCIAL_TEST_DATE, sourceAccountId, transactionRepository: f.transactionRepository,
});
const buyWithoutCard = (f: Fixture, merchantName: string, amount = 20000) =>
  f.save({ accountId: undefined, merchantName, operationType: 'Crédito', amount });

test('isSystemAccount identifies «Tarjeta por clasificar» by ID, never by type', () => {
  expect(isSystemAccount({ id: UNCLASSIFIED })).toBe(true);
  expect(isSystemAccount({ id: 'bank' })).toBe(false);
});

// Promoted acceptance 1.
test('acceptance: «Tarjeta por clasificar» is not in the debit overview; the debit accounts stay', async () => {
  const f = await withUnclassified();
  try { expect(await overviewIds(f)).toEqual(['bank', 'target']); } finally { f.native.close(); }
});

// Promoted acceptance 2, plus the valid case.
test('acceptance: a card payment from «Tarjeta por clasificar» is rejected with zero writes; from a debit account it works', async () => {
  const f = await withUnclassified();
  try {
    // Synthetic legacy state: a positive balance, so only the source-account rule can reject the payment.
    f.native.exec(`UPDATE accounts SET balance_amount = 100000 WHERE id = '${UNCLASSIFIED}';`);
    await f.save({ accountId: 'card', merchantName: 'Visa', operationType: 'Crédito', amount: 80000 });
    const before = tables(f);
    expect(await rejection(pay(f, UNCLASSIFIED))).toBe('Selecciona una cuenta origen activa para registrar el pago.');
    expect(tables(f)).toEqual(before);
    await pay(f, 'bank');
    expect(await f.snapshot()).toMatchObject({ balances: { bank: 970000, [UNCLASSIFIED]: 100000 }, debt: 50000 });
  } finally { f.native.close(); }
});

// Promoted acceptance 3.
test('acceptance: deleteDebitCard rejects «Tarjeta por clasificar» with zero writes; a debit account still closes', async () => {
  const f = await withUnclassified();
  try {
    const before = tables(f);
    expect(await rejection(deleteDebitCard(f.accountRepository, UNCLASSIFIED))).toBe(SYSTEM_ACCOUNT_MESSAGE);
    expect(tables(f)).toEqual(before);
    await deleteDebitCard(f.accountRepository, 'target');
    expect(one(f, "SELECT status FROM accounts WHERE id = 'target'")).toEqual({ status: 'closed' });
  } finally { f.native.close(); }
});

// Promoted acceptance 4.
test('acceptance: saveDebitCardFromForm rejects any edit of «Tarjeta por clasificar» with zero writes', async () => {
  const f = await withUnclassified();
  try {
    const before = tables(f);
    for (const input of [
      { accountId: UNCLASSIFIED, bankName: 'Pendiente', name: 'Mi cuenta' },
      { accountId: UNCLASSIFIED, bankName: 'Pendiente', name: 'Tarjeta por clasificar' },
    ]) expect(await rejection(saveDebitCardFromForm(f.accountRepository, input))).toBe(SYSTEM_ACCOUNT_MESSAGE);
    expect(tables(f)).toEqual(before);
  } finally { f.native.close(); }
});

// Promoted acceptance 5, plus A1 between real debit accounts unchanged.
test('acceptance: a debit account with the bank and name of «Tarjeta por clasificar» does not collide with it; A1 still applies', async () => {
  const f = await withUnclassified();
  try {
    const before = f.unclassified();
    const created = await saveDebitCardFromForm(f.accountRepository, { bankName: 'Pendiente', name: 'Tarjeta por clasificar' });
    expect(created).toMatchObject({ status: 'active', type: 'bankAccount', balance: { amount: 0 } });
    expect(created.id).not.toBe(UNCLASSIFIED);
    expect(f.unclassified()).toEqual(before);
    const beforeDuplicate = tables(f);
    expect(await rejection(saveDebitCardFromForm(f.accountRepository, { bankName: 'Pendiente', name: 'Tarjeta por clasificar' })))
      .toBe('Ya existe una cuenta con ese banco y nombre.');
    expect(tables(f)).toEqual(beforeDuplicate);
  } finally { f.native.close(); }
});

// Promoted acceptance 6 (D-F4), with balances, movements and net worth identical.
test('acceptance: once closed, a credit purchase without a card reactivates it, changing only status and updated_at', async () => {
  const f = await withUnclassified();
  try {
    f.native.exec(`UPDATE accounts SET status = 'closed', updated_at = '2026-10-01T00:00:00.000Z' WHERE id = '${UNCLASSIFIED}';`);
    const before = f.unclassified();
    const snapshotBefore = await f.snapshot();
    const reactivated = await ensureUnclassifiedCreditCardAccount(f.accountRepository);
    const after = f.unclassified();
    expect(after).toEqual({ ...before, status: 'active', updated_at: FINANCIAL_TEST_DATE.toISOString() });
    expect(reactivated).toMatchObject({ id: UNCLASSIFIED, status: 'active' });
    expect(await f.snapshot()).toEqual(snapshotBefore);

    await buyWithoutCard(f, 'Otra compra sin tarjeta');
    expect(one(f, "SELECT account_id FROM transactions WHERE description = 'Otra compra sin tarjeta'")).toEqual({ account_id: UNCLASSIFIED });
    expect(f.unclassified()).toEqual(after);
  } finally { f.native.close(); }
});

const closeUnclassified = (f: Fixture, balance = 0) => f.native.exec(
  `UPDATE accounts SET status = 'closed', balance_amount = ${balance}, updated_at = '2026-10-01T00:00:00.000Z' WHERE id = '${UNCLASSIFIED}';`);
const wealthOf = async (f: Fixture) => { const { balances, debt, available, wealth } = await f.snapshot(); return { balances, debt, available, wealth }; };

test('D-F4 end to end: a manual credit purchase without a card reactivates the closed account and lands on it', async () => {
  const f = await withUnclassified();
  try {
    closeUnclassified(f);
    const before = f.unclassified();
    const wealth = await wealthOf(f);
    await buyWithoutCard(f, 'Compra tras cierre');
    expect(one(f, "SELECT account_id FROM transactions WHERE description = 'Compra tras cierre'")).toEqual({ account_id: UNCLASSIFIED });
    expect(f.unclassified()).toEqual({ ...before, status: 'active', updated_at: FINANCIAL_TEST_DATE.toISOString() });
    expect(await wealthOf(f)).toEqual(wealth);
  } finally { f.native.close(); }
});

// The AI path cannot reach D-F4: it saves a credit purchase only on a real card (executeAiCommandPlan, operationType).
test('D-F4: a failure after the reactivation rolls it back with the purchase (zero writes)', async () => {
  const f = await withUnclassified();
  try {
    closeUnclassified(f);
    const before = tables(f);
    f.native.exec("CREATE TEMP TRIGGER fail_tx BEFORE INSERT ON transactions BEGIN SELECT RAISE(ABORT, 'injected transaction failure'); END;");
    expect(await rejection(buyWithoutCard(f, 'Compra que falla'))).toContain('injected transaction failure');
    f.native.exec('DROP TRIGGER fail_tx;');
    expect(tables(f)).toEqual(before);
  } finally { f.native.close(); }
});

test('D-F4 (owner, 2026-12-15): closed with a non-zero balance, it is not reactivated and the purchase is rejected with zero writes', async () => {
  const f = await withUnclassified();
  try {
    closeUnclassified(f, -30000);
    const before = tables(f);
    const wealth = await wealthOf(f);
    expect(await ensureUnclassifiedCreditCardAccount(f.accountRepository)).toMatchObject({ status: 'closed', balance: { amount: -30000 } });
    expect(await rejection(buyWithoutCard(f, 'Compra rechazada'))).toBe('Selecciona una cuenta activa con moneda compatible.');
    expect(tables(f)).toEqual(before);
    expect(await wealthOf(f)).toEqual(wealth);
  } finally { f.native.close(); }
});

test('D-F4 in an edit: moving a legacy debit expense on the closed account to credit leaves it active (stale read)', async () => {
  const f = await withUnclassified();
  try {
    // Synthetic legacy state from before 2.2: a debit expense and an income on the account, balance back to 0, closed.
    const { transaction } = await f.save({ accountId: UNCLASSIFIED, merchantName: 'Gasto heredado', operationType: 'Débito', amount: 10000 });
    await f.save({ accountId: UNCLASSIFIED, merchantName: 'Ingreso heredado', transactionType: 'income', amount: 10000 });
    expect(f.unclassified()).toMatchObject({ balance_amount: 0 });
    closeUnclassified(f);
    const { wealth } = await wealthOf(f);
    await updateTransactionQuickly(f, transaction.id, { kind: 'paymentMethod', operationType: 'Crédito' });
    expect(one(f, 'SELECT account_id, payment_method FROM transactions WHERE id = ?', transaction.id))
      .toEqual({ account_id: UNCLASSIFIED, payment_method: 'credit' });
    // The debit impact is reversed once: the expense no longer reduces the balance.
    expect(f.unclassified()).toMatchObject({ status: 'active', balance_amount: 10000 });
    // Reported to the owner (2.2): the zero-balance check runs before the edit reverses its debit impact, so this
    // reactivated account brings 10,000 back into net worth. Correct accounting, but it does enter net worth.
    expect((await wealthOf(f)).wealth).toBe(wealth + 10000);
  } finally { f.native.close(); }
});

test('D-F4 rewrites from the stored row: a stale snapshot never writes its balance or drops a stored column', async () => {
  const f = await withUnclassified();
  try {
    const stale = await f.accountRepository.getAccounts();
    f.native.exec(`UPDATE accounts SET status = 'closed', description = 'Nota guardada' WHERE id = '${UNCLASSIFIED}';`);
    const staleWithClosed: Account[] = stale.map(account => account.id === UNCLASSIFIED
      ? { ...account, status: 'closed', balance: { ...account.balance, amount: 1234.5 } } : account);
    await ensureUnclassifiedCreditCardAccount(f.accountRepository, staleWithClosed);
    expect(f.unclassified()).toMatchObject({ status: 'active', balance_amount: 0, description: 'Nota guardada' });
  } finally { f.native.close(); }
});

test('an active «Tarjeta por clasificar» is reused without writes, and purchases with a card do not touch it', async () => {
  const f = await withUnclassified();
  try {
    const before = tables(f);
    expect(await ensureUnclassifiedCreditCardAccount(f.accountRepository)).toMatchObject({ id: UNCLASSIFIED, status: 'active' });
    expect(tables(f)).toEqual(before);
    const account = f.unclassified();
    await f.save({ accountId: 'card', merchantName: 'Visa', operationType: 'Crédito', amount: 70000 });
    await buyWithoutCard(f, 'Tercera compra sin tarjeta');
    expect(f.unclassified()).toEqual(account);
    expect(await f.snapshot()).toMatchObject({ balances: { bank: 1000000, target: 0, [UNCLASSIFIED]: 0 }, debt: 70000 });
  } finally { f.native.close(); }
});

describe('screens (render)', () => {
  test('the debit screen lists the debit accounts but not «Tarjeta por clasificar»', async () => {
    const f = await withUnclassified();
    let view!: ReactTestRenderer;
    try {
      await act(async () => {
        view = create(<DebitCardsScreen activeTheme="dark" database={f.database} onNavigateToHome={() => {}}
          onNavigateToTransactions={() => {}} onOpenCreditCards={() => {}} onOpenSettings={() => {}} onOpenTransactionsDraft={() => {}} />);
      });
      const texts = view.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
      // «Destino» is only an account name ('Banco' is also a form label): the list did render.
      expect(texts.some(text => text.includes('Destino'))).toBe(true);
      expect(texts.some(text => text.includes('Tarjeta por clasificar'))).toBe(false);
    } finally { await act(async () => view?.unmount()); f.native.close(); }
  });

  test('the card payment modal offers the debit accounts but not «Tarjeta por clasificar»', async () => {
    const f = await withUnclassified();
    let view!: ReactTestRenderer;
    try {
      await f.save({ accountId: 'card', merchantName: 'Visa', operationType: 'Crédito', amount: 80000 });
      const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, FINANCIAL_TEST_DATE);
      jest.mocked(creditCardHooks.useCreditCardsOverview).mockReturnValue({ loading: false, overview });
      jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      await act(async () => {
        view = create(<CreditCardsScreen activeTheme="dark" database={f.database} onNavigateToHome={() => {}}
          onNavigateToTransactions={() => {}} onOpenDebitCards={() => {}} onOpenSettings={() => {}} />);
      });
      await act(async () => view.root.findByType(CreditCardPaymentAction).props.onPress());
      const accounts = view.root.findByType(CreditCardPaymentModal).props.accounts as Account[];
      expect(accounts.map(account => account.id)).toEqual(['bank', 'target']);
    } finally { await act(async () => view?.unmount()); f.native.close(); }
  });
});
