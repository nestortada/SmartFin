// Stage 4.5 (docs/fase-4/PLAN.md): one route stack and one bar in AppNavigator. The screens are replaced by stubs on
// purpose: only the navigation is under test. Modals receive Android Back themselves (onRequestClose), see the last test.
import React, { useState } from 'react';
import { Alert, BackHandler, Modal, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SQLiteCommandFailure } from '../src/database/atomicSQLite';
import { closeRoute, HOME_STACK, openRoute } from '../src/navigation/routeStack';
import { AppNavigator } from '../src/navigation/AppNavigator';
import { BottomNavigation } from '../src/shared/components';
import { useScreenNavigation, useWriteGuard, type WriteGuard } from '../src/shared/hooks';
import {
  AccountPickerModal, CategoryPickerModal, InlineOpTypeModal, InstallmentPickerModal, MonthPickerModal,
} from '../src/modules/transactions/ui/components/FilterModals';

let mockInnerBack: (() => boolean) | undefined;
let mockBarHidden = false;
let mockOpenDatabase: () => Promise<never>;
let mockHasDraft = false;
let mockGuard: WriteGuard | undefined;
const mockUseWriteGuard = useWriteGuard;
let mockSetBarHidden: (hidden: boolean) => void;
const mockUseState = useState;
const mockCreateElement = React.createElement as (type: string, props: object) => React.ReactElement;

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('../src/database', () => ({
  ...jest.requireActual('../src/database/sqliteDatabase'),
  openSmartFinDatabase: () => mockOpenDatabase(),
  closeSmartFinDatabase: async () => undefined,
}));
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('../src/database/databaseCoordination', () => ({
  ...jest.requireActual('../src/database/databaseCoordination'),
  withExclusiveDatabase: async () => undefined,
}));
jest.mock('../src/modules/dashboard/ui/DashboardScreen', () => ({ DashboardScreen: 'Dashboard' }));
jest.mock('../src/modules/transactions/ui/TransactionsScreen', () => ({ TransactionsScreen: 'Transactions' }));
jest.mock('../src/modules/transactions/ui/AiAssistantScreen', () => ({ AiAssistantScreen: 'Assistant' }));
jest.mock('../src/modules/creditCards/ui/CreditCardsScreen', () => ({ CreditCardsScreen: 'CreditCards' }));
jest.mock('../src/modules/accounts/ui/DebitCardsScreen', () => ({ DebitCardsScreen: 'DebitCards' }));
jest.mock('../src/modules/settings/ui/SettingsScreen', () => ({
  SettingsScreen: function SettingsStub(props: object) {
    mockUseScreenNavigation({ hasDraft: mockHasDraft });
    return mockCreateElement('Settings', props);
  },
}));
jest.mock('../src/modules/subscriptions/ui/SubscriptionsScreen', () => ({
  SubscriptionsScreen: function Subscriptions() {
    const [barHidden, setBarHidden] = mockUseState(mockBarHidden);
    mockSetBarHidden = setBarHidden;
    mockUseScreenNavigation({ back: () => mockInnerBack?.() ?? false, hasDraft: mockHasDraft }, barHidden);
    mockGuard = mockUseWriteGuard();
    return null;
  },
}));
const mockUseScreenNavigation = useScreenNavigation;

let handlers: (() => boolean | null | undefined)[] = [];
let view: ReactTestRenderer;
/** The same order as React Native: the last registered handler answers first; true = the app stays open. */
const pressBack = async () => {
  let handled = false;
  await act(async () => { handled = [...handlers].reverse().some(handler => handler() === true); });
  return handled;
};
const has = (name: string) => view.root.findAll(node => (node.type as unknown) === name).length > 0;
const bar = () => view.root.findByType(BottomNavigation);
const press = async (label: string) => {
  let node = view.root.findAll(item => item.props.accessibilityLabel === label || (item.type === Text && item.props.children === label))[0]!;
  while (!node.props.onPress) node = node.parent!;
  await act(async () => node.props.onPress());
};

