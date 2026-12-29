// Stage 4.6B, PR 3 (docs/fase-4/PLAN.md): «Pagas con», the installments and the categories in sight. Real screen on real
// SQLite in Node, synthetic data. TalkBack, the keyboard and the largest font are only checked on a device.
import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import * as repositories from '../src/modules/transactions/repositories/sqliteTransactionRepository';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { ChoiceChip } from '../src/modules/transactions/ui/components/ChoiceChip';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import { TransactionsScreenWithAdd } from './helpers/TransactionsScreenWithAdd';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30_000);
const PENDING = 'account-credit-card-unclassified';
let alert: jest.SpyInstance;
beforeEach(() => { alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined); });
afterEach(() => jest.restoreAllMocks());

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
type Money = Record<string, [balance: number, debt: number]>;

async function setup({ before, isNew = true }: { before?: (f: Fixture) => Promise<unknown>; isNew?: boolean } = {}) {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at) VALUES
      ('gold','Oro','creditCard','active','COP',0,0,'2026-01-01','2026-01-01'),
      ('old','Antigua','creditCard','closed','COP',0,0,'2026-01-01','2026-01-01'),
      ('gone','Cuenta vieja','bankAccount','closed','COP',0,NULL,'2026-01-01','2026-01-01'),
      ('cash','Billetera','cash','active','COP',50000,NULL,'2026-01-01','2026-01-01'),
      ('${PENDING}','Tarjeta por clasificar','bankAccount','active','COP',0,NULL,'2026-01-01','2026-01-01');
    INSERT INTO categories (id,name,type,macro_category,color) VALUES
      ('a','Arriendo','expense','Vida','#ffffff'), ('b','Bus','expense','Vida','#ffffff'), ('c','Cine','expense','Vida','#ffffff'),
      ('d','Droguería','expense','Vida','#ffffff'), ('s1','Bono','income','income','#ffffff'), ('s2','Salario','income','income','#ffffff')`);
  await before?.(f);
  let view!: ReactTestRenderer;
  // As in the app: after a write, the parent asks the screen to read again.
  const screen = (refreshKey: number) => (
    <TransactionsScreenWithAdd activeTheme="dark" database={f.database} refreshKey={refreshKey}
      onForceRefresh={() => view.update(screen(refreshKey + 1))} initialDraft={isNew ? { accountId: '', action: 'create' } : undefined} />
  );
  await act(async () => { view = create(screen(0)); });
  const form = () => view.root.findByType(AddTransactionModal);
  const controls = () => form().findAll(node => typeof node.type !== 'string' && typeof node.props.onPress === 'function'
    && typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityState);
  /** What TalkBack says of the controls that start with this text. */
  const said = (start: string) => [...new Set(controls().map(node => String(node.props.accessibilityLabel)).filter(label => label.startsWith(start)))];
  const tap = (start: string) => act(async () => {
    await controls().find(node => String(node.props.accessibilityLabel).startsWith(start))!.props.onPress();
  });
  const write = (label: string, text: string) => act(async () =>
    form().findAllByType(TextInput).find(node => node.props.accessibilityLabel === label)!.props.onChangeText(text));
  const paysWith = () => said('Pagas con')[0];
  const choose = async (option: string) => { await tap('Pagas con'); await tap(option); };
  const chips = () => form().findAllByType(ChoiceChip).filter(chip => Number.isNaN(Number(chip.props.label)))
    .map(chip => `${chip.props.label}${chip.props.selected ? '*' : ''}`);
  const installments = () => { const p = form().props; return [p.creditInstallmentCount, p.hasInterestFreeInstallments, p.interestFreeInstallmentCount]; };
  const fill = async (category = 'a') => {
    await write('Importe en pesos', '3000');
    await write('Descripción', 'Tienda');
    await act(async () => form().props.setNewCategory(category));
  };
  const save = () => act(async () => form().props.onSave());
  const money = (): Money => Object.fromEntries((f.native.prepare('SELECT id, name, balance_amount AS balance, debt_balance_amount AS debt FROM accounts').all() as
    { id: string; name: string; balance: number; debt: number | null }[]).map(row => [row.name, [row.balance, row.debt ?? 0]]));
  /** Accounts, by name, whose balance or debt is not the one of `start`, with the difference. */
  const moved = (start: Money) => Object.fromEntries(Object.entries(money())
    .map(([name, [balance, debt]]) => [name, [balance - (start[name]?.[0] ?? 0), debt - (start[name]?.[1] ?? 0)]] as const)
    .filter(([, change]) => change.some(Boolean)));
  const row = () => f.native.prepare(`SELECT a.name AS account, t.payment_method AS method, t.credit_card_hint AS hint
    FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE t.amount = 3000 AND t.id NOT LIKE '%-in'`).all();
  const plans = () => f.native.prepare('SELECT account_id AS account, installment_count AS count FROM installment_purchases').all();
  const edit = async (name: string) => {
    const card = view.root.findAllByType(TransactionCard).find(node => node.props.tx.merchantName === name)!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
  };
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  return { ...f, view, form, said, tap, write, paysWith, choose, chips, installments, fill, saveForm: save, money, moved, row, plans, edit, close };
}
type Screen = Awaited<ReturnType<typeof setup>>;

const createCard = async (s: Screen) => {
  await s.choose('Crear tarjeta');
  const cardForm = () => s.view.root.findByType(CreditCardFormModal).props;
  await act(async () => cardForm().onChange({ ...cardForm().form, name: 'Nueva', bankName: 'Nueva', creditLimit: '1000000' }));
  await act(async () => cardForm().onSave());
};
const createBank = async (s: Screen, field = 'Pagas con') => {
  await s.tap(field);
  await s.write('Nuevo banco o cuenta', 'Fresco');
  await s.tap('Crear banco');
};
const other = async (s: Screen, name: string) => { await s.choose('Otra tarjeta'); await s.write('Nombre de la tarjeta', name); };

describe('an expense is saved on the account in sight, and only its balance or its debt changes', () => {
  test.each<[string, (s: Screen) => Promise<unknown>, string, string, 'debit' | 'credit']>([
    ['the proposed one', async () => undefined, 'Banco, Cuenta débito', 'Banco', 'debit'],
    ['another debit account', s => s.choose('Destino,'), 'Destino, Cuenta débito', 'Destino', 'debit'],
    ['cash', s => s.choose('Billetera,'), 'Billetera, Efectivo', 'Billetera', 'debit'],
    ['a card', s => s.choose('Oro,'), 'Oro, Tarjeta de crédito', 'Oro', 'credit'],
    ['a card and then an account', async s => { await s.choose('Oro,'); await s.choose('Destino,'); }, 'Destino, Cuenta débito', 'Destino', 'debit'],
    ['another card, with a new name', s => other(s, 'Nequi Oro'), 'Nequi Oro, Tarjeta por clasificar', 'Tarjeta por clasificar', 'credit'],
    ['another card, with the exact name of one', s => other(s, 'visa'), 'visa, Tarjeta de crédito', 'Visa', 'credit'],
    ['another card and then a card', async s => { await other(s, 'Nequi'); await s.tap('Oro,'); }, 'Oro, Tarjeta de crédito', 'Oro', 'credit'],
    ['a new bank', createBank,
      'Fresco, Cuenta débito', 'Fresco', 'debit'],
    ['a new card', createCard, 'Nueva, Tarjeta de crédito', 'Nueva', 'credit'],
  ])('%s', async (_name, choose, shown, account, method) => {
    const s = await setup();
    try {
      const start = s.money();
      await s.fill();
      await choose(s);
      expect(s.paysWith()).toBe(`Pagas con, ${shown}`);
      await s.saveForm();
      expect(alert).not.toHaveBeenCalled();
      // The written name is what later classifies the purchase.
      expect(s.row()).toEqual([expect.objectContaining({ account, method, ...(account === 'Tarjeta por clasificar' ? { hint: 'Nequi Oro' } : {}) })]);
      // A purchase waiting for its card is in no debt until it is classified.
      expect(s.moved(start)).toEqual(account === 'Tarjeta por clasificar' ? {} : { [account]: method === 'debit' ? [-3000, 0] : [0, 3000] });
    } finally { await s.close(); }
  });

  test('tapping the marked account is choosing it: a proposal that arrives later does not change it', async () => {
    let arrive!: (uses: repositories.AccountUse[]) => void;
    const original = repositories.createSqliteTransactionRepository;
    jest.spyOn(repositories, 'createSqliteTransactionRepository').mockImplementation(database =>
      Object.assign(original(database), { getAccountUses: () => new Promise(resolve => { arrive = resolve; }) }));
    const s = await setup();
    try {
      await s.choose('Banco,');
      await act(async () => arrive([{ type: 'expense', accountId: 'gold' }]));
      expect(s.paysWith()).toBe('Pagas con, Banco, Cuenta débito');
    } finally { await s.close(); }
  });

  test('an income and a transfer only offer debit accounts', async () => {
    const s = await setup();
    const debit = ['Banco, Cuenta débito', 'Destino, Cuenta débito', 'Billetera, Efectivo'];
    const offered = () => ['Banco,', 'Destino,', 'Billetera,', 'Visa', 'Oro', 'Otra tarjeta', 'Crear tarjeta', 'Antigua', 'Cuenta vieja', 'Tarjeta por'].flatMap(s.said);
    try {
      await s.tap('Ingreso');
      await s.tap('Cuenta de destino');
      expect(offered()).toEqual(debit);
      await s.tap('Destino,');
      const start = s.money();
      await s.fill('s1');
      await s.saveForm();
      expect([s.row(), s.moved(start)]).toEqual([[{ account: 'Destino', method: 'debit', hint: null }], { Destino: [3000, 0] }]);
      await act(async () => s.view.root.findAllByType(Text).find(text => text.props.children === 'Agregar')!.props.onPress());
      await s.tap('Transferir');
      await s.tap('Cuenta de origen');
      expect(offered()).toEqual(debit);
      await s.tap('Destino,');
      expect(s.said('Cuenta de origen')).toEqual(['Cuenta de origen, Destino, Cuenta débito']);
      await act(async () => s.form().props.setNewTargetAccount('bank'));
      await s.write('Importe en pesos', '2000');
      await s.write('Descripción', 'Traslado');
      const beforeTransfer = s.money();
      await s.saveForm();
      expect(alert).not.toHaveBeenCalled();
      expect(s.moved(beforeTransfer)).toEqual({ Destino: [-2000, 0], Banco: [2000, 0] });
    } finally { await s.close(); }
  });
});

test.each<[string, (s: Screen) => Promise<unknown>, string]>([
  ['the proposed one', async () => undefined, 'Destino'],
  ['a new bank', s => createBank(s, 'Cuenta de destino'), 'Fresco'],
])('an income is saved on %s, the one in sight', async (_name, choose, account) => {
  const s = await setup({ before: async f => f.native.exec(`INSERT INTO transactions (id,amount,currency,description,date,account_id,type,direction,status,created_at,updated_at)
    VALUES ('in',1000,'COP','Antes','2026-10-01','target','income','inflow','posted','2026-10-01','2026-10-01')`) });
  try {
    await s.tap('Ingreso');
    const start = s.money();
    await s.fill('s1');
    await choose(s);
    expect(s.said('Cuenta de destino')).toEqual([`Cuenta de destino, ${account}, Cuenta débito`]);
    await s.saveForm();
    expect(alert).not.toHaveBeenCalled();
    expect(s.moved(start)).toEqual({ [account]: [3000, 0] });
  } finally { await s.close(); }
});

describe('installments', () => {
  const sixWithTwoFree = async (s: Screen) => {
    await s.fill();
    await s.choose('Visa,');
    await s.tap('6 cuotas');
    await s.tap('Cuotas sin intereses');
    await s.tap('2 sin intereses');
    expect(s.installments()).toEqual(['6', true, '2']);
  };
  const notes = (s: Screen) => s.native.prepare('SELECT notes FROM transactions WHERE amount = 3000').all();

  test('another card, also one not created, keeps them', async () => {
    const s = await setup();
    try {
      await sixWithTwoFree(s);
      await other(s, 'Nequi');
      expect(s.installments()).toEqual(['6', true, '2']);
      await s.tap('Oro,');
      expect(s.installments()).toEqual(['6', true, '2']);
      await s.saveForm();
      expect(s.plans()).toEqual([{ account: 'gold', count: 6 }]);
      expect(notes(s)).toEqual([{ notes: 'Crédito • Registro manual | Cuotas: 6 | Sin intereses: 2' }]);
    } finally { await s.close(); }
  });

  test.each<[string, (s: Screen) => Promise<unknown>]>([
    ['a debit account', s => s.choose('Banco,')],
    ['another type of movement', async s => { await s.tap('Ingreso'); await s.tap('Gasto'); }],
    ['a new bank', createBank],
  ])('%s clears them, and they do not come back with a card', async (_name, leave) => {
    const s = await setup();
    try {
      await sixWithTwoFree(s);
      await leave(s);
      expect([s.installments(), s.said('6 cuotas')]).toEqual([['1', false, ''], []]);
      await s.choose('Visa,');
      expect(s.installments()).toEqual(['1', false, '']);
      await s.choose('Banco,');
      await act(async () => s.form().props.setNewCategory('a'));
      await s.saveForm();
      expect([s.plans(), notes(s)]).toEqual([[], [{ notes: 'Débito • Registro manual' }]]);
    } finally { await s.close(); }
  });

  const onVisa = { accountId: 'card', operationType: 'Crédito' as const, installmentCountInput: '6', hasInterestFreeInstallments: true, interestFreeInstallmentCountInput: '2' };
  test.each<[string, object, (s: Screen) => Promise<unknown>, Money, unknown[]]>([
    ['from a card to an account', onVisa, s => s.choose('Banco,'), { Banco: [-3000, 0], Visa: [0, -3000] }, []],
    ['from a card to another', onVisa, s => s.choose('Oro,'), { Visa: [0, -3000], Oro: [0, 3000] }, [{ account: 'gold', count: 6 }]],
    ['from a card to one not created', onVisa, s => other(s, 'Nequi'), { Visa: [0, -3000] }, [{ account: PENDING, count: 6 }]],
    ['from an account to a card', {}, s => s.choose('Oro,'), { Banco: [3000, 0], Oro: [0, 3000] }, []],
    ['from the purchases to classify to a card', { ...onVisa, accountId: undefined, creditCardHint: 'Nequi' }, s => s.choose('Oro,'),
      { Oro: [0, 3000] }, [{ account: 'gold', count: 6 }]],
  ])('editing a purchase %s moves the money and its plan', async (_name, saved, leave, change, plans) => {
    const s = await setup({ isNew: false, before: f => f.save({ amount: 3000, merchantName: 'Tienda', ...saved }) });
    try {
      const start = s.money();
      await s.edit('Tienda');
      await leave(s);
      await s.saveForm();
      expect(alert).not.toHaveBeenCalled();
      expect([s.moved(start), s.plans()]).toEqual([change, plans]);
    } finally { await s.close(); }
  });
});

describe('editing without touching «Pagas con»', () => {
  const PLAN = { installmentCountInput: '6', hasInterestFreeInstallments: true, interestFreeInstallmentCountInput: '2', amount: 3000, merchantName: 'Tienda',
    operationType: 'Crédito' as const, currentDate: FINANCIAL_TEST_DATE };
  const kept = (s: Screen) => [s.native.prepare(`SELECT account_id, target_account_id, type, payment_method, credit_card_hint, amount, notes, category_id
      FROM transactions ORDER BY id`).all(),
    s.native.prepare('SELECT account_id, installment_count, total_amount, monthly_amount, first_due_date, paid_installments, status FROM installment_purchases').all(), s.money()];

  test.each<[string, (f: Fixture) => Promise<unknown>, string, string]>([
    ['a card with another written name', f => f.save({ ...PLAN, accountId: 'card', creditCardHint: 'Mi visa' }), 'Pagas con, Visa, Tarjeta de crédito', 'Visa,'],
    ['a purchase to classify', f => f.save({ ...PLAN, accountId: undefined, creditCardHint: 'Nequi' }), 'Pagas con, Nequi, Tarjeta por clasificar', 'Otra tarjeta'],
    // It was written before the card with that name existed: it only moves when the person confirms it (D-U17).
    ['a purchase to classify with the name of a card', async f => {
      await f.save({ ...PLAN, accountId: undefined, creditCardHint: 'Platino' });
      f.native.exec("UPDATE accounts SET name = 'Platino' WHERE id = 'gold'");
    }, 'Pagas con, Platino, Tarjeta por clasificar', 'Otra tarjeta'],
    ['a debit account', f => f.save({ amount: 3000, merchantName: 'Tienda' }), 'Pagas con, Banco, Cuenta débito', 'Banco,'],
  ])('%s keeps everything, also after tapping the marked one', async (_name, before, shown, marked) => {
    for (const taps of [false, true]) {
      const s = await setup({ isNew: false, before });
      try {
        const start = kept(s);
        await s.edit('Tienda');
        expect(s.paysWith()).toBe(shown);
        if (taps) await s.choose(marked);
        await s.write('Descripción', 'Tienda nueva');
        await s.saveForm();
        expect(alert).not.toHaveBeenCalled();
        expect(s.native.prepare('SELECT merchant_name AS name FROM transactions').all()).toEqual([{ name: 'Tienda nueva' }]);
        expect(kept(s)).toEqual(start);
      } finally { await s.close(); }
    }
  });

  test('a closed card stays in sight and is not offered; the save is rejected without writes until another is chosen', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const s = await setup({ isNew: false, before: async f => {
      await f.save({ ...PLAN, accountId: 'card', creditCardHint: 'Mi visa' });
      f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'card'");
    } });
    try {
      const start = kept(s);
      await s.edit('Tienda');
      const { newAccount, newOperationType, newCreditCardHint } = s.form().props;
      expect([s.paysWith(), newAccount, newOperationType, newCreditCardHint, ...s.installments()])
        .toEqual(['Pagas con, Visa, Tarjeta de crédito, Cerrada', 'card', 'Crédito', 'Mi visa', '6', true, '2']);
      await s.tap('Pagas con');
      expect(['Visa', 'Antigua', 'Cuenta vieja', 'Tarjeta por clasificar', 'Otra tarjeta', 'Crear tarjeta'].flatMap(s.said)).toEqual(['Crear tarjeta']);
      await s.saveForm();
      expect([alert.mock.calls.length, s.form().props.visible, kept(s)]).toEqual([1, true, start]);
      const before = s.money();
      await s.tap('Oro,');
      await s.saveForm();
      expect([s.row(), s.plans()]).toEqual([[{ account: 'Oro', method: 'credit', hint: 'Oro' }], [{ account: 'gold', count: 6 }]]);
      // Only the new one: the reconciliation skips closed cards, whose debt stays (PLAN.md, pending of this stage).
      expect(s.moved(before)).toMatchObject({ Oro: [0, 3000] });
    } finally { await s.close(); }
  });

  test.each<[string, string, string, string, Money]>([
    ['from an account', 'bank', 'debit', 'Banco, Cuenta débito', { Banco: [3000, 0], Destino: [-3000, 0] }],
    ['from a card, kept in sight', 'card', 'credit', 'Visa, Tarjeta de crédito', { Destino: [-3000, 0] }],
  ])('a refund paid %s is not offered cards', async (_name, account, method, shown, change) => {
    const before = async (f: Fixture) => f.native.exec(`INSERT INTO transactions (id,amount,currency,description,merchant_name,date,account_id,type,direction,status,payment_method,created_at,updated_at)
      VALUES ('refund',3000,'COP','Tienda','Tienda','2026-10-11','${account}','refund','outflow','posted','${method}','2026-10-11','2026-10-11')`);
    const s = await setup({ isNew: false, before });
    try {
      const start = s.money();
      await s.edit('Tienda');
      expect(s.paysWith()).toBe(`Pagas con, ${shown}`);
      await s.tap('Pagas con');
      expect(['Banco,', 'Destino,', 'Billetera,', 'Visa', 'Oro', 'Otra tarjeta', 'Crear tarjeta'].flatMap(s.said))
        .toEqual(['Banco, Cuenta débito', 'Destino, Cuenta débito', 'Billetera, Efectivo']);
      await s.tap('Destino,');
      await s.saveForm();
      expect(alert).not.toHaveBeenCalled();
      expect(s.native.prepare('SELECT type, direction, account_id AS account, payment_method AS method FROM transactions').all())
        .toEqual([{ type: 'refund', direction: 'outflow', account: 'target', method: 'debit' }]);
      expect(s.moved(start)).toEqual(change);
    } finally { await s.close(); }
  });

  test('an old refund on a card keeps it, and no money moves', async () => {
    const s = await setup({ isNew: false, before: async f => f.native.exec(`INSERT INTO transactions (id,amount,currency,description,merchant_name,date,account_id,type,direction,status,payment_method,created_at,updated_at)
      VALUES ('refund',3000,'COP','Tienda','Tienda','2026-10-11','card','refund','outflow','posted','credit','2026-10-11','2026-10-11')`) });
    try {
      const start = s.money();
      await s.edit('Tienda');
      await s.write('Descripción', 'Tienda nueva');
      await s.saveForm();
      expect(alert).not.toHaveBeenCalled();
      expect(s.native.prepare('SELECT merchant_name AS name, type, direction, account_id AS account, payment_method AS method FROM transactions').all())
        .toEqual([{ name: 'Tienda nueva', type: 'refund', direction: 'outflow', account: 'card', method: 'credit' }]);
      expect(s.moved(start)).toEqual({});
    } finally { await s.close(); }
  });

  test('a card payment keeps its account and its card, and only offers debit accounts', async () => {
    const s = await setup({ isNew: false, before: async f => {
      await f.save({ ...PLAN, accountId: 'card', amount: 9000 });
      f.native.exec(`INSERT INTO transactions (id,amount,currency,description,merchant_name,date,account_id,target_account_id,type,direction,status,payment_method,created_at,updated_at)
        VALUES ('payment',3000,'COP','Pago Visa','Pago Visa','2026-10-11','bank','card','creditCardPayment','outflow','posted','debit','2026-10-11','2026-10-11');
        UPDATE accounts SET debt_balance_amount = 6000 WHERE id = 'card'`);
    } });
    try {
      const accounts = () => s.native.prepare("SELECT account_id, target_account_id, type, payment_method, amount FROM transactions WHERE id = 'payment'").all();
      const start = [accounts(), s.money()];
      await s.edit('Pago Visa');
      expect(s.said('Cuenta de origen')).toEqual(['Cuenta de origen, Banco, Cuenta débito']);
      await s.tap('Cuenta de origen');
      expect(['Banco,', 'Visa', 'Oro', 'Otra tarjeta', 'Crear tarjeta'].flatMap(s.said)).toEqual(['Banco, Cuenta débito']);
      await s.write('Descripción', 'Abono');
      await s.saveForm();
      expect(alert).not.toHaveBeenCalled();
      expect([accounts(), s.money()]).toEqual(start);
    } finally { await s.close(); }
  });
});

describe('categories in sight', () => {
  const used = async (f: Fixture) => {
    for (const [index, category] of ['c', 'b', 'c', 'd'].entries())
      f.native.prepare(`INSERT INTO transactions (id,amount,currency,description,date,account_id,category_id,type,direction,status,created_at,updated_at)
        VALUES (?,1000,'COP','Antes','2026-10-01','bank',?,'expense','outflow','posted',?,'2026-10-01')`).run(`u${index}`, category, `2026-10-0${index + 1}`);
  };

  test('the last two used of the type; the chosen one is added as marked, and they do not change while the form is open', async () => {
    const s = await setup({ before: used });
    try {
      expect(s.chips()).toEqual(['Droguería', 'Cine']);
      await s.tap('Más');
      expect(s.chips()).toEqual(['Arriendo', 'Bus', 'Cine', 'Droguería']);
      await s.tap('Arriendo');
      expect(s.chips()).toEqual(['Droguería', 'Cine', 'Arriendo*']);
      await s.tap('Cine');
      expect(s.chips()).toEqual(['Droguería', 'Cine*']);
      // A movement registered elsewhere, and the read that a new category causes: the options stay where they were.
      s.native.exec(`INSERT INTO transactions (id,amount,currency,description,date,account_id,category_id,type,direction,status,created_at,updated_at)
        VALUES ('late',1000,'COP','Otro','2026-10-01','bank','b','expense','outflow','posted','2026-10-09','2026-10-09')`);
      await s.tap('Más');
      await s.write('Nueva categoría', 'Aseo');
      await s.tap('Crear categoría');
      expect(s.chips()).toEqual(['Droguería', 'Cine', 'Aseo*']);
      // The form of the card hides this one for a moment.
      await createCard(s);
      expect(s.chips()).toEqual(['Droguería', 'Cine', 'Aseo*']);
      await s.tap('Ingreso');
      // Without history, the first ones of the catalogue.
      expect(s.chips()).toEqual(['Bono', 'Salario']);
      await s.tap('Gasto');
      expect(s.chips()).toEqual(['Droguería', 'Cine']);
    } finally { await s.close(); }
  });

  test('the category of a rule is shown as marked without opening «Más», and it is the one saved', async () => {
    const s = await setup({ before: async f => {
      await used(f);
      f.native.exec(`INSERT INTO merchant_mappings (id,raw_merchant_text,normalized_merchant_name,category_id,created_at,updated_at)
        VALUES ('r','Tienda','Tienda','a','2026-10-01','2026-10-01')`);
    } });
    try {
      await s.write('Importe en pesos', '3000');
      await s.write('Descripción', 'Tienda');
      expect(s.chips()).toEqual(['Droguería', 'Cine', 'Arriendo*']);
      await s.saveForm();
      expect(s.native.prepare('SELECT category_id AS category FROM transactions WHERE amount = 3000').all()).toEqual([{ category: 'a' }]);
    } finally { await s.close(); }
  });

  test('while the last ones are not read there is only «Más»; if they cannot be read, the first ones appear', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    let fail!: (error: Error) => void;
    const original = repositories.createSqliteTransactionRepository;
    jest.spyOn(repositories, 'createSqliteTransactionRepository').mockImplementation(database =>
      Object.assign(original(database), { getAccountUses: () => new Promise((_resolve, reject) => { fail = reject; }) }));
    const s = await setup({ before: used });
    try {
      expect([s.chips(), s.said('Más')]).toEqual([[], ['Más']]);
      await act(async () => fail(new Error('synthetic')));
      expect(s.chips()).toEqual(['Arriendo', 'Bus']);
    } finally { await s.close(); }
  });
});
