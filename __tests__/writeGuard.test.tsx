// Stage 4.5, owner's condition 2 (docs/fase-4/PLAN.md): after a write whose COMMIT was not confirmed, no screen may write
// the same data by another way. Real screens on real SQLite in Node, synthetic data. The native driver is not covered here.
import React from 'react';
import { Alert, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SQLiteCommandFailure } from '../src/database/atomicSQLite';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import type { SmartFinSQLiteDatabase } from '../src/database/sqliteDatabase';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { DebitCardFormModal } from '../src/modules/accounts/ui/components/DebitCardFormModal';
import { CategoriesScreen } from '../src/modules/categories';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { CreditCardPaymentAction, CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { InlineOpTypeModal, InstallmentPickerModal } from '../src/modules/transactions/ui/components/FilterModals';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import { createWriteGuard, WriteGuardContext, type WriteGuard } from '../src/shared/hooks';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30_000);
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

const lostReceipt = async () => { throw new SQLiteCommandFailure({ status: 'unknown', error: new Error('lost receipt') }); };

test('only an unconfirmed write blocks the next ones, and the guard knows when one is running', async () => {
  const guard = createWriteGuard();
  await expect(guard.write(async () => { throw new Error('rolled back'); })).rejects.toThrow('rolled back');
  await expect(guard.write(async () => { throw new SQLiteCommandFailure({ status: 'rolledBack', error: 'x' }); })).rejects.toThrow('se revirtió');
  let running = false;
  await expect(guard.write(async () => { running = guard.isRunning(); return 7; })).resolves.toBe(7);
  expect([running, guard.isRunning()]).toEqual([true, false]);
  await expect(guard.write(lostReceipt)).rejects.toThrow('cierra SmartFin por completo');
  expect(guard.isRunning()).toBe(false);
  const task = jest.fn(async () => undefined);
  await expect(guard.write(task)).rejects.toBeInstanceOf(SQLiteCommandFailure);
  expect(task).not.toHaveBeenCalled();
});

test('a write that was waiting does not run when the one before it ends without confirmation, and runs when it is confirmed', async () => {
  for (const lost of [true, false]) {
    const guard = createWriteGuard();
    let answer!: () => void;
    const first = guard.write(async () => {
      await new Promise<void>(resolve => { answer = resolve; });
      if (lost) await lostReceipt();
    }).catch(() => undefined);
    const task = jest.fn(async () => undefined);
    const second = guard.write(task).catch((error: Error) => error.message);
    expect(task).not.toHaveBeenCalled();
    answer();
    await first;
    expect(await second).toEqual(lost ? expect.stringContaining('cierra SmartFin') : undefined);
    expect(task).toHaveBeenCalledTimes(lost ? 0 : 1);
    expect(guard.isRunning()).toBe(false);
  }
});

test('a COMMIT lost by the driver transaction of a repository also blocks', async () => {
  const database = manageSQLiteDatabase({
    transaction: async () => { throw new Error('error while trying to commit: lost receipt'); },
  } as unknown as SmartFinSQLiteDatabase);
  const guard = createWriteGuard();
  await expect(guard.write(async () => { await database.transaction(() => undefined); }, database)).rejects.toThrow('cierra SmartFin');
  await expect(guard.write(async () => 1)).rejects.toThrow('cierra SmartFin');
});

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
type Screen = { view: ReactTestRenderer; f: Fixture & { loseNextCommit: () => void; changesWhenLost: () => number | undefined } };

