// Fase 4.6D, PR 2 to 4: the credit screen, its payment sheet and its card form on the design system. The real screen over real SQLite in Node, with synthetic data;
// only native modules are mocked. The colours are the ones the tree receives: it proves no pixels, sizes or spoken voice.
import React from 'react';
import { Dimensions, Modal, StatusBar, StyleSheet, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { contrastRatio } from './helpers/contrast';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardFormModal, STORED_AMOUNT_NOTICES } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import type { CreditCardSummary } from '../src/modules/creditCards/types';
import { EMPTY_FORM_STATE } from '../src/modules/creditCards/ui/creditCardUiTypes';
import { parseCreditCardVisualMetadata, registerCreditCardPayment, serializeCreditCardVisualMetadata } from '../src/modules/creditCards/useCases';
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

const type = (label: string, text: string) => act(async () =>
  view!.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === label)!.props.onChangeText(text));

test('payment sheet: the account, day and amount that were tapped are the ones saved', async () => {
  f.native.exec("UPDATE accounts SET balance_amount = 500000, institution_name = 'Banco Norte' WHERE id = 'target';");
  await f.save({ accountId: 'card', amount: 750000, merchantName: 'Nevera', operationType: 'Crédito' });
  await open();
  await press('Pagar Visa');
  expect(button('Banco, 1.000.000 pesos')!.props.accessibilityState).toMatchObject({ selected: true });
  await press('Destino, Banco Norte, 500.000 pesos');
  await press('Ayer');
  await type('Monto del pago', '');
  for (const key of '30000') {
    const field = view!.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === 'Monto del pago')!;
    await type('Monto del pago', field.props.value + key);
  }
  await press('Registrar pago');
  const paid = (await f.transactionRepository.getTransactions()).filter(item => item.type === 'creditCardPayment');
  expect(paid).toMatchObject([{ accountId: 'target', amount: 30000, civilDate: '2026-10-10', targetAccountId: 'card' }]);
  expect(await f.snapshot()).toMatchObject({ balances: { bank: 1000000, target: 470000 }, debt: 720000, expense: 750000 });
  expect(view!.root.findByType(CreditCardPaymentModal).props.visible).toBe(false);
});

test('payment sheet: the full debt goes with its cents, and typing an amount takes the choice back', async () => {
  await f.save({ accountId: 'card', amount: 10000.4, merchantName: 'Nevera', operationType: 'Crédito' });
  await open();
  await press('Pagar Visa');
  const total = 'Pagar deuda total: 10.000,40 pesos';
  const chosen = () => button(total)!.props.accessibilityState.selected;
  await press(total);
  expect(chosen()).toBe(true);
  await type('Monto del pago', '10.000,4');
  expect(chosen()).toBe(false);
  await press(total);
  await press('Registrar pago');
  expect(await f.snapshot()).toMatchObject({ balances: { bank: 989999.6 }, debt: 0 });
});

test('payment sheet: while it saves, nothing in it can change or close it', async () => {
  const accounts = await f.accountRepository.getAccounts();
  const changes = { onAmountChange: jest.fn(), onClose: jest.fn(), onDateChange: jest.fn(), onSave: jest.fn(), onSelectAccount: jest.fn(), onSelectFullDebt: jest.fn() };
  await act(async () => {
    view = create(<CreditCardPaymentModal {...changes} accounts={accounts.filter(item => item.id !== 'card')} amount="100" colorScheme="light"
      card={{ account: accounts.find(item => item.id === 'card')!, usedCredit: 50000 } as CreditCardSummary}
      date="2026-10-11" fullDebtSelected={false} saving selectedAccountId="bank" visible />);
  });
  for (const label of ['Cerrar', 'Pagar deuda total: 50.000 pesos', 'Banco, 1.000.000 pesos', 'Destino, 0 pesos', 'Registrar pago']) {
    expect([label, button(label)?.props.accessibilityState?.disabled]).toEqual([label, true]);
  }
  expect(view!.root.findAllByType(TextInput).map(input => input.props.editable)).toEqual([false]);
  await press('Ayer');
  await act(async () => view!.root.findByType(Modal).props.onRequestClose());
  for (const change of Object.values(changes)) expect(change).not.toHaveBeenCalled();
});

// On the Honor (text ×2, 320 dp wide) the amount beside the mark was split in two lines: «$ 14.355.» and «789,50».
test.each([[1, 'row'], [2, 'column']])('payment sheet: with text ×%d the mark and the amount go in a %s', async (fontScale, direction) => {
  const window = Dimensions.get('window');
  Dimensions.set({ window: { ...window, fontScale } });
  try {
    await f.save({ accountId: 'card', amount: 10000.4, merchantName: 'Nevera', operationType: 'Crédito' });
    await open();
    await press('Pagar Visa');
    for (const label of ['Pagar deuda total: 10.000,40 pesos', 'Banco, 1.000.000 pesos']) {
      expect(StyleSheet.flatten(button(label)!.props.style)).toMatchObject({ flexDirection: direction });
    }
  } finally {
    Dimensions.set({ window });
  }
});

