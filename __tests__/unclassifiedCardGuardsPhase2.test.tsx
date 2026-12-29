// Phase 2.2B (D-F3 a-b; owner decisions of 2026-12-15): «Tarjeta por clasificar» only receives credit purchases.
// Promoted from __tests__/reproductions/unclassifiedCardGuards.repro.ts; its characterizations were retired.
// Real SQLite in Node with synthetic data; only the in-memory reminder service is a double. AddTransactionModal renders
// with react-test-renderer and native modules mocked. Every rejection compares all tables.
// Legacy movements on the account (possible before 2.2) are seeded with SQL, because the use case now rejects them.
// Owner, 2026-12-15: deleting a legacy movement on the account is allowed (it is how a legacy balance is cleaned).
// 2.2C adds card payments whose target is the account.
import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import {
  isSelectableDebitAccount, SYSTEM_ACCOUNT_BALANCE_MESSAGE, SYSTEM_ACCOUNT_LEGACY_MESSAGE,
  UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID as UNCLASSIFIED,
} from '../src/modules/accounts/useCases/systemAccounts';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { registerCreditCardPayment } from '../src/modules/creditCards/useCases/creditCardTransactionRelations';
import { CLOSED_CARD_EDIT_MESSAGE, deleteManualTransactionSafely } from '../src/modules/transactions/useCases/saveManualTransaction';
import { updateTransactionQuickly } from '../src/modules/transactions/useCases/updateTransactionQuickly';
import { createSqliteSharedExpenseRepository } from '../src/modules/transactions/repositories/sqliteSharedExpenseRepository';
import { createSharedExpenseApi } from '../src/modules/transactions/useCases/createSharedExpenseApi';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';
import { selectableSubscriptionAccounts } from '../src/modules/subscriptions/useCases/subscriptionPresentation';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { getTransactionsThemeColors } from '../src/modules/transactions/ui/transactionsTheme';
import type { Account } from '../src/modules/accounts';
import type { AiCommandPlan, Transaction } from '../src/modules/transactions/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

// The first render transforms the whole modal tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
type Row = Record<string, unknown>;
const one = (f: Fixture, sql: string, ...params: string[]) => f.native.prepare(sql).all(...params)[0] as Row | undefined;

async function withUnclassified() {
  const f = await financialIntegrityFixture();
  await f.save({ accountId: undefined, merchantName: 'Compra sin tarjeta', operationType: 'Crédito', amount: 50000 });
  return f;
}
function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}
async function rejectedWithoutWrites(f: Fixture, command: () => Promise<unknown>) {
  const before = tables(f);
  let message = 'accepted';
  try { await command(); } catch (error) { message = (error as Error).message; }
  expect(tables(f)).toEqual(before);
  return message;
}
const balanceOf = (f: Fixture, id: string) => one(f, 'SELECT balance_amount FROM accounts WHERE id = ?', id)?.balance_amount;
const noReminders = { getStatus: async () => ({ available: false, permission: 'denied' as const }),
  requestPermission: async () => ({ available: false, permission: 'denied' as const }), ensureMaintenance: async () => undefined,
  schedule: async () => undefined, cancel: async () => undefined, cancelAll: async () => undefined };
const subscriptionApi = (f: Fixture) => createSubscriptionApi({
  repository: createSqliteSubscriptionRepository(manageSQLiteDatabase(f.database)), reminderService: noReminders });
const SUBSCRIPTION = { name: 'Servicio', amount: 44900, anchorDate: '2026-10-15',
  recurrence: { periodicity: 'monthly' as const }, reminders: { enabled: false } };

