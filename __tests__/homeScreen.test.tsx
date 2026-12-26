// Phase 4, stage 4.6A: Home. Real screen, use case and SQLite in Node with synthetic data; it proves the tree, not pixels.
import React from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { DashboardScreen } from '../src/modules/dashboard';
import { getHomeOverview, selectNextCardPayment } from '../src/modules/dashboard/useCases/getHomeOverview';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import type { CreditCardSummary } from '../src/modules/creditCards';
import { creditCardFixture, installFixedClock } from './reproductions/creditCardFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.setTimeout(30000);
installFixedClock();

type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;
type Props = Partial<React.ComponentProps<typeof DashboardScreen>>;
const at = (date: string) => new Date(`${date}T17:00:00.000Z`);
const TODAY = at('2026-10-10');

let f: Fixture;
let view: ReactTestRenderer | undefined;
beforeEach(async () => { f = await creditCardFixture(); f.at(TODAY); });
afterEach(async () => {
  await act(async () => view?.unmount());
  view = undefined;
  f.native.close();
});

const screen = (props: Props) => (
  <DashboardScreen activeTheme="light" onAddAccount={jest.fn()} onOpenAiAssistant={jest.fn()} onOpenCards={jest.fn()} {...props} />
);
const show = async (props: Props) => { await act(async () => { view = create(screen(props)); }); };
/** Intl separates the symbol with a no-break space. */
const shown = () => view!.root.findAllByType(Text).map(node => [node.props.children].flat().join('').replace(/\u00a0/g, ' '));
const buttons = () => view!.root
  .findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button')
  .map(node => node.props.accessibilityLabel);
const press = async (label: string) => act(async () => view!.root
  .find(node => typeof node.type !== 'string' && node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')
  .props.onPress());
const expectNoFigures = () => expect(shown().join('|')).not.toMatch(/\$|Aún no tienes/);

test('while the database opens and while it reads, there is a loading message and no figure or empty state', async () => {
  await show({});
  expect(shown()).toContain('Cargando tu resumen…');
  expectNoFigures();
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const executeSql = f.database.executeSql;
  const slow = { ...f.database, executeSql: async (...args: Parameters<typeof executeSql>) => { await waiting; return executeSql(...args); } };
  await act(async () => view!.update(screen({ database: slow as unknown as Fixture['database'] })));
  expect(view!.root.findAllByType(ActivityIndicator)).toHaveLength(1);
  expectNoFigures();
  await act(async () => release());
  expect(shown()).toContain('$ 1.000.000');
  expect(view!.root.findAllByType(ActivityIndicator)).toHaveLength(0);
});

test('a failed read shows no figure, and «Reintentar» reads again', async () => {
  const executeSql = f.database.executeSql;
  let broken = true;
  const database = { ...f.database, executeSql: async (...args: Parameters<typeof executeSql>) => {
    if (broken) throw new Error('disk I/O error');
    return executeSql(...args);
  } } as unknown as Fixture['database'];
  await show({ database });
  expect(shown()).toContain('No se pudo leer tu resumen. Tus datos no cambiaron.');
  expectNoFigures();
  broken = false;
  await press('Reintentar');
  expect(shown()).toContain('$ 1.000.000');
  // A later refresh that fails removes the figures: they may no longer be true.
  broken = true;
  await act(async () => view!.update(screen({ database, refreshKey: 1 })));
  expectNoFigures();
  expect(buttons()).toEqual(['Asistente', 'Reintentar']);
});

test('a database that does not open says so instead of loading for ever', async () => {
  await show({ databaseFailed: true });
  expect(shown().join('|')).toContain('No se pudo abrir la base de datos');
  expectNoFigures();
  expect(buttons()).toEqual(['Asistente']);
});

test('without accounts Home invites to add one; with a closed account and recent movements it keeps the figures', async () => {
  await f.save({ amount: 1000, currentDate: TODAY, now: TODAY });
  f.native.exec("UPDATE accounts SET status = 'closed'");
  expect((await getHomeOverview(f.database, TODAY)).isEmpty).toBe(false);
  f.native.exec('DELETE FROM transactions');
  const onAddAccount = jest.fn();
  await show({ database: f.database, onAddAccount });
  expect(shown()).toContain('Aún no tienes cuentas');
  expect(shown().join('')).not.toContain('$');
  await press('Agregar cuenta');
  expect(onAddAccount).toHaveBeenCalledTimes(1);
});

test('the order is what there is, what is owed and the month; paying opens the card of the closest statement', async () => {
  await f.purchase(300000.5, 1, TODAY, 'Mercado');
  await f.reconcile(TODAY);
  const onOpenCards = jest.fn();
  await show({ database: f.database, onOpenCards });
  expect(shown()).toEqual([
    'Inicio', 'Asistente',
    'Disponible en tus cuentas', '$ 1.000.000', 'Patrimonio neto', '$ 699.999,50',
    'Deuda total', '$ 300.000,50', 'Fecha límite del extracto: 5 nov', 'Pagar Visa',
    'Octubre', 'Ingresos', '$ 0', 'Gastos', '-$ 300.000,50', 'Ahorro neto', '-$ 300.000,50',
  ]);
  await press('Pagar Visa');
  expect(onOpenCards).toHaveBeenCalledWith('card');
});

test('a debt without a pending statement has no date and opens all the cards; without debt there is no button', async () => {
  await f.purchase(600000, 6, TODAY, 'Televisor');
  await f.reconcile(TODAY);
  await f.pay(100000, TODAY);
  const onOpenCards = jest.fn();
  await show({ database: f.database, onOpenCards });
  expect(shown().join('|')).not.toContain('Fecha límite');
  await press('Ver tarjetas');
  expect(onOpenCards).toHaveBeenCalledWith(undefined);
  await f.pay(500000, TODAY);
  await act(async () => view!.update(screen({ database: f.database, refreshKey: 1 })));
  expect(buttons()).toEqual(['Asistente']);
});

test('next payment: the closest date from today, only of cards with debt', () => {
  const card = (id: string, usedCredit: number, paymentDueDate?: string) => ({
    account: { id, name: id }, currentStatement: paymentDueDate ? { paymentDueDate } : undefined, usedCredit,
  }) as unknown as CreditCardSummary;
  const next = (...cards: CreditCardSummary[]) => selectNextCardPayment(cards, '2026-11-05')?.accountId;
  expect(next(card('late', 1, '2026-11-20'), card('soon', 1, '2026-11-06T00:00:00.000Z'))).toBe('soon');
  expect(next(card('today', 1, '2026-11-05T00:00:00.000Z'))).toBe('today');
  expect(next(card('past', 1, '2026-11-04'), card('paid', 0, '2026-11-06'), card('none', 1))).toBeUndefined();
  expect(next()).toBeUndefined();
});

test('Tarjetas opens with the card that Home sent, and with the first one if that card is not there', async () => {
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
    VALUES ('second','Mastercard','creditCard','active','COP',0,0,'2026-02-01','2026-02-01')`);
  const selected = async (initialCardId?: string) => {
    await act(async () => { view = create(<CreditCardsScreen activeTheme="light" database={f.database} initialCardId={initialCardId} />); });
    const id = view!.root.findByType(CreditCardCarousel).props.selectedCardId;
    await act(async () => view!.unmount());
    view = undefined;
    return id;
  };
  const first = await selected();
  const other = first === 'card' ? 'second' : 'card';
  expect(await selected(other)).toBe(other);
  expect(await selected('missing')).toBe(first);
});
