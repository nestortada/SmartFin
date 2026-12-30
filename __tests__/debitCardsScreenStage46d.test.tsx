// Fase 4.6D, PR 5: the debit screen and its account form on the design system. The real screen over real SQLite in Node, with synthetic data;
// only native modules are mocked. The colours are the ones the tree receives: it proves no pixels, sizes or spoken voice.
import React from 'react';
import { Alert, Dimensions, Modal, StatusBar, StyleSheet, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { contrastRatio } from './helpers/contrast';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { parseDebitCardMetadata } from '../src/modules/accounts';
import { DebitCardsScreen } from '../src/modules/accounts/ui/DebitCardsScreen';
import { DebitCardFormModal } from '../src/modules/accounts/ui/components/DebitCardFormModal';
import { MonthlyAnalysis, MovementList, WeeklyTrend } from '../src/modules/accounts/ui/components/DebitCardInsights';
import { EMPTY_DEBIT_CARD_FORM } from '../src/modules/accounts/ui/debitCardForm';
import { colors } from '../src/shared/theme';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 0, left: 0 }) }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);
let f: Awaited<ReturnType<typeof financialIntegrityFixture>>;
let view: ReactTestRenderer | undefined;

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  f = await financialIntegrityFixture({ managed: true });
});
afterEach(async () => {
  await act(async () => view?.unmount());
  view = undefined;
  f.native.close();
  jest.useRealTimers();
});

const textOf = (node: ReactTestInstance | string): string => (typeof node === 'string' ? node : node.children.map(textOf).join('')).replace(/\s/g, ' ');
const styleOf = (node: ReactTestInstance) =>
  (StyleSheet.flatten(typeof node.props.style === 'function' ? node.props.style({ pressed: false }) : node.props.style) ?? {}) as Record<string, unknown>;
const texts = () => view!.root.findAllByType(Text).map(textOf);
const hosts = (match: (node: ReactTestInstance) => boolean, root = view!.root) => root.findAll(node => typeof node.type === 'string' && match(node));
const spoken = () => hosts(node => Boolean(node.props.accessibilityLabel)).map(node => node.props.accessibilityLabel);
const buttons = (label: string) => hosts(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label);
const press = (label: string) => act(async () =>
  view!.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]!.props.onPress());
const input = (label: string) => view!.root.findAllByType(TextInput).find(field => field.props.accessibilityLabel === label)!;
const type = (label: string, text: string) => act(async () => input(label).props.onChangeText(text));
const form = () => view!.root.findByType(DebitCardFormModal).props;
const props = { onOpenSettings: () => undefined, onOpenTransactionsDraft: () => undefined };
async function open(more: Partial<React.ComponentProps<typeof DebitCardsScreen>> = {}) {
  await act(async () => { view = create(<DebitCardsScreen activeTheme="light" database={f.database} {...props} {...more} />); });
  await act(async () => { await new Promise<void>(resolve => { setTimeout(resolve, 50); }); });
}

test('the account form saves what is typed and tapped, also a negative balance, and a fixed day replaces the previous one', async () => {
  await open();
  expect(buttons('Agregar cuenta')).toHaveLength(1);
  await press('Agregar cuenta');
  await type('Nombre', 'Nómina');
  await type('Banco', 'Banco Norte');
  // Only this keyboard has the minus sign on Android.
  expect(input('Saldo actual').props.keyboardType).toBe('numeric');
  await type('Saldo actual', '-50.000,25');
  expect(input('Monto esperado')).toBeUndefined();
  await press('Día fijo');
  await press('Mesada');
  await type('Monto esperado', '1.200.000');
  // The field always has a day: typing on it must not add digits to that one.
  expect(input('Día del mes').props).toMatchObject({ selectTextOnFocus: true, value: '1' });
  await type('Día del mes', '20');
  await press('Guardar cuenta');
  expect(form().visible).toBe(false);
  const saved = (await f.accountRepository.getAccounts()).find(account => account.name === 'Nómina')!;
  expect(saved).toMatchObject({ balance: { amount: -50000.25 }, institutionName: 'Banco Norte' });
  expect(parseDebitCardMetadata(saved).recurringIncome).toEqual({ amount: 1200000, dayOfMonth: 20, frequency: 'specificDay', incomeType: 'allowance' });
  // The new account is the selected one, and the screen shows what was saved.
  expect(buttons('Editar')).toHaveLength(1);
  expect(spoken()).toEqual(expect.arrayContaining(['Mesada · Día 20, 1.200.000 pesos', expect.stringMatching(/^Nómina, Banco Norte, saldo menos 50\.000,25 pesos, cuenta \d de \d$/)]));
});

