// Stage 4.6E, PR 2 (docs/fase-4/PLAN.md): list of subscriptions and upcoming charges. Only the design changes, so the three
// writes that start there must still happen once with two taps in the same instant.
// Real AppNavigator, Suscripciones and Movimientos on real SQLite in Node with synthetic data; never Android.
import React from 'react';
import { AppState, Modal, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { AppNavigator } from '../src/navigation/AppNavigator';
import { createSqliteCategoryRepository, createSqliteSubcategoryRepository } from '../src/modules/categories/repositories';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { getSubscriptionApi } from '../src/modules/subscriptions/services/subscriptionRuntime';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';

let mockDatabase: unknown;
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => Object.assign(() => null, { show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/database', () => ({
  ...jest.requireActual('../src/database'),
  openSmartFinDatabase: async () => mockDatabase,
  closeSmartFinDatabase: async () => undefined,
}));
jest.mock('../src/modules/settings/services/financialDeletionLifecycle', () => ({
  ...jest.requireActual('../src/modules/settings/services/financialDeletionLifecycle'),
  recoverFinancialDeletion: async () => ({ status: 'none' }),
}));
jest.mock('../src/modules/subscriptions/services/subscriptionRuntime', () => ({ getSubscriptionApi: jest.fn() }));
jest.mock('../src/modules/dashboard/ui/DashboardScreen', () => ({ DashboardScreen: 'Dashboard' }));
jest.mock('../src/modules/transactions/ui/AiAssistantScreen', () => ({ AiAssistantScreen: 'Assistant' }));

jest.setTimeout(30000); // the first cold render of the app can take over 5 s
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout', 'clearTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

const textOf = (node: ReactTestInstance) => [node.props.children].flat(9).join('');

async function openSubscriptions({ empty = false } = {}) {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','other','#ffffff')");
  const api = createSubscriptionApi({
    repository: createSqliteSubscriptionRepository(f.database),
    reminderService: {
      getStatus: async () => ({ available: true, permission: 'granted' }),
      requestPermission: async () => ({ available: true, permission: 'granted' }),
      schedule: async () => undefined, cancel: async () => undefined, cancelAll: async () => undefined, ensureMaintenance: async () => undefined,
    },
    categoryRepository: createSqliteCategoryRepository(f.database),
    subcategoryRepository: createSqliteSubcategoryRepository(f.database),
  });
  jest.mocked(getSubscriptionApi).mockResolvedValue(api);
  // Due today, 2026-10-11 in Colombia.
  if (!empty) await api.createSubscription({
    name: 'Netflix', amount: 44900.5, accountId: 'bank', categoryId: 'fun', anchorDate: '2026-10-11', billingDay: 11,
    recurrence: { periodicity: 'monthly' }, reminders: { enabled: true, offsets: [1], hour: 9, minute: 0 },
  });
  mockDatabase = f.database;
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<AppNavigator />); });
  const button = (label: string) => {
    let node = view.root.findAll(item => item.props.accessibilityLabel === label || (item.type === Text && textOf(item) === label))[0];
    while (node && !node.props.onPress) node = node.parent!;
    if (!node) throw new Error(`Missing button: ${label}`);
    return node;
  };
  /** `times` taps before React renders again: the handler is the same for all of them. */
  const tap = async (label: string, times = 1) => {
    const { onPress } = button(label).props;
    await act(async () => { for (let i = 0; i < times; i++) onPress(); });
  };
  const charges = (status: string) => f.query(`SELECT COUNT(*) AS n FROM subscription_occurrences WHERE status = '${status}'`).rows.item(0)!.n;
  const movements = () => f.query('SELECT COUNT(*) AS n FROM transactions').rows.item(0)!.n;
  await tap('Más');
  await tap('Suscripciones');
  return {
    api, button, charges, f, movements, tap, view,
    sheets: () => view.root.findAllByType(Modal).filter(modal => modal.props.visible !== false).length,
    shows: (text: string) => view.root.findAllByType(Text).some(node => textOf(node).includes(text)),
    close: async () => { await act(async () => view.unmount()); f.native.close(); },
  };
}

