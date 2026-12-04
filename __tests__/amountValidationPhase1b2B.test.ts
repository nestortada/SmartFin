// Fase 1b, etapa 1b.2B (decisiones del propietario P, H3 y H6 del 2026-12-02). En cada rechazo se comparan todas las
// tablas antes y después (cero escrituras); los casos válidos siguen igual. SQLite real en Node, en memoria, con datos
// sintéticos.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({}));
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './reproductions/creditCardFixture';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { PARTIAL_PAYMENT_WHOLE_PESOS_MESSAGE } from '../src/modules/creditCards/useCases/creditCardTransactionRelations';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import { parseDebitCardMetadata } from '../src/modules/accounts';
import {
  INVALID_COP_AMOUNT_MESSAGE, INVALID_CREDIT_LIMIT_MESSAGE, INVALID_INITIAL_BALANCE_MESSAGE, INVALID_RECURRING_INCOME_MESSAGE,
} from '../src/shared/utils/copAmountValidation';
import type { AiCommandPlan, Transaction } from '../src/modules/transactions/types';

installFixedClock();
type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;

function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}

async function withFixture<T>(run: (f: Fixture) => Promise<T>): Promise<T> {
  const f = await creditCardFixture();
  f.at(CYCLE_DATES[0]!);
  try { return await run(f); } finally { f.native.close(); }
}

/** Runs a rejected command and checks that every table is identical before and after. Returns the message. */
async function rejectedWithoutWrites(f: Fixture, command: () => Promise<unknown>): Promise<string> {
  const before = tables(f);
  let message = 'accepted';
  try { await command(); } catch (error) { message = (error as Error).message; }
  expect(tables(f)).toEqual(before);
  return message;
}

const balances = (f: Fixture) => Object.fromEntries((f.native.prepare('SELECT id, balance_amount FROM accounts ORDER BY id')
  .all() as Array<{ id: string; balance_amount: number }>).map(row => [row.id, row.balance_amount]));

describe('P: a partial card payment is made in whole pesos; paying the total debt still accepts cents', () => {
  test('a partial payment of 1.000,60 is rejected (it used to debit 1.001) with zero writes', () => withFixture(async f => {
    await f.purchase(5000, 1, CYCLE_DATES[0]!);
    expect(await rejectedWithoutWrites(f, () => f.pay(1000.6, CYCLE_DATES[0]!))).toBe(PARTIAL_PAYMENT_WHOLE_PESOS_MESSAGE);
  }));

  test.each([0.5, 0.4, 10.4, 99.99])('a partial payment of %p is rejected, not rounded', amount => withFixture(async f => {
    await f.purchase(5000, 1, CYCLE_DATES[0]!);
    expect(await rejectedWithoutWrites(f, () => f.pay(amount, CYCLE_DATES[0]!))).toBe(PARTIAL_PAYMENT_WHOLE_PESOS_MESSAGE);
  }));

  test('more than two decimals keeps the D5 message (the amount is invalid before being fractional)', () => withFixture(async f => {
    await f.purchase(5000, 1, CYCLE_DATES[0]!);
    expect(await rejectedWithoutWrites(f, () => f.pay(10.005, CYCLE_DATES[0]!))).toBe(INVALID_COP_AMOUNT_MESSAGE);
  }));

  test('whole-peso partial payments are unchanged: amount, cap at the debt and source balance', () => withFixture(async f => {
    await f.purchase(5000, 1, CYCLE_DATES[0]!);
    await expect(f.pay(1000, CYCLE_DATES[0]!)).resolves.toMatchObject({ paidAmount: 1000, previousDebt: 5000, remainingDebt: 4000 });
    await expect(f.pay(1, CYCLE_DATES[0]!)).resolves.toMatchObject({ paidAmount: 1, remainingDebt: 3999 });
    await expect(f.pay(10000, CYCLE_DATES[0]!)).resolves.toMatchObject({ paidAmount: 3999, remainingDebt: 0 });
    expect(balances(f).bank).toBe(1000000 - 5000);
  }));

  test('a whole-peso partial payment against a debt with cents is capped at the exact debt (as before)', () => withFixture(async f => {
    await f.purchase(1000.6, 1, CYCLE_DATES[0]!);
    // Unchanged: min(1001, 1000,60) = 1000,60 is not whole, so the partial path still rejects it ("pesos enteros").
    expect(await rejectedWithoutWrites(f, () => f.pay(1001, CYCLE_DATES[0]!))).toMatch('pesos enteros');
    await expect(f.pay(1000, CYCLE_DATES[0]!)).resolves.toMatchObject({ paidAmount: 1000 });
    expect((await f.card())?.debtBalance?.amount).toBe(0.6);
  }));

  test('«Pagar deuda total» still accepts cents and leaves the debt at 0', () => withFixture(async f => {
    await f.purchase(1000.6, 1, CYCLE_DATES[0]!);
    await expect(f.pay(1000.6, CYCLE_DATES[0]!, 'fullDebt')).resolves.toMatchObject({ paidAmount: 1000.6, remainingDebt: 0 });
    expect((await f.card())?.debtBalance?.amount).toBe(0);
    expect(balances(f).bank).toBe(998999.4);
  }));
});

