import React from 'react';
import { realSQLite } from './helpers/realSQLite';
import { SQLITE_SCHEMA_STATEMENTS } from '../src/database/sqliteSchema';
import { applyVersionedMigrations } from '../src/database/migrations';
import { getDashboardSummaryFromDb } from '../src/modules/dashboard/useCases/getDashboardSummary';
import {
  Alert, Animated, KeyboardAvoidingView, Modal, Pressable, ScrollView, SectionList, StyleSheet, Switch, Text, TextInput,
  VirtualizedList,
} from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { SmartFinSQLiteDatabase } from '../src/database/sqliteDatabase';
import type { SQLitePrimitive } from '../src/database/sqliteRows';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import {
  AccountPickerModal,
  CategoryPickerModal,
  DebitAccountModal,
  InlineOpTypeModal,
  InstallmentPickerModal,
  MonthPickerModal,
} from '../src/modules/transactions/ui/components/FilterModals';
import type { Transaction } from '../src/modules/transactions/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 20, left: 0 }),
}));

// Test-environment warm-up only: react-native exposes these components through lazy getters, so whichever test
// renders TransactionsScreen first used to pay for loading them (and, with a cold Jest cache, transforming them)
// inside its own 5 s timeout. Reading the getters here moves that one-off cost into a hook with its own timeout.
// No render, no database, no state: it only populates this file's module registry earlier than the first test.
// The list is the react-native components rendered by TransactionsScreen, its modals and BottomNavigation (Animated),
// plus VirtualizedList, which SectionList builds on. See docs/diagnostico-jest-transactionsScreen/diagnostico.md.
beforeAll(() => {
  const lazy = { Animated, KeyboardAvoidingView, Modal, Pressable, ScrollView, SectionList, Switch, TextInput, VirtualizedList };
  for (const [name, component] of Object.entries(lazy)) if (component == null) throw new Error(`react-native ${name} missing`);
}, 30_000);

// Fase 4.2A2: taxes saved before the correction keep the note with broken encoding; the form still reads it.
test.each(['Débito • Cobro 4x1000 por transferencia', 'DÃ©bito â€¢ Cobro 4x1000 por transferencia'])(
  'the edit form shows the note of the 4x1000 without its prefix: %s', async notes => {
    const f = await setup([movement('tax', '2026-10-06T12:00:00.000Z', { amount: 800, notes })]);
    try {
      const card = f.view.root.findAllByType(TransactionCard)[0]!;
      await act(async () => card.props.onPress(card.props.tx));
      await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
      expect(f.view.root.findByType(AddTransactionModal).props.newNotes).toBe('Cobro 4x1000 por transferencia');
    } finally { f.close(); }
  });

test('editing the date and optional hour through form inputs preserves the amount and bank balance', async () => {
  const f = await setup([movement('dated', '2026-10-06T00:00:00.000Z', { amount: 15000.25 })]);
  try {
    const card = f.view.root.findAllByType(TransactionCard)[0]!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    const input = (label: string) => f.view.root.findAllByType(TextInput).find(node => node.props.accessibilityLabel === label)!;
    expect(input('Fecha').props.value).toBe('2026-10-06');
    expect(f.view.root.findByType(AddTransactionModal).props.hasTime).toBe(false);
    await act(async () => input('Fecha').props.onChangeText('2026-10-05'));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.setHasTime(true));
    await act(async () => input('Hora en Colombia').props.onChangeText('23:00'));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.onSave());
    expect(f.sqlite.query("SELECT amount,date,civil_date,local_time,date_precision FROM transactions WHERE id='dated'").rows.item(0))
      .toEqual({ amount: 15000.25, date: '2026-10-06T04:00:00.000Z', civil_date: '2026-10-05', local_time: '23:00', date_precision: 'dateTime' });
    expect(f.sqlite.query("SELECT balance_amount FROM accounts WHERE id='bank-a'").rows.item(0)!.balance_amount).toBe(50000);
    await act(async () => f.view.update(<TransactionsScreen {...f.props} refreshKey={1} />));
    const timed = f.view.root.findAllByType(TransactionCard)[0]!;
    await act(async () => timed.props.onPress(timed.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(timed.props.tx));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.setHasTime(false));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.onSave());
    expect(f.sqlite.query("SELECT date,local_time,date_precision FROM transactions WHERE id='dated'").rows.item(0))
      .toEqual({ date: '2026-10-05', local_time: null, date_precision: 'date' });
  } finally { f.close(); }
});