test('registering the expense of a charge: two taps on every step save one movement and link nothing', async () => {
  const s = await openSubscriptions();
  try {
    await s.tap('Próximos cobros');
    await s.tap('Vincular', 2);
    expect(s.sheets()).toBe(1);
    await s.tap('Registrar nuevo gasto', 2);
    const form = s.view.root.findByType(AddTransactionModal);
    expect(form.props.newAmount).toBe('44.900,50');
    await act(async () => { form.props.onSave(); form.props.onSave(); });
    expect(s.movements()).toBe(1);
    expect(s.charges('paid')).toBe(0);
    // Back in the sheet of the same charge, to link it.
    expect(s.shows('Vincular cobro esperado')).toBe(true);
  } finally { await s.close(); }
});

test('linking a charge: two taps link it once and create no movement', async () => {
  const s = await openSubscriptions();
  try {
    await s.f.save({ accountId: 'bank', amount: 44900.5, merchantName: 'Netflix' });
    const before = await s.f.snapshot();
    const confirm = jest.spyOn(s.api, 'confirmSubscriptionPayment');
    await s.tap('Próximos cobros');
    await s.tap('Vincular', 2);
    await s.tap('Seleccionar Netflix');
    await s.tap('Vincular movimiento seleccionado', 2);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect([s.charges('paid'), s.movements()]).toEqual([1, 1]);
    expect(await s.f.snapshot()).toEqual(before);
  } finally { await s.close(); }
});

test('skipping a charge: two taps skip it once, and the charges are blocked meanwhile', async () => {
  const s = await openSubscriptions();
  try {
    let finish!: () => void;
    const held = new Promise<void>(resolve => { finish = resolve; });
    const real = s.api.skipSubscriptionOccurrence.bind(s.api);
    const skip = jest.spyOn(s.api, 'skipSubscriptionOccurrence').mockImplementation(async (...args) => { await held; return real(...args); });
    await s.tap('Próximos cobros');
    await s.tap('Saltar', 2);
    expect(s.sheets()).toBe(1);
    await s.tap('Confirmar salto', 2);
    expect([s.button('Saltar').props.disabled, s.button('Vincular').props.disabled]).toEqual([true, true]);
    await act(async () => { finish(); });
    expect(skip).toHaveBeenCalledTimes(1);
    expect([s.charges('skipped'), s.movements()]).toEqual([1, 0]);
  } finally { await s.close(); }
});

test('the list and the upcoming charges show the stored amounts, and TalkBack reads the whole card', async () => {
  const s = await openSubscriptions();
  try {
    const summary = await s.api.getSubscriptionSummary();
    const spoken = s.view.root.findAll(node => typeof node.props.accessibilityLabel === 'string').map(node => node.props.accessibilityLabel as string);
    expect(summary.monthlyEquivalent).toBe(44900.5);
    expect(spoken).toEqual(expect.arrayContaining(['Compromiso mensual, 44.900,50 pesos', 'Equivalente anual, 538.806 pesos', 'Netflix, 44.900,50 pesos']));
    // Its label stays «Ver Netflix», which SubscriptionInterfaceTest.kt looks for; a value would be joined to it on Android.
    expect(s.button('Ver Netflix').props.accessibilityValue).toBeUndefined();
    expect(s.button('Ver Netflix').props.accessibilityHint).toBe('44.900,50 pesos, Mensual, Activa, Próx. 11 de oct, Banco, Ocio');
    await s.tap('Próximos cobros');
    expect(s.view.root.findAll(node => node.props.accessibilityLabel === 'Compromisos del periodo, 44.900,50 pesos').length).toBeGreaterThan(0);
    expect(s.shows('Banco')).toBe(true);
  } finally { await s.close(); }
});

test('with no subscriptions, «Añadir suscripción» is blocked while the list reloads, as it is with some', async () => {
  const s = await openSubscriptions({ empty: true });
  try {
    const refresh = () => s.view.root.findAll(node => node.props.refreshControl)[0]!.props.refreshControl.props.onRefresh();
    expect(s.button('Añadir suscripción').props.disabled).toBeFalsy();
    let finish!: () => void;
    const sync = s.api.syncSubscriptions;
    jest.spyOn(s.api, 'syncSubscriptions').mockImplementation(async (...args) => {
      await new Promise<void>(resolve => { finish = resolve; });
      return sync(...args);
    });
    await act(async () => { refresh(); });
    expect(s.button('Añadir suscripción').props.disabled).toBe(true);
    await act(async () => { finish(); });
    await act(async () => { await new Promise<void>(resolve => setImmediate(() => resolve())); });
    expect(s.button('Añadir suscripción').props.disabled).toBeFalsy();
  } finally { await s.close(); }
});