beforeEach(async () => {
  handlers = [];
  mockOpenDatabase = () => new Promise(() => undefined);
  mockInnerBack = undefined;
  mockBarHidden = false;
  mockHasDraft = false;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    handlers.push(handler);
    return { remove: () => { handlers = handlers.filter(item => item !== handler); } };
  });
  await act(async () => { view = create(<AppNavigator />); });
}, 30_000); // The first render loads react-native's lazy components.
afterEach(async () => {
  await act(async () => view.unmount());
  jest.restoreAllMocks();
});

test('the stack always starts at home, never repeats a route and never becomes empty', () => {
  const stack = ['transactions', 'settings', 'transactions'].reduce(
    (current, route) => openRoute(current, route as 'transactions' | 'settings'), HOME_STACK);
  expect(stack).toEqual(['dashboard', 'settings', 'transactions']);
  expect(closeRoute(stack)).toEqual(['dashboard', 'settings']);
  expect(openRoute(stack, 'dashboard')).toEqual(['dashboard']);
  expect(closeRoute(HOME_STACK)).toEqual(['dashboard']);
});

test('Back leaves the app only from home', async () => {
  expect(has('Dashboard')).toBe(true);
  expect(await pressBack()).toBe(false);
});

test('Back goes to the previous screen from every route', async () => {
  await press('Movimientos');
  for (const [labels, screen] of [[['Tarjetas'], 'CreditCards'], [['Más', 'Ajustes'], 'Settings']] as const) {
    for (const label of labels) await press(label);
    expect(has(screen)).toBe(true);
    expect(await pressBack()).toBe(true);
    expect(has('Transactions')).toBe(true);
  }
  await press('Más');
  await press('Ajustes');
  await act(async () => view.root.find(node => (node.type as unknown) === 'Settings').props.onOpenCategories());
  expect(has('Settings')).toBe(false);
  expect(await pressBack()).toBe(true);
  expect(has('Settings')).toBe(true);
  expect(await pressBack()).toBe(true);
  expect(await pressBack()).toBe(true);
  expect(has('Dashboard')).toBe(true);
  await act(async () => view.root.find(node => (node.type as unknown) === 'Dashboard').props.onOpenAiAssistant());
  expect(has('Assistant')).toBe(true);
  expect(view.root.findAllByType(BottomNavigation)).toHaveLength(0);
  expect(await pressBack()).toBe(true);
  expect(has('Dashboard')).toBe(true);
});

test('Home opens Tarjetas with the card to pay, and only that visit keeps it', async () => {
  const props = (name: string) => view.root.find(node => (node.type as unknown) === name).props;
  await act(async () => props('Dashboard').onOpenCards('visa'));
  expect(props('CreditCards').initialCardId).toBe('visa');
  expect(await pressBack()).toBe(true);
  await press('Tarjetas');
  expect(props('CreditCards').initialCardId).toBeUndefined();
  expect(await pressBack()).toBe(true);
  await act(async () => props('Dashboard').onAddAccount());
  expect(has('DebitCards')).toBe(true);
});

test('Home learns that the database did not open, instead of waiting for ever', async () => {
  const failed = () => view.root.find(node => (node.type as unknown) === 'Dashboard').props.databaseFailed;
  expect(failed()).toBe(false);
  await act(async () => view.unmount());
  mockOpenDatabase = () => Promise.reject(new Error('cannot open'));
  await act(async () => { view = create(<AppNavigator />); });
  expect(failed()).toBe(true);
});