// 1b.2 (D5): the form shows a stored amount outside the two-decimal contract rounded (10,005 → «10,01»). Saving with the
// amount field untouched must keep the stored 10,005 and the balance, never rewrite it to 10,01.
test('editing only the description of a stored 10,005 movement keeps its amount and the bank balance', async () => {
  const f = await setup([movement('legacy', '2026-10-06T00:00:00.000Z', { amount: 10.005 })]);
  try {
    const card = f.view.root.findAllByType(TransactionCard)[0]!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    const modal = () => f.view.root.findByType(AddTransactionModal);
    expect(modal().props.newAmount).toBe('10,01');
    await act(async () => modal().props.setNewMerchant('Renombrado'));
    await act(async () => modal().props.onSave());
    expect(f.sqlite.query("SELECT amount, description FROM transactions WHERE id='legacy'").rows.item(0))
      .toEqual({ amount: 10.005, description: 'Renombrado' });
    expect(f.sqlite.query("SELECT balance_amount FROM accounts WHERE id='bank-a'").rows.item(0)!.balance_amount).toBe(50000);
  } finally { f.close(); }
});

// D-U14: the form says why a future date is not saved.
test('a future date is not saved and the form explains why', async () => {
  const f = await setup([movement('dated', '2026-10-06T00:00:00.000Z', { amount: 15000 })]);
  const alert = jest.spyOn(Alert, 'alert');
  try {
    const card = f.view.root.findAllByType(TransactionCard)[0]!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    const input = f.view.root.findAllByType(TextInput).find(node => node.props.accessibilityLabel === 'Fecha')!;
    await act(async () => input.props.onChangeText('2099-01-01'));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.onSave());
    expect(alert).toHaveBeenLastCalledWith('Error', 'La fecha no puede ser posterior a hoy.');
    expect(f.sqlite.query("SELECT date FROM transactions WHERE id='dated'").rows.item(0)).toEqual({ date: '2026-10-06T00:00:00.000Z' });
  } finally { alert.mockRestore(); f.close(); }
});

test('a nonexistent date cannot save or change the bank balance from the editor', async () => {
  const f = await setup([movement('invalidDate', '2026-10-06T00:00:00.000Z')]);
  const alert = jest.spyOn(Alert, 'alert');
  const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const card = f.view.root.findAllByType(TransactionCard)[0]!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    await act(async () => f.view.root.findAllByType(TextInput).find(node => node.props.accessibilityLabel === 'Fecha')!.props.onChangeText('2026-02-30'));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.onSave());
    expect(alert).toHaveBeenCalled();
    expect(f.sqlite.query("SELECT date FROM transactions WHERE id='invalidDate'").rows.item(0)!.date).toBe('2026-10-06T00:00:00.000Z');
    expect(f.sqlite.query("SELECT balance_amount FROM accounts WHERE id='bank-a'").rows.item(0)!.balance_amount).toBe(50000);
  } finally { errors.mockRestore(); alert.mockRestore(); f.close(); }
});