test('card form: what is typed in each field is what is saved, and the fields keep only what they accept', async () => {
  await open();
  await press('Editar Visa');
  await type('Nombre de la Tarjeta', 'Visa Oro');
  await type('Banco', 'Banco Norte');
  await type('Últimos 4 números', '12a345');
  await type('Cupo Total', '4.500.000,5');
  await type('Cuota de manejo', '25990');
  await type('Día de corte', '1x5');
  await type('Día de pago', '3');
  await type('Tasa E.A.', '34.405');
  await press('Guardar tarjeta');
  expect(view!.root.findByType(CreditCardFormModal).props.visible).toBe(false);
  const [saved] = f.native.prepare("SELECT name, institution_name, credit_limit_amount, debt_balance_amount, description FROM accounts WHERE id = 'card'").all() as Array<Record<string, unknown>>;
  expect(saved).toMatchObject({ name: 'Visa Oro', institution_name: 'Banco Norte', credit_limit_amount: 4500000.5, debt_balance_amount: 0 });
  expect(parseCreditCardVisualMetadata(String(saved!.description))).toMatchObject({ closingDay: 15, lastFourDigits: '1234', managementFee: 25990, paymentDay: 3 });
  await press('Editar Visa Oro');
  expect(view!.root.findByType(CreditCardFormModal).props.form.annualEffectiveInterestRate).toBe('34,40');
});

test.each(['create', 'edit'] as const)('card form (%s): while it saves nothing can change or close it, and only an existing card can be deleted', async mode => {
  const changes = { onChange: jest.fn(), onClose: jest.fn(), onDelete: jest.fn(), onSave: jest.fn() };
  await act(async () => { view = create(<CreditCardFormModal {...changes} colorScheme="light" form={EMPTY_FORM_STATE} mode={mode} saving visible />); });
  expect(view!.root.findAllByType(TextInput).map(input => input.props.editable)).toEqual(Array(8).fill(false));
  for (const label of ['Cerrar', 'Guardar tarjeta', ...(mode === 'edit' ? ['Eliminar tarjeta'] : [])]) {
    expect([label, button(label)?.props.accessibilityState?.disabled]).toEqual([label, true]);
    await press(label);
  }
  // Deleting also passes `saving`: «Guardar tarjeta» must not look as if it were saving.
  expect(button('Guardar tarjeta')!.props.accessibilityState.busy).toBe(false);
  if (mode === 'create') expect(button('Eliminar tarjeta')).toBeUndefined();
  await act(async () => view!.root.findByType(Modal).props.onRequestClose());
  for (const change of Object.values(changes)) expect(change).not.toHaveBeenCalled();
});

test('card form: «Eliminar tarjeta» asks to delete, and the notice of a stored amount goes in the field it is about', async () => {
  const changes = { onChange: jest.fn(), onClose: jest.fn(), onDelete: jest.fn(), onSave: jest.fn() };
  const form = (values: object) => <CreditCardFormModal {...changes} colorScheme="light" form={{ ...EMPTY_FORM_STATE, ...values }} mode="edit" saving={false} visible />;
  const hints = () => ['Cupo Total', 'Cuota de manejo'].map(label =>
    view!.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === label)!.props.accessibilityHint);
  await act(async () => { view = create(form({ invalidStoredLimit: true, invalidStoredManagementFee: true })); });
  expect(hints()).toEqual([STORED_AMOUNT_NOTICES.both, undefined]);
  await act(async () => view!.update(form({ creditLimit: '1.000', invalidStoredLimit: true, invalidStoredManagementFee: true })));
  expect(hints()).toEqual([undefined, STORED_AMOUNT_NOTICES.fee]);
  await act(async () => view!.update(form({ invalidStoredLimit: true })));
  expect(hints()).toEqual([STORED_AMOUNT_NOTICES.limit, undefined]);
  await press('Eliminar tarjeta');
  expect(changes.onDelete).toHaveBeenCalledTimes(1);
  expect(changes.onSave).not.toHaveBeenCalled();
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

test('with large text no text keeps a fixed line height, which would cut the bottom of its letters', async () => {
  const window = Dimensions.get('window');
  Dimensions.set({ window: { ...window, fontScale: 2 } });
  try {
    await f.save({ accountId: 'card', amount: 750000, installmentCountInput: '3', merchantName: 'Nevera', operationType: 'Crédito' });
    await open();
    await press('Pagar Visa');
    await press('Editar Visa');
    expect(texts()).toEqual(expect.arrayContaining(['Simulación de Pago', 'Movimientos del periodo', 'Nevera', 'Monto del pago', 'Editar tarjeta de crédito']));
    expect(view!.root.findAllByType(Text).filter(text => styleOf(text).lineHeight !== undefined).map(textOf)).toEqual([]);
  } finally { Dimensions.set({ window }); }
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
