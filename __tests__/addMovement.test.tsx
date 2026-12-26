// Stage 4.5, D-U5 (docs/fase-4/PLAN.md): «Agregar» opens the form of Movements with its default values. Real screen on
// real SQLite in Node, synthetic data.
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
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