test('editing a transfer date in the form preserves its existing tax and both account balances', async () => {
  const originalDate = '2026-10-06T00:00:00.000Z';
  const f = await setup([
    movement('transfer', originalDate, { type: 'internalTransfer', category_id: null, target_account_id: 'bank-b' }),
    movement('transfer-in', originalDate, { type: 'internalTransfer', direction: 'inflow', account_id: 'bank-b', category_id: null, target_account_id: 'bank-a' }),
    movement('transfer-4x1000', originalDate, { amount: 61, description: 'Impuesto 4x1000' }),
  ]);
  try {
    const card = f.view.root.findAllByType(TransactionCard).find(node => node.props.tx.id === 'transfer')!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    expect(f.view.root.findByType(AddTransactionModal).props.transferTaxCharged).toBe(true);
    await act(async () => f.view.root.findAllByType(TextInput).find(node => node.props.accessibilityLabel === 'Fecha')!.props.onChangeText('2026-10-05'));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.onSave());
    expect(f.sqlite.query('SELECT id,amount,date,civil_date FROM transactions ORDER BY id').rows.raw()).toEqual([
      { id: 'transfer', amount: 15000, date: '2026-10-05', civil_date: '2026-10-05' },
      { id: 'transfer-4x1000', amount: 61, date: '2026-10-05', civil_date: '2026-10-05' },
      { id: 'transfer-in', amount: 15000, date: '2026-10-05', civil_date: '2026-10-05' },
    ]);
    expect(f.sqlite.query('SELECT balance_amount FROM accounts ORDER BY id').rows.raw()).toEqual([{ balance_amount: 50000 }, { balance_amount: 50000 }]);
  } finally { f.close(); }
});

type Row = Record<string, SQLitePrimitive>;

function movement(id: string, date: string, overrides: Row = {}): Row {
  return {
    id,
    date,
    amount: 15000,
    currency: 'COP',
    description: `Compra ${id}`,
    account_id: 'bank-a',
    category_id: 'food',
    subcategory_id: null,
    type: 'expense',
    direction: 'outflow',
    status: 'posted',
    target_account_id: null,
    merchant_name: `Comercio ${id}`,
    payment_method: 'debit',
    credit_card_hint: null,
    dedupe_key: null,
    notes: null,
    created_at: date,
    updated_at: date,
    ...overrides,
  };
}

const fixtures = [
  movement('late', '2026-10-10T23:59:59.000Z', {
    payment_method: 'credit',
    notes: 'Crédito • Cuotas: 3',
  }),
  movement('early', '2026-10-10T00:00:00.000Z', { account_id: 'bank-b' }),
  movement('yesterday', '2026-10-09T23:59:59.000Z', { category_id: 'other' }),
  movement('september', '2026-09-30T23:59:59.000Z'),
];

async function setup(rows: Row[] = fixtures, configure?: (sql: ReturnType<typeof realSQLite>) => void) {
  const sqlite = realSQLite();
  sqlite.native.exec('PRAGMA foreign_keys = ON;');
  for (const statement of SQLITE_SCHEMA_STATEMENTS) sqlite.native.exec(statement);
  await applyVersionedMigrations(sqlite.database);
  for (const suffix of ['a', 'b']) sqlite.native.prepare(
    'INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('bank-' + suffix, 'Banco ' + suffix, 'bankAccount', 'active', 'COP', 50000, '2026-01-01', '2026-01-01');
  for (const [id, name] of [['food', 'Alimentación'], ['other', 'Otros']])
    sqlite.native.prepare('INSERT INTO categories (id,name,type,macro_category,color) VALUES (?,?,?,?,?)')
      .run(id ?? '', name ?? '', 'expense', id ?? '', '#cdbdff');
  for (const row of rows) {
    const keys = Object.keys(row);
    sqlite.native.prepare('INSERT INTO transactions (' + keys.join(',') + ') VALUES (' + keys.map(() => '?').join(',') + ')')
      .run(...keys.map(key => row[key] ?? null));
  }
  configure?.(sqlite);
  const executeSql = jest.fn((sql: string, values: SQLitePrimitive[] = []) => sqlite.database.executeSql(sql, values));
  const database = { ...sqlite.database, executeSql } as unknown as SmartFinSQLiteDatabase;
  const props = {
    activeTheme: 'dark' as const,
    database,
    onForceRefresh: jest.fn(),
  };
  let renderer: ReactTestRenderer | undefined;
  await act(async () => {
    renderer = create(<TransactionsScreen {...props} />);
  });
  if (!renderer) throw new Error('Renderer missing');
  const view = renderer;
  const ids = () =>
    view.root.findAllByType(TransactionCard).map(card => card.props.tx.id);
  return {
    view,
    props,
    executeSql,
    sqlite,
    ids,
    close: () => { act(() => view.unmount()); sqlite.native.close(); },
  };
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(new Date('2026-10-11T12:00:00.000Z'));
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    value: true,
    configurable: true,
  });
});
afterEach(() => jest.useRealTimers());

