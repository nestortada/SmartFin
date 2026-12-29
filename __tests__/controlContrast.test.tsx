// Fase 4.2A2, §7.D of docs/fase-4/PLAN.md: main actions and controls reach 4.5:1 (text) and 3:1 (large text, switches,
// option marks) in both themes. Real components with react-test-renderer; the colours are the ones the tree receives, with
// translucent layers composed over the opaque background of the screen. It proves no pixels: shadows and the decorative glow
// of the dark theme are not in the tree of the control.
import React from 'react';
import { StyleSheet, Switch, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { contrastRatio, flattenColors } from './helpers/contrast';
import { creditCardsPalettes } from '../src/modules/creditCards/ui/creditCardsPalette';
import { CreditCardPaymentAction, CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { EMPTY_FORM_STATE } from '../src/modules/creditCards/ui/creditCardUiTypes';
import type { CreditCardSummary } from '../src/modules/creditCards/types';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { InstallmentPickerModal } from '../src/modules/transactions/ui/components/FilterModals';
import { getCreditCardPaletteForTransactions, getTransactionsThemeColors } from '../src/modules/transactions/ui/transactionsTheme';
import type { Transaction } from '../src/modules/transactions/types';
import type { Category } from '../src/modules/categories';
import type { Account } from '../src/modules/accounts';
import { DashboardScreen } from '../src/modules/dashboard';
import { DebtCard } from '../src/modules/dashboard/ui/components/DebtCard';
import type { HomeOverview } from '../src/modules/dashboard/useCases/getHomeOverview';
import { colors as themeColors } from '../src/shared/theme';
import { settingsPalettes } from '../src/modules/settings/ui/SettingsScreen';
import { SecuritySection } from '../src/modules/settings/ui/components/SecuritySection';
import { PersonalizationSection } from '../src/modules/settings/ui/components/PersonalizationSection';
import { AiAssistantSection } from '../src/modules/settings/ui/components/AiAssistantSection';
import { SubscriptionDesign } from '../src/modules/subscriptions/ui/subscriptionDesign';
import { SubscriptionForm } from '../src/modules/subscriptions/ui/SubscriptionForm';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);

type Theme = 'light' | 'dark';
const THEMES: Theme[] = ['light', 'dark'];
type Style = { backgroundColor?: string; borderColor?: string; color?: string; fontSize?: number; fontWeight?: string };
const styleOf = (node: ReactTestInstance): Style => {
  const style = typeof node.props.style === 'function' ? node.props.style({ pressed: false }) : node.props.style;
  return (StyleSheet.flatten(style) ?? {}) as Style;
};
const textOf = (node: ReactTestInstance | string): string => (typeof node === 'string' ? node : node.children.map(textOf).join(''));

/** Opaque colour behind a node: every background of its ancestors (and its own) over the screen background. */
function backgroundOf(node: ReactTestInstance, screen: string, own = true): string {
  const layers: string[] = [];
  for (let at: ReactTestInstance | null = own ? node : node.parent; at; at = at.parent) {
    // Composite wrappers repeat the style of their host view: only host nodes paint.
    if (typeof at.type !== 'string') continue;
    const color = styleOf(at).backgroundColor;
    if (color && color !== 'transparent') layers.push(color);
  }
  return flattenColors([...layers, screen]);
}
/** The control that holds a node: the nearest ancestor that answers a press. */
const controlOf = (node: ReactTestInstance) => {
  for (let at = node.parent; at; at = at.parent) if (typeof at.props?.onPress === 'function') return at;
  return undefined;
};

/** Every text inside an enabled control and every switch below its minimum. `skip`: texts that are not the control's name. */
function belowMinimum(root: ReactTestInstance, screen: string, required: string[], skip: string[] = []) {
  const problems: string[] = [];
  const checked: string[] = [];
  for (const text of root.findAllByType(Text)) {
    const control = controlOf(text);
    const label = textOf(text).trim();
    if (!control || control.props.disabled || !label || skip.includes(label)) continue;
    const { color, fontSize = 14, fontWeight } = styleOf(text);
    if (!color) throw Error(`«${label}» has no colour`);
    const large = fontSize >= 24 || (fontSize >= 18.66 && Number(fontWeight) >= 700);
    const ratio = contrastRatio(color, backgroundOf(text, screen));
    checked.push(label);
    if (ratio < (large ? 3 : 4.5)) problems.push(`«${label}» ${ratio.toFixed(2)}`);
  }
  for (const control of root.findAllByType(Switch)) {
    const { thumbColor, trackColor, value } = control.props;
    const track = flattenColors([value ? trackColor.true : trackColor.false, backgroundOf(control, screen, false)]);
    checked.push('switch');
    if (contrastRatio(thumbColor, track) < 3) problems.push(`switch ${value ? 'on' : 'off'} ${contrastRatio(thumbColor, track).toFixed(2)}`);
  }
  // A renamed label or a picker that no longer opens must fail here, not lose its measurement in silence.
  expect(checked).toEqual(expect.arrayContaining(required));
  return problems;
}
function render(element: React.ReactElement): ReactTestRenderer {
  let view!: ReactTestRenderer;
  act(() => { view = create(element); });
  return view;
}
/** A form in a `BottomSheet` opens only when the system has said whether to reduce motion. */
async function renderSheet(element: React.ReactElement): Promise<ReactTestRenderer> {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(element); });
  return view;
}
function check(element: React.ReactElement, screen: string, required: string[], skip?: string[], prepare?: (root: ReactTestInstance) => void,
  view = render(element)) {
  try {
    if (prepare) act(() => prepare(view.root));
    return belowMinimum(view.root, screen, required, skip);
  } finally { act(() => view.unmount()); }
}
const noop = () => {};
const asyncNoop = async () => {};

