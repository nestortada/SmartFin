// Stage 4.5, D-U5 (docs/fase-4/PLAN.md): «Agregar» opens the form of Movements with its default values. Real screen on
// real SQLite in Node, synthetic data.
import React from 'react';
import { Alert, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { TransactionsScreen, type TransactionsInitialDraft } from '../src/modules/transactions/ui/TransactionsScreen';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { SQLiteCommandFailure } from '../src/database/atomicSQLite';
import { createWriteGuard, WriteGuardContext } from '../src/shared/hooks';
import { TransactionsScreenWithAdd } from './helpers/TransactionsScreenWithAdd';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

test.each([['with accounts', true], ['without any account', false]])('«Agregar» opens the form once, %s', async (_name, withAccounts) => {
  const f = await financialIntegrityFixture();
  if (!withAccounts) f.native.exec('DELETE FROM accounts');
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','Vida','#ffffff')`);
  const consumed = jest.fn();
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<TransactionsScreen activeTheme="dark" database={f.database} onForceRefresh={() => undefined}
      initialDraft={{ accountId: '', action: 'create' }} onInitialDraftConsumed={consumed} />);
  });
  try {
    const form = view.root.findByType(AddTransactionModal).props;
    expect(form.visible).toBe(true);
    expect([form.newAccount, form.newCategory, form.newAmount]).toEqual([withAccounts ? 'bank' : '', 'fun', '']);
    expect(consumed).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => view.unmount());
    f.native.close();
  }
});

test('saving or closing the form goes back once; asked for in Movements, or with a card to create, it stays', async () => {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','Vida','#ffffff')`);
  const closed = jest.fn();
  const open = async (draft: TransactionsInitialDraft) => {
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(<TransactionsScreenWithAdd activeTheme="dark" database={f.database} onDraftClosed={closed}
        onForceRefresh={() => undefined} initialDraft={draft} />);
    });
    const form = () => view.root.findByType(AddTransactionModal).props;
    return { form, fill: () => act(async () => { form().setNewAmount('3000'); form().setNewMerchant('Tienda'); form().setNewCategory('fun'); }), end: () => act(async () => view.unmount()) };
  };
  const saved = () => Number((f.native.prepare('SELECT count(*) AS n FROM transactions').all()[0] as { n: number }).n);
  const NEW = { accountId: '', action: 'create' } as const;
  try {
    for (const [draft, returns] of [[NEW, 1], [{ ...NEW, stay: true }, 0], [{ accountId: 'bank', action: 'payment' }, 1]] as const) {
      for (const save of [true, false]) {
        const screen = await open(draft);
        closed.mockClear();
        const before = saved();
        if (save) await screen.fill();
        // Two taps on «Guardar» before the next render write one movement.
        await act(async () => { if (save) await Promise.all([screen.form().onSave(), screen.form().onSave()]); else screen.form().onClose(); });
        expect([closed.mock.calls.length, saved() - before]).toEqual([returns, save ? 1 : 0]);
        expect(closed.mock.calls.flat().filter(Boolean)).toEqual([]); // only the expense of a subscription goes back with its id
        expect(screen.form().visible).toBe(false);
        await screen.end();
      }
    }
    const screen = await open(NEW);
    closed.mockClear();
    await screen.fill();
    await act(async () => { screen.form().setNewOperationType('Crédito'); screen.form().setNewAccount(''); screen.form().setNewCreditCardHint('Desconocida'); });
    await act(async () => screen.form().onSave());
    expect(f.native.prepare('SELECT count(*) AS n FROM smart_alerts').all()).toEqual([{ n: 1 }]);
    expect(closed).not.toHaveBeenCalled();
    await screen.end();
  } finally {
    f.native.close();
  }
});

test('a second tap on «Agregar» does not empty the open form', async () => {
  const f = await financialIntegrityFixture();
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<TransactionsScreenWithAdd activeTheme="dark" database={f.database} onForceRefresh={() => undefined} />); });
  const add = () => act(async () => view.root.findAllByType(Text).find(text => text.props.children === 'Agregar')!.props.onPress());
  const form = () => view.root.findByType(AddTransactionModal).props;
  try {
    await add();
    await act(async () => form().setNewAmount('3000'));
    await add();
    expect([form().visible, form().newAmount]).toEqual([true, '3000']);
  } finally {
    await act(async () => view.unmount());
    f.native.close();
  }
});

test.each(['rolled back', 'unconfirmed'])('a save that ends %s keeps the form open and does not go back', async result => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','Vida','#ffffff')`);
  const guard = createWriteGuard();
  const { write } = guard;
  jest.spyOn(guard, 'write').mockImplementation(() => write(async () => {
    throw new SQLiteCommandFailure({ status: result === 'unconfirmed' ? 'unknown' : 'rolledBack', error: new Error('synthetic') });
  }));
  const closed = jest.fn();
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<WriteGuardContext.Provider value={guard}><TransactionsScreenWithAdd activeTheme="dark" database={f.database}
      onDraftClosed={closed} onForceRefresh={() => undefined} initialDraft={{ accountId: '', action: 'create' }} /></WriteGuardContext.Provider>);
  });
  const form = () => view.root.findByType(AddTransactionModal).props;
  try {
    await act(async () => { form().setNewAmount('3000'); form().setNewMerchant('Tienda'); form().setNewCategory('fun'); });
    await act(async () => form().onSave());
    expect(guard.write).toHaveBeenCalledTimes(1);
    expect([form().visible, form().newAmount, closed.mock.calls.length]).toEqual([true, '3000', 0]);
    expect(alert).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => view.unmount());
    f.native.close();
    jest.restoreAllMocks();
  }
});
