// Stage 4.6B, PR 2 (docs/fase-4/PLAN.md): the sheet, the amount, the type and the fixed button of the movement form. Real
// screen on real SQLite in Node, synthetic data. The keyboard, TalkBack and the largest font are only checked on a device.
import React from 'react';
import { Alert, Modal, ScrollView, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import { Button } from '../src/shared/components';
import { TransactionsScreenWithAdd } from './helpers/TransactionsScreenWithAdd';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30_000);
let alert: jest.SpyInstance;
beforeEach(() => { alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined); });
afterEach(() => jest.restoreAllMocks());

async function setup(before = '') {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES
    ('fun','Ocio','expense','Vida','#ffffff'), ('salary','Bono','income','income','#ffffff'); ${before}`);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<TransactionsScreenWithAdd activeTheme="dark" database={f.database} onForceRefresh={() => undefined}
      initialDraft={before ? undefined : { accountId: 'bank', action: 'create' }} />);
  });
  const form = () => view.root.findByType(AddTransactionModal);
  const input = (label: string) => form().findAllByType(TextInput).find(node => node.props.accessibilityLabel === label)!;
  const write = (label: string, text: string) => act(async () => input(label).props.onChangeText(text));
  const saved = () => f.native.prepare("SELECT amount, account_id AS account FROM transactions WHERE merchant_name = 'Tienda'").all();
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  return { ...f, view, form, input, write, saved, close };
}
const isInside = (node: ReactTestInstance, type: React.ElementType) => {
  for (let at = node.parent; at; at = at.parent) if (at.type === type) return true;
  return false;
};

test('«Guardar gasto» is outside the scroll, and two taps write one movement', async () => {
  const s = await setup();
  try {
    const button = () => s.form().findAllByType(Button).find(node => node.props.label === 'Guardar gasto')!;
    expect(isInside(button(), Modal)).toBe(true);
    expect(isInside(button(), ScrollView)).toBe(false);
    expect(isInside(s.input('Importe en pesos'), ScrollView)).toBe(true);
    await s.write('Importe en pesos', '3000');
    await s.write('Descripción', 'Tienda');
    await act(async () => { s.form().props.setNewCategory('fun'); s.form().props.setNewAccount('bank'); s.form().props.setNewOperationType('Débito'); });
    const tap = button().findAll(node => node.props.accessibilityLabel === 'Guardar gasto' && node.props.onPress)[0]!.props.onPress;
    await act(async () => { tap(); tap(); });
    expect(s.saved()).toEqual([{ amount: 3000, account: 'bank' }]);
    expect(s.form().props.visible).toBe(false);
  } finally { await s.close(); }
});

test.each([
  ['-5000', '-5.000', undefined],
  ['−5.000', '-5.000', undefined],
  ['$ -5.000', '-5.000', undefined],
  ['(5.000)', '-5.000', undefined],
  ['Cuota - 1500', '1.500', 1500],
  ['5000-', '5.000', 5000],
])('pasting «%s» shows %s and saves %p', async (pasted, shown, amount) => {
  const s = await setup();
  try {
    await s.write('Importe en pesos', pasted);
    expect(s.input('Importe en pesos').props.value).toBe(shown);
    await s.write('Descripción', 'Tienda');
    await act(async () => { s.form().props.setNewCategory('fun'); s.form().props.setNewAccount('bank'); s.form().props.setNewOperationType('Débito'); });
    const before = await s.snapshot();
    await act(async () => s.form().props.onSave());
    expect(s.saved()).toEqual(amount === undefined ? [] : [{ amount, account: 'bank' }]);
    expect((await s.snapshot()).balances.bank).toBe(before.balances.bank! - (amount ?? 0));
    expect([alert.mock.calls.length, s.form().props.visible]).toEqual(amount === undefined ? [1, true] : [0, false]);
  } finally { await s.close(); }
});

test.each([['inflow', 'Ingreso', 'salary'], ['outflow', 'Gasto', 'fun']])(
  'editing a refund (%s), the type already marked keeps its type, account and category', async (direction, label, category) => {
    const s = await setup(`INSERT INTO transactions (id,amount,currency,description,merchant_name,date,account_id,category_id,type,direction,status,created_at,updated_at)
      VALUES ('refund',3000,'COP','Tienda','Tienda','2026-10-01','bank','${category}','refund','${direction}','posted','2026-10-01','2026-10-01');`);
    try {
      const card = s.view.root.findAllByType(TransactionCard).find(node => node.props.tx.id === 'refund')!;
      await act(async () => card.props.onPress(card.props.tx));
      await act(async () => s.view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
      const chosen = () => { const { newType, newAccount, newCategory } = s.form().props; return [newType, newAccount, newCategory]; };
      expect(chosen()).toEqual(['refund', 'bank', category]);
      let node = s.form().findAllByType(Text).find(text => text.props.children === label)!;
      while (!node.props.onPress) node = node.parent!;
      expect(node.props.accessibilityState).toEqual({ selected: true });
      await act(async () => node.props.onPress());
      expect(chosen()).toEqual(['refund', 'bank', category]);
    } finally { await s.close(); }
  });