test('while the account form saves nothing can change or close it', async () => {
  const changes = { onChange: jest.fn(), onClose: jest.fn(), onSave: jest.fn() };
  await act(async () => {
    view = create(<DebitCardFormModal {...changes} colorScheme="light" input={{ ...EMPTY_DEBIT_CARD_FORM, incomeFrequency: 'specificDay' }} saving visible />);
  });
  expect(view!.root.findAllByType(TextInput).map(field => field.props.editable)).toEqual(Array(5).fill(false));
  for (const label of ['Cerrar', 'Guardar cuenta', 'Mensual', 'Mesada']) expect([label, buttons(label)[0]!.props.accessibilityState.disabled]).toEqual([label, true]);
  await press('Cerrar');
  await press('Guardar cuenta');
  await act(async () => view!.root.findByType(Modal).props.onRequestClose());
  for (const change of Object.values(changes)) expect(change).not.toHaveBeenCalled();
});

test('without accounts it says so and offers one button to add; a reload keeps the accounts on screen', async () => {
  await open();
  const reading = { ...f.database, executeSql: () => new Promise(() => undefined) } as unknown as typeof f.database;
  await act(async () => view!.update(<DebitCardsScreen {...props} activeTheme="light" database={reading} refreshKey={1} />));
  expect(texts()).toContain('Banco');
  expect(texts()).not.toContain('Cargando tus cuentas…');
  await act(async () => view!.unmount());

  f.native.exec("UPDATE accounts SET status = 'closed' WHERE type <> 'creditCard';");
  await open();
  expect(texts()).toContain('No hay cuentas activas');
  expect(spoken()).not.toContain('Saldo total disponible, 0 pesos');
  expect(buttons('Agregar cuenta')).toHaveLength(1);
  await press('Agregar cuenta');
  expect([form().visible, form().input.accountId]).toEqual([true, undefined]);
});

test('two taps on save write one account, and until it ends the sheet stays open and locked', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await open();
  await press('Agregar cuenta');
  await type('Nombre', 'Nómina');
  const accounts = async () => (await f.accountRepository.getAccounts()).length;
  const before = await accounts();
  act(() => { const { onSave } = form(); void onSave(); void onSave(); });
  expect(form()).toMatchObject({ saving: true, visible: true });
  act(() => view!.root.findByType(Modal).props.onRequestClose());
  expect(form().visible).toBe(true);
  await act(async () => { await new Promise<void>(resolve => { setTimeout(resolve, 100); }); });
  expect(form()).toMatchObject({ saving: false, visible: false });
  expect([await accounts() - before, alert.mock.calls]).toEqual([1, []]);
  // Saved without a bank: the name is not said twice.
  expect(spoken()).toContainEqual(expect.stringMatching(/^Nómina, saldo 0 pesos, cuenta/));
  alert.mockRestore();
});

/** Synthetic movements of «bank»: what came in the day before the reference one, and what went out on it. */
function addMovements() {
  for (const [id, day, amount, kind, direction] of [
    ['Sueldo', '2026-10-10', 700000, 'income', 'inflow'], ['Recibida', '2026-10-10', 30000, 'internalTransfer', 'inflow'],
    ['Mercado', '2026-10-11', 40000, 'expense', 'outflow'], ['Enviada', '2026-10-11', 5000, 'internalTransfer', 'outflow'],
  ] as const) f.native.prepare(`INSERT INTO transactions
    (id, amount, currency, description, date, civil_date, date_precision, account_id, target_account_id, type, direction, status, payment_method, created_at, updated_at)
    VALUES (?, ?, 'COP', ?, ?, ?, 'date', 'bank', ?, ?, ?, 'posted', 'debit', '2026-01-01', '2026-01-01');`)
    .run(id, amount, id, day, day, kind === 'internalTransfer' ? 'target' : null, kind, direction);
}

test('each amount of the month sits under its own label', async () => {
  addMovements();
  await open();
  const month = view!.root.findByType(MonthlyAnalysis).findAllByType(Text).map(textOf);
  expect(['Flujo de caja', 'Ingresos', 'Recibido de tus cuentas', 'Pagos', 'Transferido', 'Movimientos'].map(label => month[month.indexOf(label) + 1]))
    .toEqual(['$ 685.000', '$ 700.000', '$ 30.000', '$ 40.000', '$ 5.000', '4']);
});