const pressInDetail = (root: ReactTestInstance, label: string) => act(async () => root.findByType(CategorizationModal)
  .findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]!.props.onPress());

test.each(['Débito', 'Crédito'] as const)('quick expense change from %s reverses bank impact and preserves wealth', async originalMethod => {
  const isCredit = originalMethod === 'Crédito';
  const rows = [movement('switch', '2026-10-10T12:00:00.000Z', {
    amount: 250000, account_id: isCredit ? 'card' : 'bank-a',
    payment_method: isCredit ? 'credit' : 'debit', credit_card_hint: 'Visa',
  })];
  // Insert the credit account before the transaction to satisfy its FK.
  rows[0]!.account_id = 'bank-a';
  const f = await setup(rows, sql => {
    sql.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
      VALUES ('card','Visa','creditCard','active','COP',0,${isCredit ? 250000 : 0},'2026-01-01','2026-01-01');
      UPDATE accounts SET balance_amount=${isCredit ? 1000000 : 750000} WHERE id='bank-a';
      UPDATE accounts SET balance_amount=0 WHERE id='bank-b';
      UPDATE transactions SET account_id='${isCredit ? 'card' : 'bank-a'}' WHERE id='switch';`);
  });
  try {
    const before = await getDashboardSummaryFromDb(f.props.database, new Date('2026-10-11T12:00:00Z'));
    const card = f.view.root.findByType(TransactionCard);
    await act(async () => card.props.onPress(card.props.tx));
    await pressInDetail(f.view.root, `Tipo de pago: ${originalMethod}`);
    await act(async () => f.view.root.findByType(InlineOpTypeModal).props.onSelectOpType(card.props.tx, isCredit ? 'Débito' : 'Crédito'));
    if (isCredit) await act(async () => f.view.root.findByType(DebitAccountModal).props.onSelectAccount(card.props.tx, 'bank-a'));
    const after = await getDashboardSummaryFromDb(f.props.database, new Date('2026-10-11T12:00:00Z'));
    expect(after).toMatchObject({ availableBalance: isCredit ? 750000 : 1000000, totalDebt: isCredit ? 0 : 250000, netWorth: before.netWorth, monthlyIncome: 0, monthlyExpenses: before.monthlyExpenses });
    expect(f.sqlite.query('PRAGMA foreign_key_check').rows.raw()).toEqual([]);
    expect(f.sqlite.query('SELECT id,date,amount FROM transactions').rows.raw()).toEqual([{ id: 'switch', date: '2026-10-10T12:00:00.000Z', amount: 250000 }]);
  } finally { f.close(); }
});

test('editing a card payment from its card action retains payment type, target, date and financial totals', async () => {
  const f = await setup([
    movement('purchase', '2026-10-10T12:00:00.000Z', { amount: 250000, payment_method: 'credit' }),
    movement('payment', '2026-10-11T12:00:00.000Z', { amount: 100000, type: 'creditCardPayment' }),
  ], sql => {
    sql.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
      VALUES ('card','Visa','creditCard','active','COP',0,150000,'2026-01-01','2026-01-01');
      UPDATE accounts SET balance_amount=900000 WHERE id='bank-a';
      UPDATE accounts SET balance_amount=0 WHERE id='bank-b';
      UPDATE transactions SET account_id='card' WHERE id='purchase';
      UPDATE transactions SET target_account_id='card' WHERE id='payment';`);
  });
  try {
    const card = f.view.root.findAllByType(TransactionCard).find(item => item.props.tx.id === 'payment');
    if (!card) throw new Error('Payment missing');
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.setNewAmount('50000'));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.onSave());
    expect(f.sqlite.query("SELECT type,target_account_id,date FROM transactions WHERE id='payment'").rows.item(0)).toEqual({ type: 'creditCardPayment', target_account_id: 'card', date: '2026-10-11T12:00:00.000Z' });
    expect(await getDashboardSummaryFromDb(f.props.database, new Date('2026-10-11T12:00:00Z'))).toMatchObject({ availableBalance: 950000, totalDebt: 200000, netWorth: 750000, monthlyIncome: 0, monthlyExpenses: 250000 });
  } finally { f.close(); }
});