/** Moves a movement saved on 'bank' to the account, as an installation from before 2.2 can have (synthetic, by SQL). */
function moveToUnclassified(f: Fixture, transaction: Transaction, sign: 1 | -1) {
  f.native.exec(`UPDATE transactions SET account_id = '${UNCLASSIFIED}' WHERE id = '${transaction.id}';
    UPDATE accounts SET balance_amount = balance_amount - (${sign * transaction.amount}) WHERE id = 'bank';
    UPDATE accounts SET balance_amount = balance_amount + (${sign * transaction.amount}) WHERE id = '${UNCLASSIFIED}';`);
}
/** A legacy debit expense of 10,000 on the account (synthetic). */
async function withLegacyDebit() {
  const f = await withUnclassified();
  const { transaction } = await f.save({ accountId: 'bank', merchantName: 'Gasto heredado', operationType: 'Débito', amount: 10000 });
  moveToUnclassified(f, transaction, -1);
  const legacy = { ...transaction, accountId: UNCLASSIFIED } as Transaction;
  const edit = (changes: Parameters<Fixture['save']>[0] = {}) => f.save({ editingTransaction: legacy, accountId: UNCLASSIFIED,
    merchantName: 'Gasto heredado', operationType: 'Débito', amount: 10000, ...changes });
  return { f, legacy, edit };
}