test('«Tarjetas» opens Credit, and changing to Debit replaces it instead of adding a step to Back', async () => {
  const screen = (name: string) => view.root.find(node => (node.type as unknown) === name).props;
  await press('Movimientos');
  await press('Tarjetas');
  await act(async () => screen('CreditCards').onOpenDebitCards());
  expect(has('DebitCards')).toBe(true);
  expect(bar().props.activeTab).toBe('cards');
  await press('Tarjetas'); // Already there: it does not jump to Credit.
  expect(has('DebitCards')).toBe(true);
  expect(await pressBack()).toBe(true);
  expect(has('Transactions')).toBe(true);
  await press('Tarjetas');
  await act(async () => screen('CreditCards').onOpenDebitCards());
  await act(async () => screen('DebitCards').onOpenCreditCards());
  expect(has('CreditCards')).toBe(true);
  expect(await pressBack()).toBe(true);
  expect(has('Transactions')).toBe(true);
});

test('«Agregar» opens the form in Movements and goes back to where it was pressed; two taps ask for one form', async () => {
  const movements = () => view.root.find(node => (node.type as unknown) === 'Transactions').props;
  await press('Tarjetas');
  await press('Agregar movimiento');
  await press('Agregar movimiento');
  expect(movements().initialDraft).toEqual({ accountId: '', action: 'create', stay: false });
  await act(async () => movements().onInitialDraftConsumed());
  await act(async () => movements().onDraftClosed());
  expect(has('CreditCards')).toBe(true);
  await press('Movimientos');
  await press('Agregar movimiento');
  expect(movements().initialDraft).toMatchObject({ action: 'create', stay: true });
});

test('«Agregar» still works when Movements could not open the expense of a subscription', async () => {
  const props = (name: string) => view.root.find(node => (node.type as unknown) === name).props;
  await press('Más');
  await press('Suscripciones');
  await act(async () => view.root.find(node => typeof node.props.onCreateTransaction === 'function').props.onCreateTransaction({ expectedAmount: 1000, subscriptionName: 'Netflix' }));
  expect(props('Transactions').initialDraft.action).toBe('subscriptionExpense');
  await press('Agregar movimiento');
  expect(props('Transactions').initialDraft.action).toBe('create');
});

test('a form that Movements did not open is forgotten when leaving it', async () => {
  await press('Agregar movimiento');
  await press('Inicio');
  await press('Movimientos');
  expect(view.root.find(node => (node.type as unknown) === 'Transactions').props.initialDraft).toBeUndefined();
});

test('Back closes the More menu before anything else', async () => {
  await press('Movimientos');
  await press('Más');
  expect(bar().props.moreMenuVisible).toBe(true);
  expect(await pressBack()).toBe(true);
  expect(bar().props.moreMenuVisible).toBe(false);
  expect(has('Transactions')).toBe(true);
  // Also before a step inside the screen.
  await press('Más');
  await press('Suscripciones');
  mockInnerBack = jest.fn(() => true);
  await press('Más');
  expect(await pressBack()).toBe(true);
  expect(bar().props.moreMenuVisible).toBe(false);
  expect(mockInnerBack).not.toHaveBeenCalled();
});

test('the More menu does not survive a change of screen nor a hidden bar', async () => {
  await press('Más');
  await press('Ajustes');
  await press('Más');
  await act(async () => view.root.find(node => (node.type as unknown) === 'Settings').props.onBack());
  expect(has('Dashboard')).toBe(true);
  expect(bar().props.moreMenuVisible).toBe(false);
  await press('Más');
  await press('Suscripciones');
  await press('Más');
  expect(bar().props.moreMenuVisible).toBe(true);
  await act(async () => mockSetBarHidden(true));
  await act(async () => mockSetBarHidden(false));
  expect(bar().props.moreMenuVisible).toBe(false);
});

test('a form closed after leaving Movements does not close another screen', async () => {
  await press('Movimientos');
  const saved = view.root.find(node => (node.type as unknown) === 'Transactions').props.onDraftClosed;
  await press('Más');
  await press('Ajustes');
  await act(async () => saved());
  expect(has('Settings')).toBe(true);
  await press('Movimientos');
  await act(async () => saved());
  expect(has('Settings')).toBe(true);
});