test('saving unchanged quick installment details retains paid installments and first due date', async () => {
  const f = await setup([movement('purchase', '2026-10-10T12:00:00.000Z', { amount: 300000, payment_method: 'credit', notes: 'Crédito • Cuotas: 3' })], sql => {
    sql.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
      VALUES ('card','Visa','creditCard','active','COP',0,300000,'2026-01-01','2026-01-01');
      UPDATE transactions SET account_id='card' WHERE id='purchase';
      INSERT INTO installment_purchases (id,transaction_id,account_id,total_amount,currency,installment_count,paid_installments,monthly_amount,first_due_date,status,created_at,updated_at)
      VALUES ('installment-purchase','purchase','card',300000,'COP',3,1,100000,'2026-11-25','active','2026-10-10','2026-10-10');`);
  });
  try {
    const card = f.view.root.findByType(TransactionCard);
    await act(async () => card.props.onPress(card.props.tx));
    await pressInDetail(f.view.root, 'Cuotas: 3');
    await act(async () => f.view.root.findByType(InstallmentPickerModal).props.onSave());
    expect(f.sqlite.query('SELECT paid_installments,first_due_date FROM installment_purchases').rows.item(0)).toEqual({ paid_installments: 1, first_due_date: '2026-11-25' });
    expect(f.sqlite.query("SELECT debt_balance_amount FROM accounts WHERE id='card'").rows.item(0)?.debt_balance_amount).toBe(300000);
  } finally { f.close(); }
});

// Stage 4.2B, risk 31: the chip, the quick editor and the form read the saved plan, whatever the note says.
test.each([
  ['a plan', 6, 'Cuotas: 6', '6'],
  // Without a plan the purchase is a single charge: the note only fills the editors, where its value is visible.
  ['no plan', undefined, 'Cuotas: 1', '3'],
])('a purchase with an old note and %s shows its real installments', async (_label, count, chip, form) => {
  const f = await setup([movement('purchase', '2026-10-10T12:00:00.000Z', { amount: 300000, payment_method: 'credit', notes: 'Crédito • Mercado | Cuotas: 3' })], sql => {
    if (count) sql.native.exec(`INSERT INTO installment_purchases (id,transaction_id,account_id,total_amount,currency,installment_count,paid_installments,monthly_amount,first_due_date,status,created_at,updated_at)
      VALUES ('installment-purchase','purchase','bank-a',300000,'COP',${count},1,50000,'2026-11-25','active','2026-10-10','2026-10-10');`);
  });
  try {
    const card = f.view.root.findByType(TransactionCard);
    await act(async () => card.props.onPress(card.props.tx));
    await pressInDetail(f.view.root, chip);
    expect(f.view.root.findByType(InstallmentPickerModal).props.installmentCount).toBe(form);
    await act(async () => f.view.root.findByType(InstallmentPickerModal).props.onClose());
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    expect(f.view.root.findByType(AddTransactionModal).props.creditInstallmentCount).toBe(form);
  } finally { f.close(); }
});

test('a failure reading the installment plans keeps the names of accounts and invents no installment count', async () => {
  const f = await setup([movement('credit', '2026-10-10T12:00:00.000Z', { payment_method: 'credit' })], sql => {
    const query = sql.database.executeSql.bind(sql.database);
    sql.database.executeSql = ((statement: string, params?: never) => /installment_purchases/.test(statement)
      ? Promise.reject(new Error('synthetic')) : query(statement, params)) as typeof sql.database.executeSql;
  });
  try {
    const card = f.view.root.findByType(TransactionCard);
    expect(card.props.accounts.length).toBeGreaterThan(0);
    await act(async () => card.props.onPress(card.props.tx));
    expect(f.view.root.findByType(CategorizationModal).findAllByType(Text).map(node => [node.props.children].flat().join('')).filter(text => /Cuotas/.test(text)))
      .toEqual(['Cuotas']);
  } finally { f.close(); }
});

// Stage 4.2B (§7.C): the payment method comes from paymentMethod, as in the balances, never from the prefix of the note. The
// owner decided that an old movement without it counts as debit unless its account is a credit card.
test.each([
  ['credit whose note says debit', 'credit', 'Débito • Mercado', 'bank-a', 'Crédito'],
  ['debit whose note says credit', 'debit', 'Crédito • Salario', 'bank-a', 'Débito'],
  ['no method on a bank account, with a credit note', null, 'Crédito • Mercado', 'bank-a', 'Débito'],
  ['no method on a bank account, with a note with broken encoding', null, 'CrÃ©dito â€¢ Mercado', 'bank-a', 'Débito'],
  ['no method on a credit card', null, 'Débito • Mercado', 'card', 'Crédito'],
])('the card, the quick picker and the form agree on a movement with %s', async (_label, paymentMethod, notes, accountId, expected) => {
  const f = await setup([movement('method', '2026-10-10T12:00:00.000Z', { payment_method: paymentMethod, notes })], sql => {
    sql.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
      VALUES ('card','Visa','creditCard','active','COP',0,0,'2026-01-01','2026-01-01');
      UPDATE transactions SET account_id='${accountId}' WHERE id='method';`);
  });
  try {
    const before = f.sqlite.query('SELECT * FROM transactions').rows.raw();
    const card = f.view.root.findByType(TransactionCard);
    await act(async () => card.props.onPress(card.props.tx));
    expect(f.view.root.findByType(CategorizationModal).findAllByType(Text).map(node => [node.props.children].flat().join(''))
      .filter(text => /bito|dito/.test(text))).toEqual([`Tipo de pago: ${expected}`]);
    await pressInDetail(f.view.root, `Tipo de pago: ${expected}`);
    const options = f.view.root.findByType(InlineOpTypeModal).findAll(node => typeof node.type === 'string' && node.props.accessibilityState);
    expect(options.filter(node => node.props.accessibilityState?.selected).map(node => node.findByType(Text).props.children)).toEqual([expected]);
    await act(async () => f.view.root.findByType(InlineOpTypeModal).props.onClose());
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    expect(f.view.root.findByType(AddTransactionModal).props.newOperationType).toBe(expected);
    expect(f.sqlite.query('SELECT * FROM transactions').rows.raw()).toEqual(before);
  } finally { f.close(); }
});

