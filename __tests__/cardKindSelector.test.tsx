// Stage 4.5 (docs/fase-4/PLAN.md): the selector is the only way to Débito. Real screens on real SQLite in Node, synthetic data.
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

test.each([['Crédito', 'Débito'], ['Débito', 'Crédito']])('from %s the selector opens %s, and the current one does nothing', async (current, other) => {
  const f = await financialIntegrityFixture();
  const change = jest.fn();
  const props = { activeTheme: 'light', database: f.database } as const;
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(current === 'Crédito'
      ? <CreditCardsScreen {...props} onOpenDebitCards={change} />
      : <DebitCardsScreen {...props} onOpenCreditCards={change} onOpenSettings={() => undefined} onOpenTransactionsDraft={() => undefined} />);
  });
  const option = (label: string) => view.root.findAll(node => node.props.accessibilityLabel === label && node.props.onPress)[0]!.props;
  try {
    expect([option(current).accessibilityState.selected, option(other).accessibilityState.selected]).toEqual([true, false]);
    await act(async () => option(current).onPress());
    expect(change).not.toHaveBeenCalled();
    await act(async () => option(other).onPress());
    expect(change).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => view.unmount());
    f.native.close();
  }
});