test('Back steps inside the screen first, and the screen can hide the bar', async () => {
  let steps = 1;
  mockInnerBack = () => steps-- > 0;
  await press('Más');
  await press('Suscripciones');
  expect(await pressBack()).toBe(true);
  expect(has('Dashboard')).toBe(false);
  expect(await pressBack()).toBe(true);
  expect(has('Dashboard')).toBe(true);
  mockBarHidden = true;
  await press('Más');
  await press('Suscripciones');
  expect(view.root.findAllByType(BottomNavigation)).toHaveLength(0);
  expect(await pressBack()).toBe(true);
  expect(view.root.findAllByType(BottomNavigation)).toHaveLength(1);
});

test('with a draft in the screen, Back and the bar ask before leaving it', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockHasDraft = true;
  await press('Más');
  await press('Suscripciones');
  expect(alert).not.toHaveBeenCalled();
  expect(await pressBack()).toBe(true);
  await press('Movimientos');
  expect(alert).toHaveBeenCalledTimes(2);
  expect(has('Dashboard') || has('Transactions')).toBe(false);
  await act(async () => alert.mock.lastCall![2]![1]!.onPress!());
  expect(has('Transactions')).toBe(true);
});

test('with a draft in the settings, its arrow, its link to the categories and the More menu ask too', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockHasDraft = true;
  await press('Más');
  await press('Ajustes');
  const settings = () => view.root.find(node => (node.type as unknown) === 'Settings').props;
  await act(async () => settings().onBack());
  await act(async () => settings().onOpenCategories());
  await press('Más');
  await press('Suscripciones');
  expect(alert).toHaveBeenCalledTimes(3);
  expect(has('Settings')).toBe(true);
});

test('while a write runs, Back and the bar do nothing; its unknown result outlives the navigator', async () => {
  await press('Más');
  await press('Suscripciones');
  const guard = mockGuard!;
  let fail: (error: Error) => void = () => undefined;
  const write = guard.write(() => new Promise((_resolve, reject) => { fail = reject; })).catch(() => undefined);
  expect(await pressBack()).toBe(true);
  await press('Movimientos');
  expect(has('Dashboard') || has('Transactions')).toBe(false);
  await act(async () => { fail(new SQLiteCommandFailure({ status: 'unknown', error: new Error('lost receipt') })); await write; });
  expect(await pressBack()).toBe(true);
  expect(has('Dashboard')).toBe(true);
  // Android recreated the activity: a new tree, the same process and the same guard.
  await act(async () => view.unmount());
  await act(async () => { view = create(<AppNavigator />); });
  await press('Más');
  await press('Suscripciones');
  expect(mockGuard).toBe(guard);
  const again = jest.fn(async () => undefined);
  await expect(mockGuard!.write(again)).rejects.toThrow('cierra SmartFin por completo');
  expect(again).not.toHaveBeenCalled();
});

test('Back closes each filter modal of Movements', async () => {
  const onClose = jest.fn();
  const common = { visible: true, onClose, isDark: true, themeColors: {}, accounts: [], categories: [], months: [], tx: {} };
  const modals = [MonthPickerModal, AccountPickerModal, CategoryPickerModal, InlineOpTypeModal, InstallmentPickerModal];
  for (const [index, component] of modals.entries()) {
    let modal!: ReactTestRenderer;
    await act(async () => { modal = create(React.createElement(component as unknown as React.ComponentType<typeof common>, common)); });
    await act(async () => modal.root.findByType(Modal).props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(index + 1);
    await act(async () => modal.unmount());
  }
});

test('«Agregar cuenta» of Home opens Débito with its form, and only that visit', async () => {
  const props = (name: string) => view.root.find(node => (node.type as unknown) === name).props;
  await act(async () => props('Dashboard').onAddAccount());
  expect(props('DebitCards').startWithForm).toBe(true);
  expect(await pressBack()).toBe(true);
  await press('Tarjetas');
  await act(async () => props('CreditCards').onOpenDebitCards());
  expect(props('DebitCards').startWithForm).toBe(false);
});