describe('H3: a stored amount outside the contract is kept only while nothing that moves balances changes', () => {
  async function legacyExpense(f: Fixture): Promise<Transaction> {
    const { transaction } = await f.save({ amount: 1000 });
    f.native.prepare('UPDATE transactions SET amount = 10.005 WHERE id = ?;').run(transaction.id);
    return (await f.transactionRepository.getTransactions()).find(t => t.id === transaction.id) as Transaction;
  }

  test('moving a legacy 10,005 to another account is rejected (the target balance would leave cents)', () => withFixture(async f => {
    const legacy = await legacyExpense(f);
    expect(await rejectedWithoutWrites(f, () => f.save({ accountId: 'target', amount: 10.005, editingTransaction: legacy })))
      .toBe(INVALID_COP_AMOUNT_MESSAGE);
    expect(balances(f).target).toBe(0);
  }));

  test('changing its type or its payment method is rejected too', () => withFixture(async f => {
    const legacy = await legacyExpense(f);
    expect(await rejectedWithoutWrites(f, () => f.save({ amount: 10.005, transactionType: 'income', editingTransaction: legacy })))
      .toBe(INVALID_COP_AMOUNT_MESSAGE);
    expect(await rejectedWithoutWrites(f, () => f.save({ accountId: 'card', operationType: 'Crédito', amount: 10.005,
      editingTransaction: legacy }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
  }));

  test('moving a legacy 10,005 transfer to another destination is rejected', () => withFixture(async f => {
    f.native.exec("INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at) VALUES ('savings','Ahorros','savingsAccount','active','COP',0,NULL,'2026-01-01','2026-01-01');");
    const { transaction } = await f.save({ amount: 1000, transactionType: 'internalTransfer', targetAccountId: 'target', transferTaxCharged: false });
    f.native.prepare('UPDATE transactions SET amount = 10.005 WHERE id IN (?, ?);').run(transaction.id, `${transaction.id}-in`);
    const legacy = (await f.transactionRepository.getTransactions()).find(t => t.id === transaction.id) as Transaction;
    expect(await rejectedWithoutWrites(f, () => f.save({ amount: 10.005, transactionType: 'internalTransfer', targetAccountId: 'savings',
      transferTaxCharged: false, editingTransaction: legacy }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
  }));

  test('editing its note, category or merchant keeps the stored 10,005 and the balances', () => withFixture(async f => {
    const legacy = await legacyExpense(f);
    f.native.exec("INSERT INTO categories (id, name, type, macro_category, color) VALUES ('cat-synthetic', 'Mercado', 'expense', 'needs', '#bbc3ff');");
    const category = { id: 'cat-synthetic' };
    const before = balances(f);
    await f.save({ amount: 10.005, merchantName: 'Comercio nuevo', notes: 'Nota nueva', categoryId: category.id, editingTransaction: legacy });
    const edited = (await f.transactionRepository.getTransactions()).find(t => t.id === legacy.id);
    expect(edited).toMatchObject({ amount: 10.005, accountId: 'bank', type: 'expense', paymentMethod: 'debit',
      description: 'Comercio nuevo', categoryId: category.id });
    expect(edited?.notes).toContain('Nota nueva');
    expect(balances(f)).toEqual(before);
  }));

  async function markLegacy(f: Fixture, transactionId: string, extraIds: string[] = []): Promise<Transaction> {
    for (const id of [transactionId, ...extraIds]) f.native.prepare('UPDATE transactions SET amount = 10.005 WHERE id = ?;').run(id);
    return (await f.transactionRepository.getTransactions()).find(t => t.id === transactionId) as Transaction;
  }
  const addCard = (f: Fixture, id: string, name: string) => f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at) VALUES ('${id}','${name}','creditCard','active','COP',0,0,'2026-01-01','2026-01-01');`);

  test('a legacy credit purchase moved to another card is rejected', () => withFixture(async f => {
    addCard(f, 'card2', 'Master');
    const { transaction } = await f.purchase(1000, 1, CYCLE_DATES[0]!);
    const stored = await markLegacy(f, transaction.id);
    expect(await rejectedWithoutWrites(f, () => f.save({ accountId: 'card2', operationType: 'Crédito', amount: 10.005,
      merchantName: stored.merchantName, editingTransaction: stored }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
  }));

  test('full check: a legacy purchase in the unclassified account whose hint now resolves to a card is rejected', () => withFixture(async f => {
    const { transaction } = await f.save({ accountId: 'target', operationType: 'Crédito', merchantName: 'Tienda', amount: 1000 });
    expect(transaction.accountId).toBe('account-credit-card-unclassified');
    const stored = await markLegacy(f, transaction.id);
    // The selected account is the stored one (no change before resolving); the hint resolves to the Visa card.
    expect(await rejectedWithoutWrites(f, () => f.save({ accountId: 'account-credit-card-unclassified', operationType: 'Crédito',
      merchantName: 'Tienda', creditCardHint: 'Visa', amount: 10.005, editingTransaction: stored }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
    // Without the hint it stays in the unclassified account and keeps 10,005.
    await f.save({ accountId: 'account-credit-card-unclassified', operationType: 'Crédito', merchantName: 'Tienda',
      notes: 'Nota', amount: 10.005, editingTransaction: stored });
    expect((await f.transactionRepository.getTransactions()).find(t => t.id === stored.id))
      .toMatchObject({ accountId: 'account-credit-card-unclassified', amount: 10.005 });
  }));

  test('a legacy purchase on a closed card is rejected before creating the unclassified account', () => withFixture(async f => {
    const { transaction } = await f.purchase(1000, 1, CYCLE_DATES[0]!);
    const stored = await markLegacy(f, transaction.id);
    f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'card';");
    expect(await rejectedWithoutWrites(f, () => f.save({ accountId: 'card', operationType: 'Crédito', amount: 10.005,
      merchantName: 'Tienda', notes: 'Nota', editingTransaction: stored }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
    expect(f.native.prepare("SELECT id FROM accounts WHERE id = 'account-credit-card-unclassified'").all()).toEqual([]);
  }));

  test('a stored null payment method counts as debit: a note edit keeps 10,005', () => withFixture(async f => {
    const { transaction } = await f.save({ amount: 1000 });
    f.native.prepare('UPDATE transactions SET payment_method = NULL WHERE id = ?;').run(transaction.id);
    const stored = await markLegacy(f, transaction.id);
    expect(stored.paymentMethod).toBeUndefined();
    await f.save({ amount: 10.005, notes: 'Nota', editingTransaction: stored });
    expect((await f.transactionRepository.getTransactions()).find(t => t.id === stored.id)).toMatchObject({ amount: 10.005 });
  }));

  test('changing only the date keeps 10,005 and the balances', () => withFixture(async f => {
    const { transaction } = await f.save({ amount: 1000 });
    const stored = await markLegacy(f, transaction.id);
    const before = balances(f);
    await f.save({ amount: 10.005, transactionDate: '2026-10-05T17:00:00.000Z', editingTransaction: stored });
    expect((await f.transactionRepository.getTransactions()).find(t => t.id === stored.id))
      .toMatchObject({ amount: 10.005, date: '2026-10-05T17:00:00.000Z' });
    expect(balances(f)).toEqual(before);
  }));

  test('a legacy card payment: another target card is rejected; a note edit on the same card is kept', () => withFixture(async f => {
    addCard(f, 'card2', 'Master');
    await f.purchase(5000, 1, CYCLE_DATES[0]!);
    const { transaction } = await f.save({ amount: 1000, transactionType: 'creditCardPayment', targetAccountId: 'card' });
    const stored = await markLegacy(f, transaction.id);
    expect(await rejectedWithoutWrites(f, () => f.save({ amount: 10.005, transactionType: 'creditCardPayment',
      targetAccountId: 'card2', editingTransaction: stored }))).toBe(INVALID_COP_AMOUNT_MESSAGE);
    await f.save({ amount: 10.005, transactionType: 'creditCardPayment', targetAccountId: 'card', notes: 'Nota', editingTransaction: stored });
    expect((await f.transactionRepository.getTransactions()).find(t => t.id === stored.id))
      .toMatchObject({ amount: 10.005, targetAccountId: 'card' });
  }));

  test('a legacy transfer that only toggles the 4x1000 keeps 10,005', () => withFixture(async f => {
    const { transaction } = await f.save({ amount: 1000, transactionType: 'internalTransfer', targetAccountId: 'target', transferTaxCharged: false });
    const stored = await markLegacy(f, transaction.id, [`${transaction.id}-in`]);
    await f.save({ amount: 10.005, transactionType: 'internalTransfer', targetAccountId: 'target', transferTaxCharged: true, editingTransaction: stored });
    const rows = (await f.transactionRepository.getTransactions()).filter(t => t.id.startsWith(stored.id));
    expect(rows.find(t => t.id === stored.id)).toMatchObject({ amount: 10.005, targetAccountId: 'target' });
    expect(rows.some(t => t.id === `${stored.id}-4x1000`)).toBe(true);
  }));

  test('a move with a valid new amount is accepted (D5 applies to the new amount)', () => withFixture(async f => {
    const legacy = await legacyExpense(f);
    await f.save({ accountId: 'target', amount: 10.01, editingTransaction: legacy });
    expect((await f.transactionRepository.getTransactions()).find(t => t.id === legacy.id)).toMatchObject({ accountId: 'target', amount: 10.01 });
    expect(balances(f).target).toBe(-10.01);
  }));
});

describe('H6: amounts of accounts created by the AI go through D5', () => {
  function aiAccount(f: Fixture, entity: 'debitAccount' | 'creditCard', fields: Record<string, unknown>, draftId: string) {
    const plan = { version: 1, answeredFields: [], summary: 'IA sintética',
      actions: [{ id: 'action', entity, operation: 'create', fields }] } as unknown as AiCommandPlan;
    return () => executeAiCommandPlan(manageSQLiteDatabase(f.database), draftId, plan);
  }
  const debit = (f: Fixture, fields: Record<string, unknown>, draftId: string) => aiAccount(f, 'debitAccount',
    { name: 'Cuenta IA', institutionName: 'Banco IA', initialBalance: 0, ...fields }, draftId);
  const card = (f: Fixture, fields: Record<string, unknown>, draftId: string) => aiAccount(f, 'creditCard',
    { name: 'Tarjeta IA', bankName: 'Banco IA', creditLimit: 1000000, ...fields }, draftId);
  const income = { recurringIncomeEnabled: true, recurringIncomeFrequency: 'monthly', recurringIncomeType: 'salary' };

  test('an initial balance of 10,005 is rejected with zero writes', () => withFixture(async f => {
    expect(await rejectedWithoutWrites(f, debit(f, { initialBalance: 10.005 }, 'd-10005'))).toBe(INVALID_INITIAL_BALANCE_MESSAGE);
    expect(await rejectedWithoutWrites(f, debit(f, { initialBalance: -0.001 }, 'd-neg'))).toBe(INVALID_INITIAL_BALANCE_MESSAGE);
  }));

  test('an initial balance exact to the cent is accepted, including 0 and negative values', () => withFixture(async f => {
    await debit(f, { name: 'Cero', initialBalance: 0 }, 'd-0')();
    await debit(f, { name: 'Centavos', initialBalance: 1234.56 }, 'd-cents')();
    // Accepted by H6. The stored value is still clamped to 0 by saveDebitCardFromForm (defect 4, stage 1b.3, D-S): not asserted here.
    await expect(debit(f, { name: 'Negativa', initialBalance: -50000.25 }, 'd-negative')()).resolves.toBeDefined();
    const created = f.native.prepare("SELECT name, balance_amount FROM accounts WHERE name IN ('Cero', 'Centavos') ORDER BY name").all();
    expect(created).toEqual([{ name: 'Centavos', balance_amount: 1234.56 }, { name: 'Cero', balance_amount: 0 }]);
  }));

  test.each([10.005, 0, -5, 1e-7])('a credit limit of %p is rejected with zero writes', limit => withFixture(async f => {
    expect(await rejectedWithoutWrites(f, card(f, { creditLimit: limit }, `c-${limit}`))).toBe(INVALID_CREDIT_LIMIT_MESSAGE);
  }));

  test('a card created by the AI without a limit is rejected (its limit would be 0) with zero writes', () => withFixture(async f => {
    expect(await rejectedWithoutWrites(f, card(f, { creditLimit: undefined }, 'c-missing'))).toBe(INVALID_CREDIT_LIMIT_MESSAGE);
  }));

  test('a credit limit exact to the cent and > 0 is accepted', () => withFixture(async f => {
    await card(f, { creditLimit: 2500000.5 }, 'c-valid')();
    expect(f.native.prepare("SELECT credit_limit_amount FROM accounts WHERE name = 'Tarjeta IA'").all())
      .toEqual([{ credit_limit_amount: 2500000.5 }]);
  }));

  test.each([10.005, 0, -1, 1e-7])('a recurring income of %p is rejected with zero writes', amount => withFixture(async f => {
    expect(await rejectedWithoutWrites(f, debit(f, { ...income, recurringIncomeAmount: amount }, `i-${amount}`)))
      .toBe(INVALID_RECURRING_INCOME_MESSAGE);
  }));

  test('a recurring income exact to the cent and > 0 is accepted; disabling it is not an amount', () => withFixture(async f => {
    await debit(f, { name: 'Salario', ...income, recurringIncomeAmount: 3500000.75 }, 'i-valid')();
    await debit(f, { name: 'Sin ingreso', recurringIncomeEnabled: false }, 'i-off')();
    const accounts = await f.accountRepository.getAccounts();
    const incomeOf = (name: string) => parseDebitCardMetadata(accounts.find(account => account.name === name)!).recurringIncome;
    expect(incomeOf('Salario')).toMatchObject({ amount: 3500000.75, frequency: 'monthly', incomeType: 'salary' });
    expect(incomeOf('Sin ingreso')).toBeUndefined();
  }));

  function aiUpdate(f: Fixture, entity: 'debitAccount' | 'creditCard', targetId: string, fields: Record<string, unknown>, draftId: string) {
    const plan = { version: 1, answeredFields: [], summary: 'IA sintética',
      actions: [{ id: 'action', entity, operation: 'update', targetId, fields }] } as unknown as AiCommandPlan;
    return () => executeAiCommandPlan(manageSQLiteDatabase(f.database), draftId, plan);
  }

  test('an AI update keeps a stored limit or balance outside the contract when it does not give a new one', () => withFixture(async f => {
    f.native.exec("UPDATE accounts SET credit_limit_amount = 10.005 WHERE id = 'card'; UPDATE accounts SET balance_amount = 10.005 WHERE id = 'target';");
    await aiUpdate(f, 'creditCard', 'card', { name: 'Visa renombrada' }, 'u-card')();
    await aiUpdate(f, 'debitAccount', 'target', { name: 'Destino renombrado' }, 'u-debit')();
    expect(f.native.prepare("SELECT id, name, credit_limit_amount, balance_amount FROM accounts WHERE id IN ('card', 'target') ORDER BY id").all())
      .toEqual([{ id: 'card', name: 'Visa renombrada', credit_limit_amount: 10.005, balance_amount: 0 },
        { id: 'target', name: 'Destino renombrado', credit_limit_amount: null, balance_amount: 10.005 }]);
  }));

  test('an AI update with a new invalid limit, balance or recurring income is rejected with zero writes', () => withFixture(async f => {
    expect(await rejectedWithoutWrites(f, aiUpdate(f, 'creditCard', 'card', { creditLimit: 10.005 }, 'u-limit'))).toBe(INVALID_CREDIT_LIMIT_MESSAGE);
    expect(await rejectedWithoutWrites(f, aiUpdate(f, 'debitAccount', 'target', { initialBalance: 0.001 }, 'u-balance')))
      .toBe(INVALID_INITIAL_BALANCE_MESSAGE);
    expect(await rejectedWithoutWrites(f, aiUpdate(f, 'debitAccount', 'target', { ...income, recurringIncomeAmount: 0.005 }, 'u-income')))
      .toBe(INVALID_RECURRING_INCOME_MESSAGE);
  }));
});
