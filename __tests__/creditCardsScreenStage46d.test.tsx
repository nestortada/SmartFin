// Fase 4.6D, PR 2: the credit screen on the design system. The real screen over real SQLite in Node, with synthetic data;
// only native modules are mocked. The colours are the ones the tree receives: it proves no pixels, sizes or spoken voice.
import React from 'react';
import { StatusBar, StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { contrastRatio } from './helpers/contrast';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import { registerCreditCardPayment, serializeCreditCardVisualMetadata } from '../src/modules/creditCards/useCases';
import { colors } from '../src/shared/theme';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 0, left: 0 }) }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);
let f: Awaited<ReturnType<typeof financialIntegrityFixture>>;
let view: ReactTestRenderer | undefined;

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  f = await financialIntegrityFixture({ managed: true });
  f.native.prepare("UPDATE accounts SET description = ?, credit_limit_amount = 3000000 WHERE id = 'card';")
    .run(serializeCreditCardVisualMetadata({ closingDay: 20, paymentDay: 5, lastFourDigits: '7788' }));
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
const hosts = (match: (node: ReactTestInstance) => boolean) => view!.root.findAll(node => typeof node.type === 'string' && match(node));
const spoken = () => hosts(node => Boolean(node.props.accessibilityLabel)).map(node => node.props.accessibilityLabel);
const button = (label: string) => hosts(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label)[0];
const press = (label: string) => act(async () =>
  view!.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]!.props.onPress());
async function open(props: Partial<React.ComponentProps<typeof CreditCardsScreen>> = {}) {
  await act(async () => { view = create(<CreditCardsScreen activeTheme="light" database={f.database} {...props} />); });
  await act(async () => { await new Promise<void>(resolve => { setTimeout(resolve, 50); }); });
}

test('«Pagar Visa» opens the payment of that card, and the amounts say what they are', async () => {
  await f.save({ accountId: 'card', amount: 750000, installmentCountInput: '3', merchantName: 'Nevera', operationType: 'Crédito' });
  await open();
  expect(spoken()).toEqual(expect.arrayContaining(['Cupo disponible, 2.250.000 pesos', 'Cupo total, 3.000.000 pesos', 'Saldo pendiente, 750.000 pesos']));
  expect(hosts(node => styleOf(node).backgroundColor === colors.light.debtContainer)).toHaveLength(1);
  // The share of the limit is said once and drawn once: no ring.
  expect(hosts(node => styleOf(node).width === '25%')).toHaveLength(1);
  expect(texts().filter(text => text.includes('25%'))).toEqual(['25% del cupo usado']);
  expect(view!.root.findByType(CreditCardPaymentModal).props.visible).toBe(false);
  await press('Pagar Visa');
  expect(view!.root.findByType(CreditCardPaymentModal).props).toMatchObject({ visible: true, card: { account: { id: 'card' } }, amount: '750.000' });
});

test('without debt the payment button is there, blocked and with no debt colour', async () => {
  await open();
  expect(button('Pagar Visa')!.props.accessibilityState).toMatchObject({ disabled: true });
  expect(hosts(node => styleOf(node).backgroundColor === colors.light.debtContainer)).toHaveLength(0);
});

test('with cards, the «+» of the carousel is the only way to add one, and it opens the form', async () => {
  await open();
  expect(hosts(node => node.props.accessibilityLabel === 'Agregar tarjeta de crédito')).toHaveLength(1);
  await press('Agregar tarjeta de crédito');
  expect(view!.root.findByType(CreditCardFormModal).props).toMatchObject({ mode: 'create', visible: true });
});