test('an obsolete form explains the conflict without overwriting the changed movement', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const f = await setup([movement('stale', '2026-10-10T12:00:00.000Z')]);
  try {
    const card = f.view.root.findByType(TransactionCard);
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    f.sqlite.native.exec("UPDATE transactions SET amount=20000 WHERE id='stale'");
    await act(async () => f.view.root.findByType(AddTransactionModal).props.setNewAmount('25000'));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.onSave());
    expect(alert).toHaveBeenCalledWith('Error', expect.stringContaining('Actualiza el historial'));
    expect(f.sqlite.query("SELECT amount FROM transactions WHERE id='stale'").rows.item(0)?.amount).toBe(20000);
  } finally { f.close(); alert.mockRestore(); log.mockRestore(); }
});

test('an alert error after financial COMMIT is shown as a saved movement and refreshes the history', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const f = await setup([movement('alert-error', '2026-10-10T12:00:00.000Z')]);
  try {
    const card = f.view.root.findByType(TransactionCard);
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => f.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    await act(async () => f.view.root.findByType(AddTransactionModal).props.setNewOperationType('Crédito'));
    f.sqlite.failOn('INSERT OR REPLACE INTO smart_alerts');
    await act(async () => f.view.root.findByType(AddTransactionModal).props.onSave());
    expect(alert).toHaveBeenCalledWith('Movimiento guardado', expect.stringContaining('se guardó'));
    expect(f.sqlite.query("SELECT payment_method FROM transactions WHERE id='alert-error'").rows.item(0)?.payment_method).toBe('credit');
    expect(f.props.onForceRefresh).toHaveBeenCalled();
    expect(f.view.root.findByType(AddTransactionModal).props.visible).toBe(false);
  } finally { f.sqlite.failOn(); f.close(); alert.mockRestore(); log.mockRestore(); }
});

