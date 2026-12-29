// Fase 4: Tarjetas draws a few rows of its two lists and adds more on request, and the payment block stacks its text over
// its button. Real SQLite in Node, use cases and components, synthetic data. It proves no pixels and no times.
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { contrastRatio } from './helpers/contrast';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import { CardRowsSection } from '../src/modules/creditCards/ui/components/CardRowsSection';
import { InstallmentsSection, StatementTransactionsSection } from '../src/modules/creditCards/ui/components/CreditCardInsightCards';
import { CreditCardPaymentAction, CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import { creditCardsPalettes } from '../src/modules/creditCards/ui/creditCardsPalette';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { colors as themeColors } from '../src/shared/theme';
import type { Account } from '../src/modules/accounts';
import type { CreditCardSummary } from '../src/modules/creditCards/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => jest.useRealTimers());
jest.setTimeout(30000);

const INSTALLMENTS = 'Compras a cuotas';
const PERIOD = 'Movimientos del periodo';
const palette = creditCardsPalettes.light;
const textOf = (node: ReactTestInstance | string): string => (typeof node === 'string' ? node : node.children.map(textOf).join(''));
const textsOf = (node: ReactTestInstance) => node.findAllByType(Text).map(item => textOf(item).replace(/\s/g, ' '));
const buttonOf = (node: ReactTestInstance) => node.findAll(item => item.props.accessibilityRole === 'button' && typeof item.props.onPress === 'function')[0];
async function render(element: React.ReactElement) {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(element); });
  return view;
}