test('no cards: it says so and its own button opens the form; before the database arrives, it does not', async () => {
  f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'card';");
  await act(async () => { view = create(<CreditCardsScreen activeTheme="light" />); });
  expect(texts()).toContain('Cargando tus tarjetas…');
  expect(texts()).not.toContain('No hay tarjetas activas');
  await act(async () => view!.unmount());
  await open();
  expect(texts()).toContain('No hay tarjetas activas');
  // The only control with that name: no floating «+» covers the content.
  expect(hosts(node => node.props.accessibilityLabel === 'Agregar tarjeta de crédito')).toHaveLength(1);
  await press('Agregar tarjeta de crédito');
  expect(view!.root.findByType(CreditCardFormModal).props).toMatchObject({ mode: 'create', visible: true });
});

test('a reload keeps the cards on screen with no loading notice, and a payment row says «menos» aloud', async () => {
  await f.save({ accountId: 'card', amount: 750000, merchantName: 'Nevera', operationType: 'Crédito' });
  await registerCreditCardPayment({ accountId: 'card', accountRepository: f.accountRepository, amount: 50000,
    creditCardRepository: f.creditCardRepository, sourceAccountId: 'bank', transactionRepository: f.transactionRepository });
  await open();
  expect(spoken()).toEqual(expect.arrayContaining([expect.stringMatching(/, menos 50\.000 pesos$/), expect.stringMatching(/^Nevera, .*, 750\.000 pesos$/)]));
  // This read never ends.
  const reading = { ...f.database, executeSql: () => new Promise(() => undefined) } as unknown as typeof f.database;
  await act(async () => view!.update(<CreditCardsScreen activeTheme="light" database={reading} refreshKey={1} />));
  expect(texts()).toContain('Visa');
  expect(texts()).not.toContain('Cargando tus tarjetas…');
});

test.each(['light', 'dark'] as const)('%s: every text reaches 4.5:1 on what is behind it, and the bar and margin follow the theme', async theme => {
  await f.save({ accountId: 'card', amount: 750000, installmentCountInput: '3', merchantName: 'Nevera', operationType: 'Crédito' });
  f.native.exec(`INSERT INTO accounts (id,name,type,status,currency,balance_amount,debt_balance_amount,institution_name,created_at,updated_at)
    VALUES ('second','Oro','creditCard','active','COP',0,0,'Banco Sur','2026-02-01','2026-02-01')`);
  await open({ activeTheme: theme, initialCardId: 'card', onOpenDebitCards: () => undefined });
  const measured = view!.root.findAllByType(Text).map(text => {
    let color: unknown;
    let background: unknown;
    for (let at: ReactTestInstance | null = text; at; at = at.parent) {
      if (color === undefined && at.type === Text) color = styleOf(at).color;
      if (background === undefined && typeof at.type === 'string') background = styleOf(at).backgroundColor;
    }
    return { label: textOf(text), ratio: contrastRatio(color as string, background as string) };
  });
  expect(measured.map(item => item.label)).toEqual(expect.arrayContaining(['Tarjetas', 'Visa', 'Oro', '**** **** **** 7788', 'Corte: día 20 · Pago: día 5',
    'Pagar Visa', 'Editar Visa', 'Extracto', 'Simulación de Pago', 'Compras a cuotas', 'Movimientos del periodo', 'Nevera']));
  expect(measured.filter(item => !(item.ratio >= 4.5))).toEqual([]);
  expect(view!.root.findByType(StatusBar).props.barStyle).toBe(theme === 'dark' ? 'light-content' : 'dark-content');
  // Outside the scroll, so nothing passes under the clock.
  expect(styleOf(hosts(() => true)[0]!)).toMatchObject({ backgroundColor: colors[theme].surface, paddingTop: 24 });
  for (const node of hosts(at => at.props.accessibilityRole === 'button')) {
    const { minHeight, height, width } = styleOf(node) as { minHeight?: number; height?: number; width?: number };
    // Only the «+» of the carousel has no height of its own: it takes the one of the cards next to it.
    const isCarouselAdd = node.props.accessibilityLabel === 'Agregar tarjeta de crédito' && width === 64;
    expect(minHeight ?? height ?? (isCarouselAdd ? width : 0)).toBeGreaterThanOrEqual(48);
  }
});