const account = (id: string, type: string) => ({ id, name: id, type, status: 'active', currency: 'COP', balance: { amount: 1000, currency: 'COP' } }) as unknown as Account;
const category = { id: 'food', name: 'Comida', type: 'expense', color: '#cdbdff' } as unknown as Category;
const movement = { id: 'tx', type: 'expense', direction: 'outflow', amount: 1500.5, currency: 'COP', merchantName: 'Pan', description: 'Pan',
  date: '2026-12-01', status: 'posted', accountId: 'card' } as unknown as Transaction;

describe.each(THEMES)('%s theme', theme => {
  const isDark = theme === 'dark';
  const colors = getTransactionsThemeColors(theme);
  const card = creditCardsPalettes[theme];

  const addProps = (values: Record<string, unknown>) => ({
    visible: true, isDark, themeColors: colors, categories: [category], accounts: [account('bank', 'bankAccount'), account('target', 'savingsAccount'), account('card', 'creditCard')],
    newAmount: '1500', newMerchant: '', newType: 'expense', newCategory: 'food', newAccount: 'bank', newTargetAccount: 'target',
    transferTaxCharged: false, newCreditCardHint: '', newNotes: '', newDate: '2026-12-01', newTime: '', hasTime: false, newOperationType: 'Débito',
    creditInstallmentCount: '3', hasInterestFreeInstallments: false, interestFreeInstallmentCount: '', opTypePickerVisible: false,
    ...Object.fromEntries(['onClose', 'setNewAmount', 'setNewMerchant', 'setNewType', 'setNewCategory', 'setNewAccount', 'setNewTargetAccount',
      'setTransferTaxCharged', 'setNewCreditCardHint', 'setNewDate', 'setNewTime', 'setHasTime', 'setNewNotes', 'setNewOperationType',
      'setCreditInstallmentCount', 'setHasInterestFreeInstallments', 'setInterestFreeInstallmentCount', 'setOpTypePickerVisible',
      'onCreateCategory', 'onCreateAccount', 'onCreateCreditCard', 'onSave'].map(name => [name, noop])),
    ...values,
  }) as unknown as React.ComponentProps<typeof AddTransactionModal>;
  const openPickers = (root: ReactTestInstance) => {
    for (const label of ['Más', 'Pagas con', 'Cuenta de origen', 'Cuenta de destino'])
      root.findAll(node => typeof node.props.onPress === 'function' && node.props.accessibilityState && !node.props.accessibilityState.disabled
        && `${node.props.accessibilityLabel},`.startsWith(`${label},`))[0]?.props.onPress();
  }; // the names each case requires prove that its pickers opened

  test.each([
    ['debit expense', { newType: 'expense' }, ['Gasto', 'Comida', 'Crear categoría', 'bank', 'Cuenta débito', 'card', 'Tarjeta de crédito', 'Otra tarjeta', 'Crear tarjeta', 'Crear banco', 'Guardar gasto']],
    ['card purchase with interest-free installments', { newType: 'expense', newOperationType: 'Crédito', newAccount: 'card', hasInterestFreeInstallments: true, interestFreeInstallmentCount: '2' },
      ['card', 'Tarjeta de crédito', '36', '3', '2', 'Cuotas sin intereses', 'Crear tarjeta', 'Guardar gasto']],
    ['income', { newType: 'income' }, ['Ingreso', 'Crear categoría', 'bank', 'Crear banco', 'Venta', 'Guardar ingreso']],
    ['transfer', { newType: 'internalTransfer' }, ['Transferir', 'bank', 'Crear banco', 'Guardar transferencia']],
  ])('movement form: %s', async (_name, values, required) => {
    const form = <AddTransactionModal {...addProps(values)} />;
    expect(check(form, colors.background, required, undefined, openPickers, await renderSheet(form))).toEqual([]);
  });

  test.each([['4x1000', false], ['4x1000', true], ['interest-free', false], ['interest-free', true]])(
    'movement form: the %s switch (on: %p) shows where its knob is', async (name, on) => {
    const view = await renderSheet(<AddTransactionModal {...addProps(name === '4x1000' ? { newType: 'internalTransfer', transferTaxCharged: on }
      : { newOperationType: 'Crédito', newAccount: 'card', hasInterestFreeInstallments: on })} />);
    try {
      act(() => openPickers(view.root));
      const pill = view.root.findAll(node => typeof node.type === 'string' && (styleOf(node) as { minWidth?: number }).minWidth === 42)[0]!;
      const knob = pill.findAll(node => node !== pill && typeof node.type === 'string')[0]!;
      expect(contrastRatio(styleOf(knob).backgroundColor!, backgroundOf(pill, colors.background))).toBeGreaterThanOrEqual(3);
    } finally { act(() => view.unmount()); }
  });

  const categorization = <CategorizationModal categories={[category]} installments={{ count: 3 }} isDark={isDark} onChangeOperationType={noop} onClose={noop}
    onCreateCategory={async () => null} onDeleteTransaction={asyncNoop} onEditInstallments={noop} onEditTransaction={noop} onSelectCategory={asyncNoop}
    operationType="Crédito" quickCategoryIds={['food']} tx={{ ...movement, categoryId: 'food' }} visible />;
  test.each([false, true])('categorization, automatic rule on: %p', async on => {
    const view = await renderSheet(categorization);
    const rule = () => view.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'switch')[0]!;
    if (on) act(() => view.root.findAll(node => node.props.accessibilityRole === 'switch' && node.props.onPress)[0]!.props.onPress());
    expect(rule().props.accessibilityState.checked).toBe(on);
    const pill = rule().findAll(node => typeof node.type === 'string' && (styleOf(node) as { minWidth?: number }).minWidth === 42)[0]!;
    const knob = pill.findAll(node => node !== pill && typeof node.type === 'string')[0]!;
    expect(contrastRatio(styleOf(knob).backgroundColor!, backgroundOf(pill, colors.background))).toBeGreaterThanOrEqual(3);
    expect(check(categorization, colors.background, ['Guardar categoría', 'Comida', 'Tipo de pago: Crédito', 'Cuotas: 3', 'Editar', 'Eliminar',
      'Guardar regla automática'], undefined, undefined, view)).toEqual([]);
  });
  test('categorization: the chosen colour of a new category is marked', async () => {
    const view = await renderSheet(categorization);
    try {
      act(() => { view.root.findAll(node => node.props.accessibilityLabel === 'Más' && node.props.onPress)[0]!.props.onPress(); });
      const chosen = view.root.findAll(node => typeof node.type === 'string' && (styleOf(node) as { width?: number }).width === 28)
        .filter(node => styleOf(node).borderColor);
      expect(chosen).toHaveLength(1);
      expect(contrastRatio(styleOf(chosen[0]!).borderColor!, backgroundOf(chosen[0]!, colors.background, false))).toBeGreaterThanOrEqual(3);
    } finally { act(() => view.unmount()); }
  });

  test('installments of a movement', async () => {
    const picker = <InstallmentPickerModal hasInterestFreeInstallments installmentCount="3" interestFreeInstallmentCount="2" isDark={isDark}
      onChangeHasInterestFreeInstallments={noop} onChangeInstallmentCount={noop} onChangeInterestFreeInstallmentCount={noop} onClose={noop}
      onSave={noop} tx={movement} />;
    expect(check(picker, colors.background, ['3', '2', 'Cuotas sin intereses', 'Guardar cuotas'], undefined, undefined, await renderSheet(picker))).toEqual([]);
  });

  const summary = { account: account('card', 'creditCard'), usedCredit: 1334320.5 } as CreditCardSummary;
  const payment = <CreditCardPaymentModal accounts={[account('bank', 'bankAccount'), account('target', 'savingsAccount')]} amount="" card={summary}
    date="2026-10-11" fullDebtSelected={false} onAmountChange={noop} onClose={noop} onDateChange={noop} onSave={noop} onSelectAccount={noop} onSelectFullDebt={noop} colorScheme={theme}
    saving={false} selectedAccountId="bank" visible />;
  test('card payment', async () => {
    expect(check(<CreditCardPaymentAction card={summary} colorScheme={theme} onPress={noop} saving={false} />, themeColors[theme].surface, ['Pagar card'])).toEqual([]);
    expect(check(payment, themeColors[theme].surface, ['Registrar pago', 'bank', 'target', 'Hoy', 'Ayer'], undefined, undefined, await renderSheet(payment))).toEqual([]);
  });
  test('card payment: chosen and other options are both visible', async () => {
    const view = await renderSheet(payment);
    try {
      const marks = view.root.findAll(node => String(node.type) === 'Icon' && String(node.props.name).startsWith('radio-button'));
      expect(marks.map(mark => mark.props.name)).toEqual(['radio-button-unchecked', 'radio-button-checked', 'radio-button-unchecked']);
      for (const mark of marks) expect(contrastRatio(mark.props.color, backgroundOf(mark, themeColors[theme].surface, false))).toBeGreaterThanOrEqual(3);
    } finally { act(() => view.unmount()); }
  });

  test.each([['Tarjetas', card], ['Movimientos', getCreditCardPaletteForTransactions(theme, colors)]] as const)('card form opened from %s', (_from, palette) => {
    expect(check(<CreditCardFormModal form={EMPTY_FORM_STATE} mode="edit" onChange={noop}
      onClose={noop} onDelete={noop} onSave={noop} palette={palette} saving={false} visible />, palette.background, ['Guardar Tarjeta', 'Eliminar Tarjeta'])).toEqual([]);
  });

  test('Home: «Asistente» and «Pagar»', () => {
    const { surface } = themeColors[theme];
    expect(check(<DashboardScreen activeTheme={theme} onAddAccount={noop} onOpenAiAssistant={noop} onOpenCards={noop} />, surface, ['Asistente'])).toEqual([]);
    const overview = { hasCardDebt: true, summary: { currency: 'COP', totalDebt: 1500.5 } } as HomeOverview;
    const visa = { accountId: 'card', cardName: 'Visa', cardCount: 1, amountCents: 50000 };
    const cards = { nextPayment: { ...visa, dueDate: '2026-12-05', isOpen: true }, overdue: { ...visa, since: '2026-11-05' },
      unavailable: visa, unscheduled: { ...visa, closingDayMissing: true } };
    expect(check(<DebtCard cards={cards} colorScheme={theme} onOpenCards={noop} overview={overview} />, surface, ['Pagar Visa'])).toEqual([]);
    const view = render(<DebtCard cards={cards} colorScheme={theme} onOpenCards={noop} overview={overview} />);
    try {
      const button = view.root.find(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
      expect(contrastRatio(backgroundOf(button, surface), backgroundOf(button, surface, false))).toBeGreaterThanOrEqual(3);
      const lines = view.root.findAll(node => node.type === Text && /Vencido|Desde|Por pagar|sin fecha|calcular|Cálculo/.test(textOf(node)));
      expect(lines.length).toBeGreaterThanOrEqual(6);
      for (const line of lines) expect(contrastRatio(styleOf(line).color!, backgroundOf(line, surface))).toBeGreaterThanOrEqual(4.5);
    } finally { act(() => view.unmount()); }
  });

  test.each([false, true])('settings, switches on: %p', on => {
    const palette = settingsPalettes[theme];
    const section = <>
      <SecuritySection biometricsEnabled={on} localCredentialEnabled={on} onSaveCredential={asyncNoop} onToggleBiometrics={asyncNoop}
        onToggleLocalCredential={asyncNoop} palette={palette} />
      <AiAssistantSection aiEnabled={on} onAiConsentChange={asyncNoop} palette={palette} />
      <PersonalizationSection onDeleteFinancialData={noop} onOpenCategories={noop} onThemeChange={asyncNoop} palette={palette} theme={theme} />
    </>;
    expect(check(section, palette.background, ['switch', 'Oscuro', 'Claro'])).toEqual([]);
  });

  test.each([false, true])('subscription reminders on: %p', on => {
    const form = <SubscriptionDesign theme={theme}><SubscriptionForm busy={false} onSave={async () => true}
      options={{ accounts: [], categories: [], subcategories: [] } as unknown as React.ComponentProps<typeof SubscriptionForm>['options']} /></SubscriptionDesign>;
    const screen = theme === 'dark' ? creditCardsPalettes.dark.background : creditCardsPalettes.light.background;
    expect(check(form, screen, ['switch'], undefined, root => root.findByType(Switch).props.onValueChange(on))).toEqual([]);
  });
});