const press = async ({ view }: Screen, label: string) => {
  let node = view.root.findAll(item => item.type === Text && [item.props.children].flat().join('') === label)[0]!;
  while (!node.props.onPress) node = node.parent!;
  await act(async () => node.props.onPress());
};
/** Presses the destructive button of the confirmation that is on screen. */
const confirmDeletion = async () => {
  const buttons = jest.mocked(Alert.alert).mock.lastCall![2]!;
  await act(async () => buttons.find(button => button.style === 'destructive')!.onPress!());
};
const openMovement = async ({ view }: Screen) => {
  const card = view.root.findAllByType(TransactionCard)[0]!;
  await act(async () => card.props.onPress(card.props.tx));
  return card.props.tx;
};
const writes: [name: string, screen: 'movements' | 'credit' | 'debit' | 'categories', write: (screen: Screen) => Promise<unknown>][] = [
  ['the movement form', 'movements', async ({ view }) => {
    const form = () => view.root.findByType(AddTransactionModal).props;
    await act(async () => { form().setNewAmount('3000'); form().setNewMerchant('Tienda'); form().setNewAccount('bank'); form().setNewCategory('fun'); });
    await act(async () => form().onSave());
  }],
  ['the quick payment method', 'movements', async ({ view }) => {
    const tx = view.root.findAllByType(TransactionCard)[0]!.props.tx;
    await act(async () => view.root.findByType(InlineOpTypeModal).props.onSelectOpType(tx, 'Crédito'));
  }],
  ['the installments', 'movements', async ({ view }) => {
    const card = view.root.findAllByType(TransactionCard).find(node => node.props.tx.amount === 250000)!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => view.root.findByType(CategorizationModal).props.onEditInstallments(card.props.tx));
    await act(async () => view.root.findByType(InstallmentPickerModal).props.onSave());
  }],
  ['the category of a movement', 'movements', async screen => {
    await openMovement(screen);
    await act(async () => screen.view.root.findByType(CategorizationModal).props.onSelectCategory('fun', true));
  }],
  ['deleting a movement', 'movements', async screen => {
    const tx = await openMovement(screen);
    await act(async () => screen.view.root.findByType(CategorizationModal).props.onDeleteTransaction(tx.id));
  }],
  ['a category created from the form', 'movements', async ({ view }) =>
    act(async () => view.root.findByType(AddTransactionModal).props.onCreateCategory('Nueva', 'expense'))],
  ['an account created from the form', 'movements', async ({ view }) =>
    act(async () => view.root.findByType(AddTransactionModal).props.onCreateAccount('Nueva', 'bankAccount'))],
  ['a card created from the form', 'movements', async ({ view }) => {
    const card = () => view.root.findByType(CreditCardFormModal).props;
    await act(async () => card().onChange({ ...card().form, name: 'Nueva', bankName: 'Nueva', creditLimit: '1.000.000' }));
    await act(async () => card().onSave());
  }],
  ['the card form', 'credit', async ({ view }) => {
    const card = () => view.root.findByType(CreditCardFormModal).props;
    await act(async () => card().onChange({ ...card().form, name: 'Nueva', bankName: 'Nueva', creditLimit: '1.000.000' }));
    await act(async () => card().onSave());
  }],
  ['the card payment', 'credit', async ({ view }) => {
    await act(async () => view.root.findByType(CreditCardPaymentAction).props.onPress());
    await act(async () => view.root.findByType(CreditCardPaymentModal).props.onAmountChange('100000'));
    await act(async () => view.root.findByType(CreditCardPaymentModal).props.onSave());
  }],
  ['the debit account form', 'debit', async ({ view }) => {
    const form = () => view.root.findByType(DebitCardFormModal).props;
    await act(async () => form().onChange({ ...form().input, name: 'Nueva', bankName: 'Nueva', balanceText: '1000' }));
    await act(async () => form().onSave());
  }],
  ['deleting a card', 'credit', async ({ view }) => {
    const card = view.root.findByType(CreditCardCarousel).props;
    await act(async () => card.onCardPress(card.cards[0]));
    await act(async () => view.root.findByType(CreditCardFormModal).props.onDelete());
    await confirmDeletion();
  }],
  ['deleting a debit account', 'debit', async screen => {
    await press(screen, 'Eliminar');
    await confirmDeletion();
  }],
  ['the category form', 'categories', async screen => {
    await press(screen, 'Editar');
    await press(screen, 'Guardar');
  }],
  ['deleting a category', 'categories', async screen => {
    await press(screen, 'Eliminar');
    await confirmDeletion();
  }],
];