test('date sections preserve order, labels, stable keys and existing spacing', async () => {
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'],
  });
  jest.setSystemTime(new Date('2026-10-10T12:00:00.000Z'));
  const f = await setup();
  try {
    const list = f.view.root.findByType(SectionList);
    expect(
      list.props.sections.map(
        (section: { date: string; key: string; data: Transaction[] }) => ({
          date: section.date,
          key: section.key,
          ids: section.data.map(tx => tx.id),
        }),
      ),
    ).toEqual([
      { date: '2026-10-10', key: '2026-10-10', ids: ['late', 'early'] },
      { date: '2026-10-09', key: '2026-10-09', ids: ['yesterday'] },
      { date: '2026-09-30', key: '2026-09-30', ids: ['september'] },
    ]);
    expect(f.ids()).toEqual(['late', 'early', 'yesterday', 'september']);
    expect(list.props.keyExtractor(list.props.sections[0].data[0], 0)).toBe(
      'late',
    );
    expect(list.props.stickySectionHeadersEnabled).toBe(false);
    for (const [index, section] of list.props.sections.entries()) {
      const header = list.props.renderSectionHeader({ section });
      expect(header.props.children).toBe(
        ['HOY', 'AYER', '30 DE SEPTIEMBRE DE 2026'][index],
      );
      expect(StyleSheet.flatten(header.props.style)).toMatchObject({
        marginBottom: 12,
      });
    }
    const separator = list.props.ItemSeparatorComponent();
    expect(StyleSheet.flatten(separator.props.style).height).toBe(12);
    const firstFooter = list.props.renderSectionFooter({
      section: list.props.sections[0],
    });
    const lastFooter = list.props.renderSectionFooter({
      section: list.props.sections[2],
    });
    expect(StyleSheet.flatten(firstFooter.props.style).height).toBe(38);
    expect(StyleSheet.flatten(lastFooter.props.style).height).toBe(20);
    expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({
      paddingTop: 12,
      paddingHorizontal: 20,
      paddingBottom: 140,
    });
    expect(
      StyleSheet.flatten(list.props.contentContainerStyle).gap,
    ).toBeUndefined();
  } finally {
    f.close();
    jest.useRealTimers();
  }
});

test('search, account, category, month and sorting retain the real hook behavior', async () => {
  const f = await setup();
  try {
    const search = f.view.root.findByProps({
      placeholder: 'Buscar por comercio, notas...',
    });
    expect(search.type).toBe(TextInput);
    await act(async () => search.props.onChangeText('cuotas'));
    expect(f.ids()).toEqual(['late']);
    await act(async () => search.props.onChangeText(''));
    await act(async () =>
      f.view.root
        .findByType(AccountPickerModal)
        .props.onSelectAccount('bank-b'),
    );
    expect(f.ids()).toEqual(['early']);
    await act(async () =>
      f.view.root.findByType(AccountPickerModal).props.onSelectAccount('all'),
    );
    await act(async () =>
      f.view.root
        .findByType(CategoryPickerModal)
        .props.onSelectCategory('other'),
    );
    expect(f.ids()).toEqual(['yesterday']);
    await act(async () =>
      f.view.root.findByType(CategoryPickerModal).props.onSelectCategory('all'),
    );
    await act(async () =>
      f.view.root.findByType(MonthPickerModal).props.onSelectMonth('2026-09'),
    );
    expect(f.ids()).toEqual(['september']);
    await act(async () =>
      f.view.root.findByType(MonthPickerModal).props.onSelectMonth('all'),
    );
    let sort = f.view.root
      .findAllByType(Text)
      .find(text => text.props.children === 'Recientes Primero');
    while (sort && typeof sort.props.onPress !== 'function') {
      sort = sort.parent ?? undefined;
    }
    if (!sort) throw new Error('Sort button missing');
    await act(async () => sort.props.onPress());
    expect(f.ids()).toEqual(['september', 'yesterday', 'early', 'late']);
    expect(
      f.view.root
        .findByType(SectionList)
        .props.sections.map((section: { date: string }) => section.date),
    ).toEqual(['2026-09-30', '2026-10-09', '2026-10-10']);
    await act(async () => search.props.onChangeText('sin coincidencias'));
    expect(f.ids()).toEqual([]);
    expect(
      f.view.root
        .findAllByType(Text)
        .some(text => text.props.children === 'Sin resultados'),
    ).toBe(true);
    expect(
      f.executeSql.mock.calls.every(([sql]) => /^\s*SELECT/i.test(sql)),
    ).toBe(true);
  } finally {
    f.close();
  }
});

