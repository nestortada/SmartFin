// Fase 4.2A1, fallo 4 (D-U11, docs/fase-4/PLAN.md §2.2): la regla automática viene desactivada, no toca movimientos ya
// guardados y solo propone categoría al registrar. Pantalla real sobre SQLite real en Node, datos sintéticos.
import React from 'react';
import { Alert, Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { TransactionsScreenWithAdd } from './helpers/TransactionsScreenWithAdd';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { createSqliteCategoryRepository } from '../src/modules/categories/repositories';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { proposeMerchantCategory } from '../src/modules/transactions/useCases/proposeMerchantCategory';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { MovementSwitch } from '../src/modules/transactions/ui/components/MovementSwitch';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';

jest.mock('../src/modules/transactions/useCases/proposeMerchantCategory', () => {
  const actual = jest.requireActual('../src/modules/transactions/useCases/proposeMerchantCategory');
  return { proposeMerchantCategory: jest.fn(actual.proposeMerchantCategory) };
});
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30000);
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

async function setup(
  rules: Array<[merchant: string, categoryId: string, createdAt: string]> = [],
  screen: Partial<React.ComponentProps<typeof TransactionsScreen>> = {},
) {
  const f = await financialIntegrityFixture({ managed: true });
  // More than one of each type: the form chooses none.
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES
    ('rent','Arriendo','expense','Vida','#ffffff'), ('food','Mercado','expense','Vida','#ffffff'),
    ('fun','Ocio','expense','Vida','#ffffff'), ('salary','Salario','income','income','#ffffff'), ('gift','Bono','income','income','#ffffff')`);
  for (const [index, [merchant, categoryId, createdAt]] of rules.entries()) f.native.prepare(`INSERT INTO merchant_mappings
    (id,raw_merchant_text,normalized_merchant_name,category_id,created_at,updated_at) VALUES (?,?,?,?,?,?)`)
    .run(`rule-${index}`, merchant, merchant, categoryId, createdAt, createdAt);
  await f.save({ amount: 1000, categoryId: 'rent', merchantName: 'La Esquina' });
  // A stored name can have spaces at the ends.
  f.native.exec("UPDATE transactions SET merchant_name = 'La Esquina ' WHERE amount = 1000");
  await f.save({ amount: 2000, categoryId: 'rent', merchantName: 'La Esquina' });
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<TransactionsScreenWithAdd activeTheme="dark" database={f.database} onForceRefresh={() => {}} {...screen} />);
  });
  const form = () => view.root.findByType(AddTransactionModal);
  const categorization = () => view.root.findByType(CategorizationModal);
  const ruleSwitch = () => categorization().findByType(MovementSwitch);
  const pressText = async (label: string) => {
    let node = view.root.findAllByType(Text).find(text => text.props.children === label)!;
    while (!node.props.onPress) node = node.parent!;
    await act(async () => { await node.props.onPress(); });
  };
  const categorize = async (amount: number) => {
    const card = view.root.findAllByType(TransactionCard).find(node => node.props.tx.amount === amount)!;
    await act(async () => card.props.onPress(card.props.tx));
    // The person picks «Mercado» in «Más».
    await pressText('Más');
    await pressText('Mercado');
  };
  const merchant = async (text: string) => act(async () => form().findAllByType(TextInput)
    .find(input => String(input.props.placeholder).startsWith('Ej: Cena') || String(input.props.placeholder).startsWith('Ej: Pago'))!
    .props.onChangeText(text));
  const movements = () => f.native.prepare('SELECT amount, category_id AS category FROM transactions ORDER BY amount').all();
  const rows = () => f.native.prepare('SELECT raw_merchant_text AS merchant, category_id AS category FROM merchant_mappings').all();
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  return { ...f, view, form, categorization, ruleSwitch, pressText, categorize, merchant, movements, rows, close };
}

test('the rule is off by default: only the chosen movement changes and no rule is saved', async () => {
  const s = await setup();
  try {
    const before = await s.snapshot();
    await s.categorize(1000);
    expect(s.ruleSwitch().props.checked).toBe(false);
    await s.pressText('Guardar categoría');
    expect(s.movements()).toEqual([{ amount: 1000, category: 'food' }, { amount: 2000, category: 'rent' }]);
    expect(s.rows()).toEqual([]);
    expect(await s.snapshot()).toEqual(before);
  } finally { await s.close(); }
});

test('saving a rule keeps every other movement of that merchant and proposes the category in the next one', async () => {
  const s = await setup();
  try {
    await s.categorize(1000);
    await act(async () => s.ruleSwitch().props.onChange(true));
    await s.pressText('Guardar categoría');
    expect(s.movements()).toEqual([{ amount: 1000, category: 'food' }, { amount: 2000, category: 'rent' }]);
    expect(s.rows()).toEqual([{ merchant: 'La Esquina', category: 'food' }]);

    await s.pressText('Agregar');
    expect(s.form().props.newCategory).toBe('');
    await s.merchant('la esquina');
    expect(s.form().props.newCategory).toBe('food');
    await act(async () => s.form().props.setNewAmount('3000'));
    await act(async () => s.form().props.onSave());
    expect(s.movements()).toEqual([
      { amount: 1000, category: 'food' }, { amount: 2000, category: 'rent' }, { amount: 3000, category: 'food' },
    ]);
  } finally { await s.close(); }
});

test('a category chosen by the person is never replaced, even if the merchant changes later', async () => {
  const s = await setup([['La Esquina', 'food', '2026-10-01'], ['Cine', 'rent', '2026-10-01']]);
  try {
    await s.pressText('Agregar');
    await act(async () => s.form().props.setNewCategory('fun'));
    await s.merchant('La Esquina');
    expect(s.form().props.newCategory).toBe('fun');
    await s.merchant('Cine');
    expect(s.form().props.newCategory).toBe('fun');
    // A new form starts without a choice.
    const discard = jest.spyOn(Alert, 'alert').mockImplementation((_title, _text, buttons) => buttons?.[1]?.onPress?.());
    await act(async () => s.form().props.onClose());
    discard.mockRestore();
    await s.pressText('Agregar');
    await s.merchant('La Esquina');
    expect(s.form().props.newCategory).toBe('food');
    // Accepting the proposal by choosing it is also a choice.
    await act(async () => s.form().props.setNewCategory('food'));
    await s.merchant('Cine');
    expect(s.form().props.newCategory).toBe('food');
  } finally { await s.close(); }
});

test('the category that comes with a subscription charge is kept', async () => {
  const s = await setup([['La Esquina', 'food', '2026-10-01']], {
    initialDraft: { accountId: 'bank', action: 'subscriptionExpense', amount: '1.000', categoryId: 'fun', merchantName: 'La Esquina' },
  });
  try {
    expect(s.form().props.visible).toBe(true);
    expect(s.form().props.newMerchant).toBe('La Esquina');
    expect(s.form().props.newCategory).toBe('fun');
  } finally { await s.close(); }
});

test.each(['food', 'fun'])('choosing «%s» while the rule is being read is kept, also when it was already there', async choice => {
  const s = await setup([['La Esquina', 'food', '2026-10-01'], ['Cine', 'rent', '2026-10-01']]);
  try {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const read = jest.mocked(proposeMerchantCategory);
    const actual = jest.requireActual('../src/modules/transactions/useCases/proposeMerchantCategory').proposeMerchantCategory;
    await s.pressText('Agregar');
    await s.merchant('La Esquina');
    expect(s.form().props.newCategory).toBe('food');
    read.mockClear();
    read.mockImplementationOnce(async (...args) => { const proposed = await actual(...args); await gate; return proposed; });
    await s.merchant('Cine');
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => s.form().props.setNewCategory(choice));
    await act(async () => { release(); await new Promise<void>(resolve => setImmediate(() => resolve())); });
    expect(s.form().props.newCategory).toBe(choice);
  } finally { await s.close(); }
});

test('the switch is off again each time the sheet opens', async () => {
  const s = await setup();
  try {
    await s.categorize(1000);
    await act(async () => s.ruleSwitch().props.onChange(true));
    await act(async () => s.categorization().props.onClose());
    await s.categorize(2000);
    expect(s.ruleSwitch().props.checked).toBe(false);
  } finally { await s.close(); }
});

test('if the rule cannot be saved, the movement stays categorized, the list refreshes and the person is told', async () => {
  const refresh = jest.fn();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const s = await setup([], { onForceRefresh: refresh });
  try {
    s.native.exec("CREATE TRIGGER no_rules BEFORE INSERT ON merchant_mappings BEGIN SELECT RAISE(ABORT, 'synthetic'); END;");
    await s.categorize(1000);
    await act(async () => s.ruleSwitch().props.onChange(true));
    await s.pressText('Guardar categoría');
    expect(s.movements()).toEqual([{ amount: 1000, category: 'food' }, { amount: 2000, category: 'rent' }]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls.at(-1)?.[1]).toBe('La categoría se guardó, pero la regla no. Inténtalo de nuevo.');
  } finally { await s.close(); }
});

test('a proposal disappears when the merchant no longer has a rule', async () => {
  const s = await setup([['La Esquina', 'food', '2026-10-01']]);
  try {
    await s.pressText('Agregar');
    await s.merchant('La Esquina');
    expect(s.form().props.newCategory).toBe('food');
    await s.merchant('La Esquina 2');
    expect(s.form().props.newCategory).toBe('');
  } finally { await s.close(); }
});

test('the newest rule of a merchant wins, also after deleting the category of an older one', async () => {
  const s = await setup([['La Esquina', 'food', '2026-10-02'], ['La Esquina', 'fun', '2026-10-01']]);
  try {
    // Deleting a category rewrites updated_at of its rules, which must not make them the newest.
    await createSqliteCategoryRepository(s.database).deleteCategoryAndReassign('fun', 'rent');
    await s.pressText('Agregar');
    await s.merchant('La Esquina');
    expect(s.form().props.newCategory).toBe('food');
  } finally { await s.close(); }
});

test('no proposal for a category of the other type nor while editing a saved movement', async () => {
  const s = await setup([['La Esquina', 'food', '2026-10-01'], ['Empresa', 'salary', '2026-10-01']]);
  try {
    await s.pressText('Agregar');
    await s.merchant('Empresa');
    expect(s.form().props.newCategory).toBe('');
    await s.pressText('Ingreso');
    expect(s.form().props.newCategory).toBe('salary');
    await act(async () => s.form().props.onClose());

    const card = s.view.root.findAllByType(TransactionCard).find(node => node.props.tx.amount === 1000)!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => s.categorization().props.onEditTransaction(card.props.tx));
    await s.merchant('La Esquina');
    expect(s.form().props.newCategory).toBe('rent');
  } finally { await s.close(); }
});