describe('saveManualTransaction never moves the balance of «Tarjeta por clasificar» (D-F3 b)', () => {
  const cases: Array<[string, Parameters<Fixture['save']>[0]]> = [
    ['a debit expense', { accountId: UNCLASSIFIED, merchantName: 'Débito', operationType: 'Débito', amount: 10000 }],
    ['an income', { accountId: UNCLASSIFIED, merchantName: 'Ingreso', transactionType: 'income', amount: 10000 }],
    ['a transfer from it', { accountId: UNCLASSIFIED, targetAccountId: 'target', transactionType: 'internalTransfer', amount: 10000 }],
    ['a transfer to it', { accountId: 'bank', targetAccountId: UNCLASSIFIED, transactionType: 'internalTransfer', amount: 10000 }],
    ['a card payment from it', { accountId: UNCLASSIFIED, targetAccountId: 'card', transactionType: 'creditCardPayment', merchantName: 'Pago Visa', amount: 10000 }],
  ];
  test.each(cases)('%s is rejected with zero writes; the same movement between debit accounts works', async (_name, changes) => {
    const f = await withUnclassified();
    try {
      expect(await rejectedWithoutWrites(f, () => f.save(changes))).toBe(SYSTEM_ACCOUNT_BALANCE_MESSAGE);
      const valid = { ...changes, accountId: changes!.accountId === UNCLASSIFIED ? 'bank' : changes!.accountId,
        ...(changes!.transactionType === 'internalTransfer' ? { targetAccountId: 'target' } : {}) };
      const income = changes!.transactionType === 'income';
      await f.save(valid);
      expect(balanceOf(f, UNCLASSIFIED)).toBe(0);
      expect(balanceOf(f, 'bank')).toBe(income ? 1010000 : 990000);
      expect(balanceOf(f, 'target')).toBe(changes!.transactionType === 'internalTransfer' ? 10000 : 0);
    } finally { f.native.close(); }
  });

  test('credit purchases keep landing on it, with or without the account selected, and move no balance', async () => {
    const f = await withUnclassified();
    try {
      await f.save({ accountId: UNCLASSIFIED, merchantName: 'Compra seleccionada', operationType: 'Crédito', amount: 20000 });
      await f.save({ accountId: undefined, merchantName: 'Compra sin tarjeta 2', operationType: 'Crédito', amount: 20000 });
      expect(f.native.prepare("SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?").all(UNCLASSIFIED)).toEqual([{ n: 3 }]);
      expect(balanceOf(f, UNCLASSIFIED)).toBe(0);
    } finally { f.native.close(); }
  });

  // Owner decision 2 (2026-12-15).
  test('an edit of a legacy debit expense that would move its balance is rejected with zero writes', async () => {
    const { f, edit } = await withLegacyDebit();
    try {
      for (const changes of [{ operationType: 'Crédito' as const }, { accountId: 'bank' }, { amount: 12000 }])
        expect(await rejectedWithoutWrites(f, () => edit(changes))).toBe(SYSTEM_ACCOUNT_LEGACY_MESSAGE);
    } finally { f.native.close(); }
  });

  test('the quick action that turns that legacy expense into credit is rejected with zero writes', async () => {
    const { f, legacy } = await withLegacyDebit();
    try {
      expect(await rejectedWithoutWrites(f, () => updateTransactionQuickly(f, legacy.id, { kind: 'paymentMethod', operationType: 'Crédito' })))
        .toBe(SYSTEM_ACCOUNT_LEGACY_MESSAGE);
    } finally { f.native.close(); }
  });

  // The 2.2 finding: closed with balance 0 after a legacy expense and income, an edit into credit used to reactivate it
  // and bring 10,000 back into net worth. The guard now runs before the reactivation.
  test('closed at balance 0 with a legacy expense and income: the quick action into credit is rejected and it stays closed', async () => {
    const { f, legacy } = await withLegacyDebit();
    try {
      const { transaction: income } = await f.save({ accountId: 'bank', merchantName: 'Ingreso heredado', transactionType: 'income', amount: 10000 });
      moveToUnclassified(f, income, 1);
      f.native.exec(`UPDATE accounts SET status = 'closed' WHERE id = '${UNCLASSIFIED}';`);
      expect(one(f, 'SELECT status, balance_amount FROM accounts WHERE id = ?', UNCLASSIFIED)).toEqual({ status: 'closed', balance_amount: 0 });
      expect(await rejectedWithoutWrites(f, () => updateTransactionQuickly(f, legacy.id, { kind: 'paymentMethod', operationType: 'Crédito' })))
        .toBe(SYSTEM_ACCOUNT_LEGACY_MESSAGE);
    } finally { f.native.close(); }
  });

  test('an AI movement on it is rejected with zero writes', async () => {
    const f = await withUnclassified();
    try {
      const plan = { version: 1, answeredFields: [], summary: 'IA sintética', actions: [{ id: 'action', entity: 'transaction',
        operation: 'create', fields: { accountId: UNCLASSIFIED, amount: 10000, description: 'Gasto IA', transactionType: 'expense',
          date: '2026-10-11' } }] } as unknown as AiCommandPlan;
      expect(await rejectedWithoutWrites(f, () => executeAiCommandPlan(manageSQLiteDatabase(f.database), 'draft-system', plan)))
        .toBe(SYSTEM_ACCOUNT_BALANCE_MESSAGE);
    } finally { f.native.close(); }
  });

  // Owner, 2026-12-15 (D-F3, pending a): deleting a legacy movement is allowed; it is how a legacy balance is cleaned.
  test('deleting that legacy expense is allowed and reverses only that movement', async () => {
    const { f, legacy } = await withLegacyDebit();
    try {
      const before = tables(f);
      await deleteManualTransactionSafely({ ...f, accounts: await f.accountRepository.getAccounts(), transaction: legacy });
      const after = tables(f);
      expect(after.transactions).toEqual((before.transactions as Row[]).filter(row => row.id !== legacy.id));
      // Only the system account changes: its balance goes back to 0 (and its updated_at stamp).
      const withoutSystemStamp = (rows: unknown[] = []) => (rows as Row[])
        .map(({ updated_at: stamp, ...row }) => row.id === UNCLASSIFIED ? row : { ...row, updated_at: stamp });
      expect(withoutSystemStamp(after.accounts)).toEqual(withoutSystemStamp(before.accounts)
        .map(row => row.id === UNCLASSIFIED ? { ...row, balance_amount: 0 } : row));
      // financial_data_revision is the change counter every financial write bumps.
      const unchanged = (tableSet: Record<string, unknown[]>) => Object.fromEntries(Object.entries(tableSet)
        .filter(([name]) => !['transactions', 'accounts', 'financial_data_revision'].includes(name)));
      expect(unchanged(after)).toEqual(unchanged(before));
    } finally { f.native.close(); }
  });

  test('a descriptive edit of that legacy expense is accepted and its balance stays as it is (D-F3 d)', async () => {
    const { f, legacy, edit } = await withLegacyDebit();
    try {
      await edit({ merchantName: 'Gasto heredado renombrado', occurrence: { kind: 'date', date: '2026-10-05' } });
      expect(one(f, 'SELECT account_id, amount, merchant_name, date FROM transactions WHERE id = ?', legacy.id))
        .toEqual({ account_id: UNCLASSIFIED, amount: 10000, merchant_name: 'Gasto heredado renombrado', date: '2026-10-05' });
      expect(balanceOf(f, UNCLASSIFIED)).toBe(-10000);
    } finally { f.native.close(); }
  });
});