async function open(guard: WriteGuard, screen: 'movements' | 'credit' | 'debit' | 'categories', cardDebt = true): Promise<Screen> {
  const raw = await financialIntegrityFixture();
  // The driver saves, and the answer of that COMMIT never arrives. One time.
  let loseCommit = false;
  let changesWhenLost: number | undefined;
  const lose = () => { if (loseCommit) { loseCommit = false; changesWhenLost = changes(raw); throw new Error('error while trying to commit: lost receipt'); } };
  const driver: SmartFinSQLiteDatabase = {
    ...raw.database,
    executeSql: async (sql, values) => { const result = await raw.database.executeSql(sql, values); if (/^\s*COMMIT/i.test(sql)) lose(); return result; },
    transaction: async operation => { const result = await raw.database.transaction(operation); lose(); return result; },
  };
  const f = { ...raw, database: manageSQLiteDatabase(driver), loseNextCommit: () => { loseCommit = true; }, changesWhenLost: () => changesWhenLost };
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','Vida','#ffffff'), ('category-other','Otros','expense','other','#c5c5d9')`);
  if (cardDebt) await f.save({ accountId: 'card', operationType: 'Crédito' });
  const props = { activeTheme: 'dark', database: f.database } as const;
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(
      <WriteGuardContext.Provider value={guard}>
        {screen === 'movements' ? <TransactionsScreen {...props} onForceRefresh={() => undefined} />
          : screen === 'credit' ? <CreditCardsScreen {...props} />
            : screen === 'debit' ? <DebitCardsScreen {...props} onOpenSettings={() => undefined} onOpenTransactionsDraft={() => undefined} />
              : <CategoriesScreen {...props} onNavigateBack={() => undefined} />}
      </WriteGuardContext.Provider>,
    );
  });
  return { f, view };
}
const changes = (f: Pick<Fixture, 'native'>) => Number((f.native.prepare('SELECT total_changes() AS n').all()[0] as { n: number }).n);

test.each(writes)('after an unconfirmed write, %s writes nothing and says why; without it, it writes', async (_name, screen, write) => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  for (const blocked of [true, false]) {
    const guard = createWriteGuard();
    if (blocked) await guard.write(lostReceipt).catch(() => undefined);
    alert.mockClear();
    const opened = await open(guard, screen);
    try {
      const before = changes(opened.f);
      await write(opened);
      if (blocked) {
        expect(changes(opened.f)).toBe(before);
        const shown = [...alert.mock.calls.map(call => call[1]), ...opened.view.root.findAllByType(Text).map(text => text.props.children)];
        expect(shown).toContainEqual(expect.stringContaining('cierra SmartFin por completo'));
      } else {
        // Proves that the steps above really reach the write.
        expect(changes(opened.f)).toBeGreaterThan(before);
      }
    } finally {
      await act(async () => opened.view.unmount());
      opened.f.native.close();
    }
  }
});

// Statements without a transaction: SQLite answers for each one, and there is no separate COMMIT to lose.
const withoutTransaction = ['the category of a movement'];
test.each(writes.filter(([name]) => !withoutTransaction.includes(name)))('when the COMMIT of %s is lost, the row is saved and the whole app stops writing', async (name, screen, write) => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const guard = createWriteGuard();
  const opened = await open(guard, screen, name !== 'deleting a card'); // A card with debt cannot be deleted.
  try {
    const before = changes(opened.f);
    opened.f.loseNextCommit();
    await write(opened);
    while (guard.isRunning()) await act(async () => new Promise(resolve => { setImmediate(resolve); }));
    expect(opened.f.changesWhenLost()).toBeGreaterThan(before);
    const next = jest.fn(async () => undefined);
    await expect(guard.write(next)).rejects.toThrow('cierra SmartFin por completo');
    expect(next).not.toHaveBeenCalled();
  } finally {
    await act(async () => opened.view.unmount());
    // The runner may have closed the connection already, because it cannot trust it.
    try { opened.f.native.close(); } catch { /* closed */ }
  }
});

test('when only the automatic rule is unconfirmed, the notice does not ask to try again', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const guard = createWriteGuard();
  const { write } = guard;
  const opened = await open(guard, 'movements');
  try {
    await openMovement(opened);
    jest.spyOn(guard, 'write').mockImplementationOnce(write).mockImplementationOnce(() => write(lostReceipt));
    await act(async () => opened.view.root.findByType(CategorizationModal).props.onSelectCategory('fun', true));
    expect(alert.mock.lastCall![1]).toContain('La categoría se guardó. No se pudo confirmar');
    expect(alert.mock.lastCall![1]).not.toContain('Inténtalo de nuevo');
  } finally {
    await act(async () => opened.view.unmount());
    opened.f.native.close();
  }
});