test('what goes out is told apart from what comes in without colour: sign in the rows, side in the chart, and aloud', async () => {
  addMovements();
  await open();
  const rows = view!.root.findByType(MovementList).findAllByType(Text).map(textOf);
  expect(rows).toEqual(expect.arrayContaining(['+$ 700.000', '+$ 30.000', '-$ 40.000', '-$ 5.000']));
  // The upper half of each column is the one with the base line.
  const sides = hosts(node => styleOf(node).width === '60%', view!.root.findByType(WeeklyTrend)).map(bar => {
    let half = bar.parent!;
    while (typeof half.type !== 'string') half = half.parent!;
    return styleOf(half).borderBottomWidth === 1 ? 'up' : 'down';
  });
  expect(sides).toEqual(['up', 'down']);
  expect(spoken()).toEqual(expect.arrayContaining([expect.stringMatching(/^Sueldo, Ingreso · .*, más 700\.000 pesos$/),
    expect.stringMatching(/^Mercado, Pago · .*, menos 40\.000 pesos$/), expect.stringMatching(/, 730\.000 pesos; .*, menos 45\.000 pesos$/)]));
});

test('with large text no text keeps a fixed line height, which would cut the bottom of its letters', async () => {
  const window = Dimensions.get('window');
  Dimensions.set({ window: { ...window, fontScale: 2 } });
  try {
    addMovements();
    await open();
    await press('Agregar cuenta');
    await press('Día fijo');
    expect(texts()).toEqual(expect.arrayContaining(['Ingreso programado', 'Mercado', 'Nueva cuenta', 'Un día del 1 al 31.']));
    expect(view!.root.findAllByType(Text).filter(text => styleOf(text).lineHeight !== undefined).map(textOf)).toEqual([]);
  } finally { Dimensions.set({ window }); }
});

test.each(['light', 'dark'] as const)('%s: with accounts and with the form open, texts reach 4.5:1 on what is behind them and controls 48 dp', async theme => {
  await f.save({ accountId: 'bank', amount: 40000, merchantName: 'Mercado', operationType: 'Débito' });
  await open({ activeTheme: theme, onOpenCreditCards: () => undefined });
  await press('Agregar cuenta');
  await press('Día fijo');
  // Not the invisible copy that `MoneyField` uses to measure its text.
  const measured = view!.root.findAllByType(Text).filter(text => styleOf(text).opacity !== 0).map(text => {
    let color: unknown;
    let background: unknown;
    for (let at: ReactTestInstance | null = text; at; at = at.parent) {
      if (color === undefined && at.type === Text) color = styleOf(at).color;
      if (background === undefined && typeof at.type === 'string') background = styleOf(at).backgroundColor;
    }
    return { label: textOf(text), ratio: contrastRatio(color as string, background as string) };
  });
  expect(measured.map(item => item.label)).toEqual(expect.arrayContaining(['Tarjetas', 'Saldo total disponible', 'Banco', 'Destino', 'Transferir',
    'Editar', 'Eliminar', 'Ingreso programado', 'Análisis mensual', 'Tendencia semanal', 'Últimos movimientos', 'Mercado',
    'Nueva cuenta', 'Día fijo', 'Salario', 'Monto esperado', 'Un día del 1 al 31.', 'Guardar cuenta']));
  expect(measured.filter(item => !(item.ratio >= 4.5))).toEqual([]);
  expect(view!.root.findByType(StatusBar).props.barStyle).toBe(theme === 'dark' ? 'light-content' : 'dark-content');
  expect(styleOf(hosts(() => true)[0]!)).toMatchObject({ backgroundColor: colors[theme].surface, paddingTop: 24 });
  for (const node of hosts(at => at.props.accessibilityRole === 'button')) {
    const { minHeight, height, width } = styleOf(node) as { minHeight?: number; height?: number; width?: number };
    // Only the «+» of the carousel has no height of its own: it takes the one of the cards next to it.
    const isCarouselAdd = node.props.accessibilityLabel === 'Agregar cuenta' && width === 64;
    expect(minHeight ?? height ?? (isCarouselAdd ? width : 0)).toBeGreaterThanOrEqual(48);
  }
});