// 2.2C (D-F3 b, owner 2026-12-15): a card payment never targets «Tarjeta por clasificar». Promoted from
// __tests__/reproductions/unclassifiedCardPayment.repro.ts (cdf2f9a0).
describe('a card payment to «Tarjeta por clasificar» is rejected; payments to real cards are unchanged', () => {
  /** The Visa card owes 80,000 and a real payment of 10,000 was made to it from the bank. */
  async function withPayment() {
    const f = await withUnclassified();
    await f.save({ accountId: 'card', merchantName: 'Compra Visa', operationType: 'Crédito', amount: 80000 });
    const { transaction: payment } = await f.save({ accountId: 'bank', targetAccountId: 'card', transactionType: 'creditCardPayment',
      merchantName: 'Pago Visa', amount: 10000 });
    const edit = (base: Transaction, changes: Parameters<Fixture['save']>[0]) => f.save({ editingTransaction: base,
      accountId: 'bank', targetAccountId: base.targetAccountId, transactionType: 'creditCardPayment', merchantName: base.merchantName,
      amount: base.amount, ...changes });
    return { f, payment, edit };
  }
  /**
   * The same payment with the account as its target, as an installation from before 2.2C can have (synthetic, by SQL).
   * Such a payment never lowered a card's debt, so the Visa owes the full 80,000.
   */
  async function withLegacyPayment() {
    const context = await withPayment();
    context.f.native.exec(`UPDATE transactions SET target_account_id = '${UNCLASSIFIED}' WHERE id = '${context.payment.id}';
      UPDATE accounts SET debt_balance_amount = 80000 WHERE id = 'card';`);
    return { ...context, legacy: { ...context.payment, targetAccountId: UNCLASSIFIED } as Transaction };
  }
  const debtOf = (f: Fixture, id: string) => one(f, 'SELECT debt_balance_amount FROM accounts WHERE id = ?', id)?.debt_balance_amount;

  test('a payment to a real card is unchanged: the bank and the debt go down by the amount, on create and on edit', async () => {
    const { f, payment, edit } = await withPayment();
    try {
      expect(balanceOf(f, 'bank')).toBe(990000);
      expect(debtOf(f, 'card')).toBe(70000);
      // An edit with no target keeps the stored one.
      await edit(payment, { amount: 12000, targetAccountId: undefined });
      expect(one(f, 'SELECT target_account_id, amount FROM transactions WHERE id = ?', payment.id))
        .toEqual({ target_account_id: 'card', amount: 12000 });
      expect(balanceOf(f, 'bank')).toBe(988000);
      expect(debtOf(f, 'card')).toBe(68000);
    } finally { f.native.close(); }
  });

  test('a new one is rejected with zero writes, by saveManualTransaction and by registerCreditCardPayment', async () => {
    const { f } = await withPayment();
    try {
      expect(await rejectedWithoutWrites(f, () => f.save({ accountId: 'bank', targetAccountId: UNCLASSIFIED,
        transactionType: 'creditCardPayment', merchantName: 'Pago', amount: 10000 }))).toBe(SYSTEM_ACCOUNT_BALANCE_MESSAGE);
      expect(await rejectedWithoutWrites(f, () => registerCreditCardPayment({ ...f, accountId: UNCLASSIFIED, sourceAccountId: 'bank',
        amount: 10000, currentDate: FINANCIAL_TEST_DATE }))).toBe('Selecciona una tarjeta de credito activa.');
    } finally { f.native.close(); }
  });

  test('an edit that moves a real payment to it is rejected with zero writes', async () => {
    const { f, payment, edit } = await withPayment();
    try {
      expect(await rejectedWithoutWrites(f, () => edit(payment, { targetAccountId: UNCLASSIFIED }))).toBe(SYSTEM_ACCOUNT_BALANCE_MESSAGE);
    } finally { f.native.close(); }
  });

  test('a legacy payment to it takes descriptive edits only', async () => {
    const { f, legacy, edit } = await withLegacyPayment();
    try {
      for (const changes of [{ amount: 12000 }, { targetAccountId: 'card' }, { accountId: 'target' },
        { transactionType: 'internalTransfer' as const, targetAccountId: 'target' }])
        expect(await rejectedWithoutWrites(f, () => edit(legacy, changes))).toBe(SYSTEM_ACCOUNT_LEGACY_MESSAGE);
      // A date change also passes (it reverses the payment's allocations, and such a payment has none).
      await edit(legacy, { merchantName: 'Pago renombrado', occurrence: { kind: 'date', date: '2026-10-05' } });
      expect(one(f, 'SELECT merchant_name, amount, target_account_id, date FROM transactions WHERE id = ?', legacy.id))
        .toEqual({ merchant_name: 'Pago renombrado', amount: 10000, target_account_id: UNCLASSIFIED, date: '2026-10-05' });
      expect(balanceOf(f, 'bank')).toBe(990000);
      expect(debtOf(f, 'card')).toBe(80000);
    } finally { f.native.close(); }
  });
});