test('individual cards retain categorization, editing, installments and operation actions', async () => {
  const f = await setup();
  try {
    const card = f.view.root.findAllByType(TransactionCard)[0];
    if (!card) throw new Error('Transaction card missing');
    const tx: Transaction = card.props.tx;
    await act(async () => card.props.onPress(tx));
    const categorization = f.view.root.findByType(CategorizationModal);
    expect(categorization.props.visible).toBe(true);
    expect(categorization.props.tx).toBe(tx);
    await act(async () => categorization.props.onEditTransaction(tx));
    expect(f.view.root.findByType(AddTransactionModal).props.visible).toBe(
      true,
    );
    await act(async () =>
      f.view.root.findByType(AddTransactionModal).props.onClose(),
    );
    await act(async () => categorization.props.onEditInstallments(tx));
    expect(f.view.root.findByType(InstallmentPickerModal).props.tx).toBe(tx);
    expect(
      f.view.root.findByType(InstallmentPickerModal).props.installmentCount,
    ).toBe('3');
    await act(async () =>
      f.view.root.findByType(InstallmentPickerModal).props.onClose(),
    );
    await act(async () => categorization.props.onChangeOperationType(tx));
    expect(f.view.root.findByType(InlineOpTypeModal).props.tx).toBe(tx);
    await act(async () =>
      f.view.root.findByType(InlineOpTypeModal).props.onClose(),
    );
    await act(async () =>
      f.view.update(<TransactionsScreen {...f.props} activeTheme="light" />),
    );
    expect(
      f.view.root
        .findAllByType(TransactionCard)
        .every(item => item.props.isDark === false),
    ).toBe(true);
    expect(f.ids()).toEqual(['late', 'early', 'yesterday', 'september']);
  } finally {
    f.close();
  }
});

test('an empty database renders the existing empty state without date sections', async () => {
  const f = await setup([]);
  try {
    expect(f.view.root.findByType(SectionList).props.sections).toEqual([]);
    expect(f.ids()).toEqual([]);
    expect(
      f.view.root
        .findAllByType(Text)
        .some(text => text.props.children === 'No hay movimientos'),
    ).toBe(true);
  } finally {
    f.close();
  }
});

test('a thousand movements in one day are individual virtualized items', async () => {
  const rows = Array.from({ length: 1000 }, (_, index) =>
    movement(
      `large-${index}`,
      new Date(Date.UTC(2026, 9, 10, 0, 0, index)).toISOString(),
    ),
  );
  const f = await setup(rows);
  try {
    const list = f.view.root.findByType(SectionList);
    expect(list.props.sections).toHaveLength(1);
    expect(list.props.sections[0].data).toHaveLength(50);
    await act(async () => list.props.onEndReached());
    expect(f.view.root.findByType(SectionList).props.sections[0].data).toHaveLength(100);
    expect(f.ids().length).toBeGreaterThan(0);
    expect(f.ids().length).toBeLessThan(1000);
    expect(f.ids()[0]).toBe('large-999');
    await act(async () =>
      f.view.root
        .findByProps({ placeholder: 'Buscar por comercio, notas...' })
        .props.onChangeText('Comercio large-0'),
    );
    expect(f.ids()).toEqual(['large-0']);
  } finally {
    f.close();
  }
});
