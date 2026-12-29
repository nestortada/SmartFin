// Stage 4.6B, PR 1, D-U10 (docs/fase-4/PLAN.md): a new movement proposes the last account used for its type and asks for
// the category. Real screen on real SQLite in Node, synthetic data.
import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import * as repositories from '../src/modules/transactions/repositories/sqliteTransactionRepository';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import type { TransactionsInitialDraft } from '../src/modules/transactions/ui/TransactionsScreen';
import { reconcileCreditCardTransactions } from '../src/modules/creditCards/useCases/creditCardTransactionRelations';
import { TransactionsScreenWithAdd } from './helpers/TransactionsScreenWithAdd';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30_000);
let alert: jest.SpyInstance;
beforeEach(() => { alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined); });
afterEach(() => jest.restoreAllMocks());

const NEW: TransactionsInitialDraft = { accountId: '', action: 'create' };
type Row = { id: string; account: string; type?: string; direction?: string; status?: string; date?: string; created: string; updated?: string; target?: string };

async function setup(rows: Row[], { draft = NEW, before }: { draft?: TransactionsInitialDraft; before?: string } = {}) {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES
    ('salary','Ahorro','income','income','#ffffff'), ('gift','Bono','income','income','#ffffff'),
    ('food','Mercado','expense','Vida','#ffffff'), ('fun','Ocio','expense','Vida','#ffffff')`);
  if (before) f.native.exec(before);
  for (const row of rows) f.native.prepare(`INSERT INTO transactions
    (id,amount,currency,description,date,account_id,type,direction,status,target_account_id,created_at,updated_at)
    VALUES (?,1000,'COP','Tienda',?,?,?,?,?,?,?,?)`).run(row.id, row.date ?? '2026-10-01', row.account, row.type ?? 'expense',
    row.direction ?? 'outflow', row.status ?? 'posted', row.target ?? null, row.created, row.updated ?? row.created);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<TransactionsScreenWithAdd activeTheme="dark" database={f.database} onForceRefresh={() => undefined} initialDraft={draft} />);
  });
  const form = () => view.root.findByType(AddTransactionModal).props;
  const shown = () => [form().newAccount, form().newOperationType];
  /** Taps the control with this text, as the person does. */
  const press = (label: string) => act(async () => {
    let node = view.root.findByType(AddTransactionModal).findAll(item => item.props.children === label)[0]!;
    while (!node.props.onPress) node = node.parent!;
    node.props.onPress();
  });
  const type = press;
  const fill = () => act(async () => { form().setNewAmount('3000'); form().setNewMerchant('Café'); });
  const saved = () => f.native.prepare(
    "SELECT account_id AS account, payment_method AS method, category_id AS category, notes FROM transactions WHERE amount = 3000").all();
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  return { ...f, view, form, shown, press, type, fill, saved, close };
}

test('each type proposes the account of its last registered movement, whatever its date', async () => {
  const s = await setup([
    // Registered last, with an old date: it is the last one used.
    { id: 'e2', account: 'target', date: '2020-01-01', created: '2026-10-05' },
    // The first one of all is of the same account; the other one was edited later, which does not make it the last used.
    { id: 'e0', account: 'target', created: '2026-10-01' },
    { id: 'e1', account: 'bank', date: '2026-10-09', created: '2026-10-04', updated: '2026-10-09' },
    { id: 'i1', account: 'bank', type: 'income', direction: 'inflow', created: '2026-10-06' },
    // Only an expense can propose a card.
    { id: 'i2', account: 'card', type: 'income', direction: 'inflow', created: '2026-10-08' },
    { id: 't1', account: 'target', type: 'internalTransfer', target: 'bank', created: '2026-10-07' },
    // What the app adds to a transfer is not a use: its other side and its 4x1000.
    { id: 't1-in', account: 'bank', type: 'internalTransfer', direction: 'inflow', target: 'target', created: '2026-10-07' },
    { id: 't1-4x1000', account: 'bank', created: '2026-10-07' },
  ]);
  try {
    expect(s.shown()).toEqual(['target', 'Débito']);
    await s.type('Ingreso');
    expect(s.shown()).toEqual(['bank', 'Débito']);
    await s.type('Transferir');
    expect(s.shown()).toEqual(['target', 'Débito']);
    await s.type('Gasto');
    expect(s.shown()).toEqual(['target', 'Débito']);
  } finally { await s.close(); }
});

test.each([
  ['cancelled', "UPDATE transactions SET status = 'cancelled' WHERE id = 'last'"],
  ['on a closed account', "UPDATE accounts SET status = 'closed' WHERE id = 'other'"],
  ['on an inactive account', "UPDATE accounts SET status = 'inactive' WHERE id = 'other'"],
])('a last movement %s does not count: the previous one does', async (_name, change) => {
  const s = await setup([], { before: `INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at)
      VALUES ('other','Otra','bankAccount','active','COP',0,'2026-01-01','2026-01-01');
    INSERT INTO transactions (id,amount,currency,description,date,account_id,type,direction,status,created_at,updated_at) VALUES
      ('previous',1000,'COP','Tienda','2026-10-01','target','expense','outflow','posted','2026-10-01','2026-10-01'),
      ('last',1000,'COP','Tienda','2026-10-02','other','expense','outflow','posted','2026-10-02','2026-10-02'); ${change}` });
  try {
    expect(s.shown()).toEqual(['target', 'Débito']);
  } finally { await s.close(); }
});

test('without history, or only with «Tarjeta por clasificar», it keeps the first debit account', async () => {
  for (const rows of [[], [{ id: 'u', account: 'account-credit-card-unclassified', created: '2026-10-05' }]]) {
    const s = await setup(rows, { before: `INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at)
      VALUES ('account-credit-card-unclassified','Tarjeta por clasificar','bankAccount','active','COP',0,'2026-01-01','2026-01-01')` });
    try {
      expect(s.shown()).toEqual(['bank', 'Débito']);
    } finally { await s.close(); }
  }
});

test('a proposed card saves a credit expense on that card, and no bank balance moves', async () => {
  // Another card with the same name, listed first: the saved one must be the proposed one, not one found by its name.
  const s = await setup([{ id: 'c', account: 'card', created: '2026-10-05' }], { before: `INSERT INTO accounts
    (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
    VALUES ('a-card','VISA','creditCard','active','COP',0,0,'2025-01-01','2025-01-01')` });
  try {
    expect(s.shown()).toEqual(['card', 'Crédito']);
    const before = await s.snapshot();
    await s.fill();
    await act(async () => s.form().setNewCategory('food'));
    await act(async () => s.form().onSave());
    expect(alert).not.toHaveBeenCalled();
    expect(s.saved()).toEqual([{ account: 'card', method: 'credit', category: 'food', notes: expect.stringMatching(/^Crédito/) }]);
    const after = await s.snapshot();
    expect(after.available).toBe(before.available);
    // The earlier purchase of the history (1,000) and this one.
    expect(after.debt).toBe(4000);
  } finally { await s.close(); }
});

test('typing the name of another card leaves the proposed one: the expense waits to be classified', async () => {
  const s = await setup([{ id: 'c', account: 'card', created: '2026-10-05' }]);
  try {
    // The debt of the proposed card is already the one of its history before saving.
    await reconcileCreditCardTransactions(s);
    const before = await s.snapshot();
    expect([before.debt, ...s.shown()]).toEqual([1000, 'card', 'Crédito']);
    await s.fill();
    await act(async () => s.form().setNewCategory('food'));
    await s.press('Pagas con');
    await s.press('Otra tarjeta');
    const field = () => s.view.root.findAllByType(TextInput).find(input => input.props.placeholder === 'Tarjeta no creada')!;
    await act(async () => field().props.onChangeText('Nequi Oro'));
    // Without «Usar esta tarjeta»: the form already shows that name as the account.
    expect(s.shown()).toEqual(['', 'Crédito']);
    await s.press('Pagas con');
    expect(s.view.root.findByType(AddTransactionModal).findAllByType(Text).some(text => text.props.children === 'Nequi Oro')).toBe(true);
    await act(async () => s.form().onSave());
    expect(s.saved()).toEqual([expect.objectContaining({ account: 'account-credit-card-unclassified', method: 'credit' })]);
    expect(s.native.prepare('SELECT credit_card_hint AS hint FROM transactions WHERE amount = 3000').all()).toEqual([{ hint: 'Nequi Oro' }]);
    const after = await s.snapshot();
    expect([after.debt, after.available, after.balances.bank]).toEqual([before.debt, before.available, before.balances.bank]);
  } finally { await s.close(); }
});

test('a proposed debit account saves on that account', async () => {
  const s = await setup([{ id: 'd', account: 'target', created: '2026-10-05' }, { id: 'c', account: 'card', created: '2026-10-04' }]);
  try {
    const before = await s.snapshot();
    await s.fill();
    await act(async () => s.form().setNewCategory('food'));
    const [account] = s.shown();
    await act(async () => s.form().onSave());
    expect(s.saved()).toEqual([{ account, method: 'debit', category: 'food', notes: expect.stringMatching(/^Débito/) }]);
    const after = await s.snapshot();
    expect([account, after.balances.target, after.balances.bank, after.debt]).toEqual(
      ['target', before.balances.target! - 3000, before.balances.bank, before.debt]);
  } finally { await s.close(); }
});

test('after a proposed card, an income without history is not marked as credit', async () => {
  const s = await setup([{ id: 'c', account: 'card', created: '2026-10-05' }]);
  try {
    await s.type('Ingreso');
    expect(s.shown()).toEqual(['', 'Débito']);
    await s.fill();
    await act(async () => { s.form().setNewAccount('bank'); s.form().setNewCategory('gift'); });
    await act(async () => s.form().onSave());
    expect(s.saved()).toEqual([{ account: 'bank', method: 'debit', category: 'gift', notes: expect.stringMatching(/^Débito/) }]);
  } finally { await s.close(); }
});

test.each<[string, TransactionsInitialDraft]>([
  ['that came from Débito', { accountId: 'bank', action: 'payment' }], ['that the person chose', NEW],
])('tapping the type already marked keeps the account %s', async (_name, draft) => {
  const s = await setup([{ id: 'd', account: 'target', created: '2026-10-05' }], { draft });
  try {
    if (draft === NEW) await act(async () => s.form().setNewAccount('bank'));
    await s.type('Gasto');
    expect(s.shown()).toEqual(['bank', 'Débito']);
  } finally { await s.close(); }
});

test('what the person chose is not replaced, also when the last accounts arrive late', async () => {
  let arrive!: (uses: repositories.AccountUse[]) => void;
  const original = repositories.createSqliteTransactionRepository;
  jest.spyOn(repositories, 'createSqliteTransactionRepository').mockImplementation(database =>
    Object.assign(original(database), { getAccountUses: () => new Promise(resolve => { arrive = resolve; }) }));
  const uses: repositories.AccountUse[] = [{ type: 'expense', accountId: 'card' }];
  const choices: Array<[(form: any) => void, string[]]> = [
    [form => form.setNewAccount('target'), ['target', 'Débito']],
    // «Crédito» empties the account, and «Usar pendiente» leaves it empty on purpose.
    [form => { form.setNewOperationType('Crédito'); form.setNewAccount(''); form.setNewCreditCardHint('Otra'); }, ['', 'Crédito']],
  ];
  for (const [choose, expected] of choices) {
    const s = await setup([]);
    try {
      // The form opens before the answer.
      expect([s.form().visible, ...s.shown()]).toEqual([true, 'bank', 'Débito']);
      await act(async () => choose(s.form()));
      await act(async () => arrive(uses));
      expect(s.shown()).toEqual(expected);
    } finally { await s.close(); }
  }
  const transfer = await setup([]);
  try {
    await transfer.type('Transferir');
    await act(async () => transfer.form().setNewTargetAccount('target'));
    await act(async () => arrive([{ type: 'internalTransfer', accountId: 'target' }]));
    expect([transfer.form().newAccount, transfer.form().newTargetAccount]).toEqual(['', 'target']);
  } finally { await transfer.close(); }
  const s = await setup([]);
  try {
    await act(async () => arrive(uses));
    expect(s.shown()).toEqual(['card', 'Crédito']);
  } finally { await s.close(); }
});

test('if the last accounts cannot be read, the form opens and saves with the account it always had', async () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const original = repositories.createSqliteTransactionRepository;
  jest.spyOn(repositories, 'createSqliteTransactionRepository').mockImplementation(database =>
    Object.assign(original(database), { getAccountUses: async () => { throw new Error('synthetic'); } }));
  const s = await setup([{ id: 'd', account: 'target', created: '2026-10-05' }]);
  try {
    expect([s.form().visible, ...s.shown()]).toEqual([true, 'bank', 'Débito']);
    expect(error).toHaveBeenCalledTimes(1);
    await s.fill();
    await act(async () => s.form().setNewCategory('food'));
    await act(async () => s.form().onSave());
    expect(s.saved()).toEqual([expect.objectContaining({ account: 'bank', method: 'debit', category: 'food' })]);
  } finally { await s.close(); }
});

test.each<[string, TransactionsInitialDraft, string]>([
  ['Débito, a payment', { accountId: 'target', action: 'payment' }, 'target'],
  ['Débito, a transfer', { accountId: 'target', action: 'transferOut' }, 'target'],
  ['Suscripciones', { accountId: 'bank', action: 'subscriptionExpense', amount: '5000', merchantName: 'Música', categoryId: 'fun' }, 'bank'],
  ['Suscripciones, without account', { accountId: '', action: 'subscriptionExpense', amount: '5000', merchantName: 'Música' }, 'bank'],
])('the account that comes from %s is kept', async (_name, draft, expected) => {
  const s = await setup([{ id: 'c', account: 'card', created: '2026-10-05' },
    { id: 't', account: 'bank', type: 'internalTransfer', target: 'target', created: '2026-10-05' }], { draft });
  try {
    expect(s.form().visible).toBe(true);
    expect(s.shown()).toEqual([expected, 'Débito']);
  } finally { await s.close(); }
});

test('the proposal is not a draft; choosing an account is', async () => {
  const s = await setup([{ id: 'c', account: 'card', created: '2026-10-05' }]);
  try {
    await act(async () => s.form().onClose());
    expect([alert.mock.calls.length, s.form().visible]).toEqual([0, false]);
  } finally { await s.close(); }
  const other = await setup([{ id: 'c', account: 'card', created: '2026-10-05' }]);
  try {
    await act(async () => { other.form().setNewOperationType('Débito'); other.form().setNewAccount('target'); });
    await act(async () => other.form().onClose());
    expect([alert.mock.calls.length, other.form().visible]).toEqual([1, true]);
  } finally { await other.close(); }
});

test('a new expense or income asks for the category and writes nothing without it; a transfer does not', async () => {
  const s = await setup([]);
  try {
    expect(s.form().newCategory).toBe('');
    await s.fill();
    await act(async () => s.form().onSave());
    await s.type('Ingreso');
    await act(async () => s.form().setNewAccount('bank'));
    await act(async () => s.form().onSave());
    expect(alert.mock.calls).toEqual([
      ['Falta la categoría', 'Elige una categoría para guardar el gasto.'],
      ['Falta la categoría', 'Elige una categoría para guardar el ingreso.'],
    ]);
    expect([s.saved(), s.form().visible, s.form().newAmount]).toEqual([[], true, '3000']);
    await s.type('Transferir');
    await act(async () => { s.form().setNewAccount('bank'); s.form().setNewTargetAccount('target'); });
    await act(async () => s.form().onSave());
    expect(alert).toHaveBeenCalledTimes(2);
    expect(s.saved()).toHaveLength(2);
  } finally { await s.close(); }
});

test('the only category of the type is already chosen, and it is not a draft', async () => {
  const s = await setup([], { before: "DELETE FROM categories WHERE id IN ('food', 'salary')" });
  try {
    expect(s.form().newCategory).toBe('fun');
    await s.type('Ingreso');
    expect(s.form().newCategory).toBe('gift');
    await s.type('Gasto');
    await act(async () => s.form().onClose());
    expect(s.form().visible).toBe(false);
  } finally { await s.close(); }
});

test('editing a saved movement proposes neither account nor category', async () => {
  const s = await setup([{ id: 'old', account: 'bank', date: '2026-10-08', created: '2026-10-05' }, { id: 'c', account: 'card', created: '2026-10-06' }],
    { before: "DELETE FROM categories WHERE id = 'food'" });
  try {
    const { TransactionCard } = require('../src/modules/transactions/ui/components/TransactionCard');
    const { CategorizationModal } = require('../src/modules/transactions/ui/components/CategorizationModal');
    await act(async () => s.form().onClose());
    const card = s.view.root.findAllByType(TransactionCard).find(node => node.props.tx.id === 'old')!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => s.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    expect([...s.shown(), s.form().newCategory]).toEqual(['bank', 'Débito', '']);
    await act(async () => s.form().setNewAmount('3000'));
    await act(async () => s.form().onSave());
    expect(alert).not.toHaveBeenCalled();
    expect(s.saved()).toEqual([expect.objectContaining({ account: 'bank', method: 'debit', category: null })]);
  } finally { await s.close(); }
});