// Owner decision 1 (2026-12-15).
describe('an edit that keeps a purchase on its closed real card is rejected', () => {
  async function onClosedCard() {
    const f = await withUnclassified();
    f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
      VALUES ('card2','Master','creditCard','active','COP',0,0,'2026-01-01','2026-01-01'),
        ('card3','Amex','creditCard','closed','COP',0,0,'2026-01-01','2026-01-01');`);
    const { transaction } = await f.save({ accountId: 'card', merchantName: 'Visa', operationType: 'Crédito', amount: 80000 });
    f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'card';");
    const edit = (changes: Parameters<Fixture['save']>[0] = {}) => f.save({ editingTransaction: transaction, accountId: 'card',
      merchantName: 'Visa editada', operationType: 'Crédito', amount: 80000, currentDate: FINANCIAL_TEST_DATE, ...changes });
    return { f, edit, transaction };
  }

  test('by the form or the quick action, with zero writes; it never moves to «Tarjeta por clasificar»', async () => {
    const { f, edit, transaction } = await onClosedCard();
    try {
      expect(await rejectedWithoutWrites(f, () => edit())).toBe(CLOSED_CARD_EDIT_MESSAGE);
      expect(await rejectedWithoutWrites(f, () => updateTransactionQuickly(f, transaction.id,
        { kind: 'paymentMethod', operationType: 'Crédito' }))).toBe(CLOSED_CARD_EDIT_MESSAGE);
      expect(await rejectedWithoutWrites(f, () => updateTransactionQuickly(f, transaction.id,
        { kind: 'installments', installmentCount: 3, interestFreeCount: 0 }))).toBe(CLOSED_CARD_EDIT_MESSAGE);
      // With no account chosen (shared expense updatePurchase, AI), the closed card it is on counts.
      expect(await rejectedWithoutWrites(f, () => edit({ accountId: undefined }))).toBe(CLOSED_CARD_EDIT_MESSAGE);
      // Choosing another closed card is rejected too.
      expect(await rejectedWithoutWrites(f, () => edit({ accountId: 'card3', creditCardHint: 'Amex' }))).toBe(CLOSED_CARD_EDIT_MESSAGE);
    } finally { f.native.close(); }
  });

  test('a shared purchase on it: updatePurchase is rejected with zero writes (its distribution rolls back too)', async () => {
    const f = await withUnclassified();
    try {
      const api = createSharedExpenseApi(createSqliteSharedExpenseRepository(f.database));
      const contactId = (await api.saveContact('person', 'Amiga')).entityId;
      const distribution = { mode: 'amounts' as const, personalAmount: 40000, participants: [{ contactId, amount: 40000 }] };
      const purchase = { accountId: 'card', amount: 80000, merchantName: 'Cena Visa', operationType: 'Crédito' as const };
      const expense = await api.createPurchase('shared-credit', { purchase, distribution });
      f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'card';");
      expect(await rejectedWithoutWrites(f, () => api.updatePurchase('shared-update', expense.entityId,
        { ...purchase, accountId: undefined, merchantName: 'Cena editada' },
        { ...distribution, personalAmount: 30000, participants: [{ contactId, amount: 50000 }] }))).toBe(CLOSED_CARD_EDIT_MESSAGE);
    } finally { f.native.close(); }
  });

  test('the quick action into debit takes it off the closed card onto a debit account, moving the bank once', async () => {
    const { f, transaction } = await onClosedCard();
    try {
      await updateTransactionQuickly(f, transaction.id, { kind: 'paymentMethod', operationType: 'Débito' });
      expect(one(f, 'SELECT account_id, payment_method FROM transactions WHERE id = ?', transaction.id))
        .toEqual({ account_id: 'bank', payment_method: 'debit' });
      expect(balanceOf(f, 'bank')).toBe(920000);
    } finally { f.native.close(); }
  });

  test('choosing another active card explicitly still moves it, and the debt follows', async () => {
    const { f, edit, transaction } = await onClosedCard();
    try {
      await edit({ accountId: 'card2', creditCardHint: 'Master' });
      expect(one(f, 'SELECT account_id FROM transactions WHERE id = ?', transaction.id)).toEqual({ account_id: 'card2' });
      expect(one(f, "SELECT debt_balance_amount FROM accounts WHERE id = 'card2'")).toEqual({ debt_balance_amount: 80000 });
    } finally { f.native.close(); }
  });
});

describe('shared expenses and subscriptions do not use «Tarjeta por clasificar» (D-F3 a-b)', () => {
  test('a shared expense receipt into it is rejected with zero writes; into a debit account it works', async () => {
    const f = await withUnclassified();
    try {
      const api = createSharedExpenseApi(createSqliteSharedExpenseRepository(f.database));
      const contactId = (await api.saveContact('person', 'Amiga')).entityId;
      const receipt = (accountId: string, command: string) => api.recordReceipt(command, { contactId, accountId, amount: 20000,
        occurrence: { kind: 'date', date: '2026-10-05' } });
      expect(await rejectedWithoutWrites(f, () => receipt(UNCLASSIFIED, 'receipt-system')))
        .toBe('Selecciona una cuenta activa de efectivo, banco o ahorro.');
      await receipt('bank', 'receipt-bank');
      expect(balanceOf(f, 'bank')).toBe(1020000);
    } finally { f.native.close(); }
  });

  test('the subscription form does not offer it; creating or moving a subscription to it is rejected with zero writes', async () => {
    const f = await withUnclassified();
    try {
      const accounts = await f.accountRepository.getAccounts();
      expect(selectableSubscriptionAccounts({ accounts } as never).map(account => account.id)).toEqual(['bank', 'target', 'card']);
      const api = subscriptionApi(f);
      expect(await rejectedWithoutWrites(f, () => api.createSubscription({ ...SUBSCRIPTION, accountId: UNCLASSIFIED })))
        .toBe('La cuenta no es compatible o está inactiva.');
      const created = await api.createSubscription({ ...SUBSCRIPTION, accountId: 'bank' });
      expect(await rejectedWithoutWrites(f, () => api.updateSubscription(created.value.id, { accountId: UNCLASSIFIED })))
        .toBe('La cuenta no es compatible o está inactiva.');
    } finally { f.native.close(); }
  });

  test('a legacy subscription on it keeps descriptive edits, like one on a closed account', async () => {
    const f = await withUnclassified();
    try {
      const api = subscriptionApi(f);
      const created = await api.createSubscription({ ...SUBSCRIPTION, accountId: 'bank' });
      f.native.exec(`UPDATE recurring_subscriptions SET account_id = '${UNCLASSIFIED}' WHERE id = '${created.value.id}';`);
      await api.updateSubscription(created.value.id, { name: 'Servicio renombrado' });
      expect(one(f, 'SELECT name, account_id FROM recurring_subscriptions WHERE id = ?', created.value.id))
        .toEqual({ name: 'Servicio renombrado', account_id: UNCLASSIFIED });
      // It is flagged so the user moves it to another account.
      expect(one(f, "SELECT alert_type FROM smart_alerts WHERE related_entity_id = ? AND alert_type = 'subscription_account_invalid'", created.value.id))
        .toEqual({ alert_type: 'subscription_account_invalid' });
    } finally { f.native.close(); }
  });
});

// D-F7 (registered 2026-12-14): characterization of today's figures, to be decided in a later phase. Not a defect fix.
test('characterization (D-F7): a credit purchase on «Tarjeta por clasificar» adds no debt and takes nothing from net worth', async () => {
  const f = await withUnclassified();
  try {
    const before = await f.snapshot();
    await f.save({ accountId: undefined, merchantName: 'Otra compra sin tarjeta', operationType: 'Crédito', amount: 40000 });
    const afterUnclassified = await f.snapshot();
    expect({ debt: afterUnclassified.debt, wealth: afterUnclassified.wealth }).toEqual({ debt: before.debt, wealth: before.wealth });
    await f.save({ accountId: 'card', merchantName: 'Visa', operationType: 'Crédito', amount: 40000 });
    const afterCard = await f.snapshot();
    expect({ debt: afterCard.debt, wealth: afterCard.wealth }).toEqual({ debt: before.debt! + 40000, wealth: before.wealth - 40000 });
  } finally { f.native.close(); }
});

test('isSelectableDebitAccount: cash, checking and savings, never the system account or a card', () => {
  const account = (id: string, type: Account['type']) => ({ id, type });
  expect([account('c', 'cash'), account('b', 'bankAccount'), account('s', 'savingsAccount'), account(UNCLASSIFIED, 'bankAccount'),
    account('v', 'creditCard')].filter(isSelectableDebitAccount).map(value => value.id)).toEqual(['c', 'b', 's']);
});

describe('the transaction form (render)', () => {
  const ACCOUNTS: Account[] = (['bank', 'target', UNCLASSIFIED] as const).map(id => ({
    id, name: id === UNCLASSIFIED ? 'Tarjeta por clasificar' : id, type: 'bankAccount', status: 'active', currency: 'COP',
    balance: { amount: 0, currency: 'COP' }, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  }));
  async function renderModal(newType: 'expense' | 'income' | 'internalTransfer') {
    const values: Record<string, unknown> = { visible: true, isDark: true, themeColors: getTransactionsThemeColors('dark'),
      categories: [], accounts: ACCOUNTS, newType, newOperationType: 'Débito', newAccount: 'bank', newTargetAccount: '',
      newAmount: '', newMerchant: '', newCategory: '', newCreditCardHint: '', newNotes: '', newDate: '2026-10-11', newTime: '',
      hasTime: false, transferTaxCharged: false, creditInstallmentCount: '1', hasInterestFreeInstallments: false,
      interestFreeInstallmentCount: '', opTypePickerVisible: false, mode: 'create' };
    const callbacks = ['onClose', 'setNewAmount', 'setNewMerchant', 'setNewType', 'setNewCategory', 'setNewAccount',
      'setNewTargetAccount', 'setTransferTaxCharged', 'setNewCreditCardHint', 'setNewDate', 'setNewTime', 'setHasTime',
      'setNewNotes', 'setNewOperationType', 'setCreditInstallmentCount', 'setHasInterestFreeInstallments',
      'setInterestFreeInstallmentCount', 'setOpTypePickerVisible', 'onCreateCategory', 'onCreateAccount', 'onCreateCreditCard',
      'onSave'];
    const props = { ...values, ...Object.fromEntries(callbacks.map(name => [name, jest.fn()])) } as
      React.ComponentProps<typeof AddTransactionModal>;
    let view!: ReactTestRenderer;
    await act(async () => { view = create(<AddTransactionModal {...props} />); });
    return view;
  }
  const options = (root: ReactTestInstance) => root.findAll(node => typeof node.type === 'function' &&
    typeof node.props.label === 'string' && 'active' in node.props && node.props.label !== 'Otra tarjeta').map(node => node.props.label as string);
  const openSource = (root: ReactTestInstance) => act(() => {
    root.findAll(node => /^(Pagas con|Cuenta de origen|Cuenta de destino), bank,/.test(String(node.props.accessibilityLabel)))
      .find(node => typeof node.props.onPress === 'function')!.props.onPress();
  });

  test.each(['expense', 'income'] as const)('a debit %s offers the debit accounts but not «Tarjeta por clasificar»', async newType => {
    const view = await renderModal(newType);
    try {
      openSource(view.root);
      expect(options(view.root)).toEqual(['bank', 'target']);
    } finally { act(() => view.unmount()); }
  });

  test('a transfer offers neither as source nor as target «Tarjeta por clasificar»', async () => {
    const view = await renderModal('internalTransfer');
    try {
      // Target panel only (the source is 'bank').
      expect(options(view.root)).toEqual(['target']);
      openSource(view.root);
      // Source picker first, then the target panel.
      expect(options(view.root)).toEqual(['bank', 'target', 'target']);
    } finally { act(() => view.unmount()); }
  });
});