describe('CardRowsSection', () => {
  const listOf = (count: number) => render(<CardRowsSection emptyText="Nada" items={Array.from({ length: count }, (_, n) => `fila ${n + 1}`)}
    colorScheme="light" renderRow={item => <Text key={item}>{item}</Text>} title={PERIOD} />);
  const rowsOf = (view: ReactTestRenderer) => textsOf(view.root).filter(text => text.startsWith('fila '));

  // [items, count shown, rows drawn, button]
  test.each([
    [0, '0', 0, undefined],
    [9, '9', 9, undefined],
    [10, '10', 10, undefined],
    [11, '10 de 11', 10, 'Ver 1 más'],
    [29, '10 de 29', 10, 'Ver 19 más'],
    [30, '10 de 30', 10, 'Ver 20 más'],
    [3214, '10 de 3.214', 10, 'Ver 20 más'],
  ])('%i items: count, rows and button', async (items, count, rows, label) => {
    const view = await listOf(items);
    expect(textsOf(view.root)).toContain(count);
    expect(rowsOf(view)).toEqual(Array.from({ length: rows }, (_, n) => `fila ${n + 1}`));
    const button = buttonOf(view.root);
    expect(button && textOf(button)).toBe(label);
    expect(textsOf(view.root).includes('Nada')).toBe(items === 0);
    await act(async () => view.unmount());
  });

  test('each press adds 20 rows in order; the last one names what is missing and then goes away', async () => {
    const view = await listOf(47);
    await act(async () => buttonOf(view.root)!.props.onPress());
    expect(rowsOf(view)).toHaveLength(30);
    expect(textsOf(view.root)).toContain('30 de 47');
    expect(textOf(buttonOf(view.root)!)).toBe('Ver 17 más');
    await act(async () => buttonOf(view.root)!.props.onPress());
    expect(rowsOf(view)).toEqual(Array.from({ length: 47 }, (_, n) => `fila ${n + 1}`));
    expect(textsOf(view.root)).toContain('47');
    expect(buttonOf(view.root)).toBeUndefined();
    await act(async () => view.unmount());
  });

  test('the button names its list and is at least 48 dp high', async () => {
    const view = await listOf(11);
    const button = buttonOf(view.root)!;
    expect(button.props.accessibilityLabel).toBe(`Ver 1 más, ${PERIOD}`);
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(48);
    await act(async () => view.unmount());
  });

  test.each(['light', 'dark'] as const)('the text of the button reaches 4.5:1 in %s', async theme => {
    const view = await render(<CardRowsSection colorScheme={theme} emptyText="Nada" items={Array.from({ length: 11 }, (_, n) => n)}
      renderRow={item => <Text key={item}>{item}</Text>} title={PERIOD} />);
    const button = buttonOf(view.root)!;
    expect(contrastRatio(StyleSheet.flatten(button.findByType(Text).props.style).color as string,
      StyleSheet.flatten(button.props.style).backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
    await act(async () => view.unmount());
  });
});

describe('CreditCardsScreen with two cards', () => {
  /** 45 purchases of Visa and 25 of Master this month, all in 3 installments. */
  async function setup(initialCardId = 'card') {
    const f = await financialIntegrityFixture({ managed: true });
    const other = f.native.prepare('SELECT * FROM accounts WHERE id = ?;').all('card')[0]!;
    const copy = { ...other, id: 'card2', name: 'Master' };
    f.native.prepare(`INSERT INTO accounts (${Object.keys(copy).join(', ')}) VALUES (${Object.keys(copy).map(() => '?').join(', ')});`)
      .run(...Object.values(copy));
    for (const [accountId, name, count] of [['card', 'Visa', 45], ['card2', 'Master', 25]] as const)
      for (let n = 1; n <= count; n++)
        await f.save({ accountId, amount: 1000 * n, installmentCountInput: '3', merchantName: `${name} ${n}`, operationType: 'Crédito' });
    const view = await render(<CreditCardsScreen activeTheme="light" database={f.database} initialCardId={initialCardId} />);
    const settle = () => act(async () => { await new Promise<void>(resolve => { setTimeout(resolve, 50); }); });
    await settle();
    const list = (title: string) => view.root.findAllByType(CardRowsSection).find(node => node.props.title === title)!;
    const rows = (title: string) => textsOf(list(title)).filter(text => /^(Visa|Master)( \d+)?$/.test(text));
    const more = (title: string) => act(async () => buttonOf(list(title))!.props.onPress());
    const card = (id: string) => (view.root.findByType(CreditCardCarousel).props.cards as CreditCardSummary[]).find(item => item.account.id === id)!;
    const select = (id: string) => act(async () => view.root.findByType(CreditCardCarousel).props.onCardPress(card(id)));
    const close = async () => { await act(async () => view.unmount()); f.native.close(); };
    return { ...f, card, close, list, more, rows, select, settle, view };
  }

  test('both lists start at 10, grow apart and return to 10 when the card changes', async () => {
    const f = await setup();
    try {
      const total = f.card('card').recentTransactions.length;
      expect([f.card('card').installments.length, total]).toEqual([45, 45]);
      expect([f.rows(INSTALLMENTS).length, f.rows(PERIOD).length]).toEqual([10, 10]);
      await f.more(INSTALLMENTS);
      expect([f.rows(INSTALLMENTS).length, f.rows(PERIOD).length]).toEqual([30, 10]);
      await f.more(PERIOD);
      expect([f.rows(INSTALLMENTS).length, f.rows(PERIOD).length]).toEqual([30, 30]);
      expect(textsOf(f.list(PERIOD))).toContain('30 de 45');

      await f.select('card2');
      for (const title of [INSTALLMENTS, PERIOD]) {
        expect(f.rows(title)).toHaveLength(10);
        expect(f.rows(title).every(text => text.startsWith('Master '))).toBe(true);
        expect(textsOf(f.list(title))).toContain('10 de 25');
      }
      await f.select('card');
      expect([f.rows(INSTALLMENTS).length, f.rows(PERIOD).length]).toEqual([10, 10]);
    } finally { await f.close(); }
  });

  test('saving a payment keeps both lists with rows of the paid card only, in the order of its data', async () => {
    // Visa is neither the initial card nor the first one, so going back to any of them would show here.
    const f = await setup('card2');
    try {
      expect((f.view.root.findByType(CreditCardCarousel).props.cards as CreditCardSummary[])[0]!.account.id).toBe('card2');
      await f.select('card');
      await f.more(INSTALLMENTS);
      await f.more(PERIOD);
      await act(async () => f.view.root.findByType(CreditCardPaymentAction).props.onPress());
      await act(async () => f.view.root.findByType(CreditCardPaymentModal).props.onAmountChange('5000'));
      await act(async () => f.view.root.findByType(CreditCardPaymentModal).props.onSave());
      await f.settle();
      expect((await f.transactionRepository.getTransactions()).filter(item => item.type === 'creditCardPayment')).toHaveLength(1);

      const stored = (await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, FINANCIAL_TEST_DATE)).cards
        .find(item => item.account.id === 'card')!;
      expect(f.rows(INSTALLMENTS)).toEqual(stored.installments.slice(0, 30).map(item => item.merchantName));
      expect(textsOf(f.list(PERIOD))).toContain('30 de 46');
      await f.more(PERIOD);
      expect(f.rows(PERIOD)).toHaveLength(46);
      expect(f.rows(PERIOD)).toEqual(stored.recentTransactions.map(item => item.merchantName ?? item.description));
      for (const title of [INSTALLMENTS, PERIOD]) expect(f.rows(title).some(text => text.startsWith('Master'))).toBe(false);
    } finally { await f.close(); }
  });
});

test('installment row: the merchant keeps its room and the counter wraps when it does not fit', async () => {
  const card = { installments: [{ id: 'plan', installmentCount: 24, merchantName: 'Nevera', paidInstallments: 0, progressRatio: 0, progressSource: 'billedCycles' }] } as unknown as CreditCardSummary;
  const view = await render(<InstallmentsSection card={card} colorScheme="light" />);
  const name = view.root.findAllByType(Text).find(node => textOf(node) === 'Nevera')!;
  expect(StyleSheet.flatten(name.props.style).flexBasis).toBeGreaterThanOrEqual(120);
  let row = name.parent!;
  while (typeof row.type !== 'string') row = row.parent!;
  expect(StyleSheet.flatten(row.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
  expect(textsOf(row)).toEqual(['Nevera', '0 de 24 cuotas facturadas']);
  await act(async () => view.unmount());
});

test('period row: the text keeps its room and the amount wraps when it does not fit', async () => {
  const card = { period: { start: '2026-11-21', end: '2026-12-20' }, recentTransactions: [{ id: 'tx', type: 'expense', amount: 1334320.5, currency: 'COP',
    merchantName: 'Nevera', date: '2026-12-01', civilDate: '2026-12-01' }] } as unknown as CreditCardSummary;
  const view = await render(<StatementTransactionsSection card={card} colorScheme="light" />);
  const hostOver = (node: ReactTestInstance) => { let at = node.parent!; while (typeof at.type !== 'string') at = at.parent!; return at; };
  const block = hostOver(view.root.findAllByType(Text).find(node => textOf(node) === 'Nevera')!);
  expect(StyleSheet.flatten(block.props.style).flexBasis).toBeGreaterThanOrEqual(160);
  const row = hostOver(block);
  expect(StyleSheet.flatten(row.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
  const amount = row.findAllByType(Text).find(node => textOf(node).endsWith('1.334.320,50'))!;
  expect(StyleSheet.flatten(amount.props.style).marginLeft).toBe('auto');
  await act(async () => view.unmount());
});

test.each(['light', 'dark'] as const)('the texts of a purchase reach 4.5:1 in %s', async theme => {
  const card = { installments: [{ id: 'plan', installmentCount: 3, merchantName: 'Nevera', paidInstallments: 0, progressRatio: 0 }] } as unknown as CreditCardSummary;
  const view = await render(<InstallmentsSection card={card} colorScheme={theme} />);
  for (const label of ['Nevera', '0 / 3 cuotas']) {
    const text = view.root.findAllByType(Text).find(node => textOf(node) === label)!;
    let row = text.parent!;
    while (typeof row.type !== 'string' || !StyleSheet.flatten(row.props.style)?.backgroundColor) row = row.parent!;
    const background = StyleSheet.flatten(row.props.style).backgroundColor as string;
    expect(background).toBe(themeColors[theme].surfaceContainer);
    expect(contrastRatio(StyleSheet.flatten(text.props.style).color as string, background)).toBeGreaterThanOrEqual(4.5);
  }
  await act(async () => view.unmount());
});

test('payment sheet: the close button is named and 48 dp, the amount field is named, and the source accounts say which one is chosen', async () => {
  const noop = () => undefined;
  const source = (id: string) => ({ id, name: id, currency: 'COP', balance: { amount: 1000, currency: 'COP' } }) as unknown as Account;
  const card = { account: { name: 'Visa', currency: 'COP' }, usedCredit: 5000 } as CreditCardSummary;
  const onClose = jest.fn();
  const view = await render(<CreditCardPaymentModal accounts={[source('Banco'), source('Ahorros')]} amount="" card={card} date="2026-12-01"
    fullDebtSelected={false} onAmountChange={noop} onClose={onClose} onDateChange={noop} onSave={noop} onSelectAccount={noop} onSelectFullDebt={noop}
    palette={palette} saving={false} selectedAccountId="Ahorros" visible />);
  const buttons = view.root.findAll(node => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function');
  const close = buttons.find(node => node.props.accessibilityLabel === 'Cerrar')!;
  expect(StyleSheet.flatten(close.props.style)).toMatchObject({ height: 48, width: 48 });
  close.props.onPress();
  expect(onClose).toHaveBeenCalledTimes(1);
  const amountField = view.root.findAll(node => node.props.accessibilityLabel === 'Monto del pago' && typeof node.props.onChangeText === 'function');
  expect(amountField.length).toBeGreaterThan(0);
  const chosen = (name: string) => buttons.find(node => textOf(node).startsWith(name))!.props.accessibilityState;
  expect([chosen('Banco'), chosen('Ahorros')]).toEqual([{ selected: false }, { selected: true }]);
  await act(async () => view.unmount());
});

test('payment block: the text has its own line over the button and neither is cut', async () => {
  const card = { account: { name: 'Visa', currency: 'COP' }, usedCredit: 1334320.5 } as CreditCardSummary;
  const view = await render(<CreditCardPaymentAction card={card} colorScheme="light" onPress={() => undefined} saving={false} />);
  expect(textsOf(view.root)).toEqual(['Saldo pendiente', '$ 1.334.320,50', 'Pagar Visa']);
  const block = view.root.findAll(node => typeof node.type === 'string')[0]!;
  expect(StyleSheet.flatten(block.props.style).flexDirection ?? 'column').toBe('column');
  const button = buttonOf(view.root)!;
  const buttonStyle = StyleSheet.flatten(button.props.style({ pressed: false }));
  expect(buttonStyle).toMatchObject({ minHeight: 48 });
  for (const style of [StyleSheet.flatten(block.props.style), buttonStyle]) expect(style.height).toBeUndefined();
  for (const text of view.root.findAllByType(Text)) expect(text.props.numberOfLines).toBeUndefined();
  await act(async () => view.unmount());
});
