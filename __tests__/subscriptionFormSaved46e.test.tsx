// Stage 4.6E, PR 4 (docs/fase-4/PLAN.md): what the form of a subscription saves. Written and run first against the old form
// (72fa6332): the same file passing before and after the redesign is the proof that nothing saved has changed.
// It only uses labels that both forms share. Real SubscriptionsScreen on real SQLite in Node with synthetic data; never Android.
import React from 'react';
import { AppState, Switch, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { createSqliteCategoryRepository, createSqliteSubcategoryRepository } from '../src/modules/categories/repositories';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { getSubscriptionApi } from '../src/modules/subscriptions/services/subscriptionRuntime';
import type { SubscriptionInput } from '../src/modules/subscriptions/types';
import { SubscriptionsScreen } from '../src/modules/subscriptions/ui/SubscriptionsScreen';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/modules/subscriptions/services/subscriptionRuntime', () => ({ getSubscriptionApi: jest.fn() }));

jest.setTimeout(30000); // the first cold render of the screen can take over 5 s
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout', 'clearTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

const NOW = FINANCIAL_TEST_DATE.toISOString(); // 2026-10-11 in Colombia
const LATER = '2026-10-11T13:00:00.000Z';

async function open(existing?: SubscriptionInput, prepare?: (exec: (sql: string) => void) => void) {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','other','#ffffff');
    INSERT INTO subcategories (id,category_id,name,is_active,created_at,updated_at) VALUES ('video','fun','Video',1,'2026-01-01','2026-01-01');`);
  const schedule = jest.fn(async (_reminder: { id: string; fireAt: string }) => undefined);
  const cancel = jest.fn(async (_id: string) => undefined);
  let id = 0;
  const api = createSubscriptionApi({
    createId: () => `sub-${++id}`,
    repository: createSqliteSubscriptionRepository(f.database),
    reminderService: {
      getStatus: async () => ({ available: true, permission: 'granted' }),
      requestPermission: async () => ({ available: true, permission: 'granted' }),
      schedule, cancel, cancelAll: async () => undefined, ensureMaintenance: async () => undefined,
    },
    categoryRepository: createSqliteCategoryRepository(f.database),
    subcategoryRepository: createSqliteSubcategoryRepository(f.database),
  });
  jest.mocked(getSubscriptionApi).mockResolvedValue(api);
  if (existing) await api.createSubscription(existing);
  prepare?.(sql => f.native.exec(sql));
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<SubscriptionsScreen activeTheme="dark" onChanged={() => undefined} />); });
  const tap = async (...labels: string[]) => {
    for (const label of labels) {
      const button = view.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];
      if (!button) throw new Error(`Missing button: ${label}`);
      await act(async () => { button.props.onPress(); });
    }
  };
  const rows = (sql: string) => f.query(sql).rows.raw() as Record<string, unknown>[];
  return {
    api, cancel, rows, schedule, tap,
    enter: async (label: string, value: string) => {
      const field = view.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === label);
      if (!field) throw new Error(`Missing field: ${label}`);
      await act(async () => { field.props.onChangeText(value); });
    },
    reminders: (on: boolean) => act(async () => { view.root.findByType(Switch).props.onValueChange(on); }),
    saved: () => ({
      subscriptions: rows('SELECT * FROM recurring_subscriptions ORDER BY id'),
      charges: rows('SELECT * FROM subscription_occurrences ORDER BY expected_date, id'),
      reminders: rows('SELECT * FROM subscription_reminders ORDER BY fire_at, id'),
      cashFlow: rows('SELECT * FROM cash_flow_events ORDER BY id'),
      alerts: rows('SELECT * FROM smart_alerts ORDER BY id'),
      accounts: rows('SELECT * FROM accounts ORDER BY id'),
      movements: rows('SELECT * FROM transactions'),
    }),
    close: async () => { await act(async () => view.unmount()); f.native.close(); },
  };
}
type Screen = Awaited<ReturnType<typeof open>>;

const charges = (s: Screen, status = 'pending') =>
  s.rows(`SELECT expected_date AS date, expected_amount AS amount, account_id AS account FROM subscription_occurrences WHERE status = '${status}' ORDER BY expected_date`);
const fireTimes = (s: Screen) => s.rows("SELECT fire_at AS at FROM subscription_reminders WHERE desired = 'scheduled' ORDER BY fire_at").map(row => row.at);

const DAY_31: SubscriptionInput = {
  name: 'Netflix', merchantName: 'NETFLIX.COM', amount: 44900.5, accountId: 'bank', categoryId: 'fun', subcategoryId: 'video',
  anchorDate: '2026-10-31', billingDay: 31, recurrence: { periodicity: 'monthly' },
  reminders: { enabled: true, offsets: [5, 0], hour: 7, minute: 30 },
};
const EVERY_TWO_WEEKS: SubscriptionInput = {
  name: 'Aseo', amount: 80000, anchorDate: '2026-10-12', billingDay: 12,
  recurrence: { periodicity: 'custom', interval: 2, unit: 'weeks' }, reminders: { enabled: false, offsets: [3, 1, 0], hour: 9, minute: 0 },
};

test('creating with every field: day 31, cents, subcategory and reminders', async () => {
  const s = await open();
  try {
    await s.tap('Añadir suscripción');
    await s.enter('Nombre', '  Netflix ');
    await s.enter('Comercio (opcional)', ' NETFLIX.COM ');
    await s.enter('Importe en COP', '44900,5');
    await s.tap('Cuenta (opcional)', 'Banco', 'Categoría de gasto (opcional)', 'Ocio', 'Subcategoría (opcional)', 'Video');
    await s.tap('Fecha contractual de anclaje');
    await s.enter('Fecha YYYY-MM-DD', '2026-10-31');
    await s.tap('Usar fecha', '3 días antes', '1 día antes', '5 días antes');
    await s.enter('Hora local (HH:mm)', '07:30');
    await s.tap('Crear suscripción');
    expect(s.saved()).toMatchSnapshot();
    expect(await s.api.getSubscriptions()).toEqual([expect.objectContaining({ ...DAY_31, currency: 'COP', status: 'active' })]);
    // The last day of shorter months, and 31 again after them.
    expect(charges(s)).toEqual(['2026-10-31', '2026-11-30', '2026-12-31'].map(date => ({ date, amount: 44900.5, account: 'bank' })));
    expect(s.saved().movements).toEqual([]);
  } finally { await s.close(); }
});

test('creating a custom recurrence without references or reminders', async () => {
  const s = await open();
  try {
    await s.tap('Añadir suscripción');
    await s.enter('Nombre', 'Aseo');
    await s.enter('Importe en COP', '80.000');
    await s.tap('Periodicidad', 'Personalizada');
    await s.enter('Cada cuántos periodos', '2');
    await s.tap('Unidad', 'Semanas', 'Fecha contractual de anclaje');
    await s.enter('Fecha YYYY-MM-DD', '2026-10-12');
    await s.tap('Usar fecha');
    await s.reminders(false);
    await s.tap('Crear suscripción');
    expect(s.saved()).toMatchSnapshot();
    expect(await s.api.getSubscriptions()).toEqual([expect.objectContaining({ ...EVERY_TWO_WEEKS, currency: 'COP', status: 'active' })]);
    expect(charges(s).slice(0, 3).map(row => row.date)).toEqual(['2026-10-12', '2026-10-26', '2026-11-09']);
    expect(fireTimes(s)).toEqual([]);
  } finally { await s.close(); }
});

test('creating with only the required fields keeps every default', async () => {
  const s = await open();
  try {
    await s.tap('Añadir suscripción');
    await s.enter('Nombre', 'Luz');
    await s.enter('Importe en COP', '1500,75');
    await s.tap('Crear suscripción');
    expect(s.saved()).toMatchSnapshot();
  } finally { await s.close(); }
});

test('editing every field saves each of them and reschedules only the charges after today', async () => {
  const s = await open({ ...DAY_31, anchorDate: '2026-10-11', billingDay: 11 });
  try {
    jest.setSystemTime(new Date(LATER));
    await s.tap('Ver Netflix', 'Editar suscripción');
    await s.enter('Nombre', 'Aseo');
    await s.enter('Comercio (opcional)', '');
    await s.enter('Importe en COP', '80000');
    await s.tap('Cuenta (opcional)', 'Destino', 'Subcategoría (opcional)', 'Sin subcategoría', 'Categoría de gasto (opcional)', 'Sin categoría');
    await s.tap('Periodicidad', 'Personalizada');
    await s.enter('Cada cuántos periodos', '1');
    await s.enter('Día contractual (1–31)', '31');
    await s.tap('Mismo día', '3 días antes');
    await s.enter('Hora local (HH:mm)', '20:15');
    await s.tap('Guardar cambios');
    expect(s.saved()).toMatchSnapshot();
    expect(await s.api.getSubscriptions()).toEqual([expect.objectContaining({
      name: 'Aseo', merchantName: undefined, amount: 80000, accountId: 'target', categoryId: undefined, subcategoryId: undefined,
      recurrence: { periodicity: 'custom', interval: 1, unit: 'months' }, anchorDate: '2026-10-11', billingDay: 31,
      reminders: { enabled: true, offsets: [5, 3], hour: 20, minute: 15 }, createdAt: NOW, updatedAt: LATER,
    })]);
    // PR 5a, decision 1: the one of today only changes account, not its amount or date.
    expect(charges(s).slice(0, 2)).toEqual([
      { date: '2026-10-11', amount: 44900.5, account: 'target' }, { date: '2026-10-31', amount: 80000, account: 'target' },
    ]);
    expect(charges(s, 'skipped').map(row => row.date)).toEqual(['2026-11-11', '2026-12-11']);
  } finally { await s.close(); }
});

test.each([
  { name: 'day 31, cents, subcategory and reminders', input: DAY_31 },
  { name: 'custom recurrence without reminders', input: EVERY_TWO_WEEKS },
  { name: 'contract day other than the one of its date', input: { ...DAY_31, anchorDate: '2026-10-15', billingDay: 31 } },
  { name: 'reminder that the form does not offer', input: { ...DAY_31, reminders: { enabled: true, offsets: [30, 2], hour: 0, minute: 5 } } },
  { name: 'closed account', input: DAY_31, sql: "UPDATE accounts SET status = 'closed' WHERE id = 'bank'" },
  { name: 'paused', input: DAY_31, pause: true },
])('opening and saving without a change writes nothing: $name', async ({ input, sql, pause }) => {
  const s = await open(input, exec => { if (sql) exec(sql); });
  try {
    if (pause) await s.tap(`Ver ${input.name}`, 'Pausar', 'Confirmar pausa', 'Volver');
    // Once more an hour later: what reading alone writes is not the form's doing.
    jest.setSystemTime(new Date(LATER));
    s.schedule.mockClear();
    await s.api.syncSubscriptions();
    const alarms = () => [...new Map(s.schedule.mock.calls.map(([reminder]) => [reminder.id, reminder.fireAt]))];
    const [before, planned] = [s.saved(), alarms()];
    s.schedule.mockClear();
    s.cancel.mockClear();
    await s.tap(`Ver ${input.name}`, 'Editar suscripción', 'Guardar cambios');
    expect(s.saved()).toEqual(before);
    // The phone gets again the same alarms at the same times, and none is cancelled.
    expect(alarms()).toEqual(planned);
    expect(planned).toHaveLength(before.reminders.filter(row => row.desired === 'scheduled').length);
    expect(s.cancel).not.toHaveBeenCalled();
  } finally { await s.close(); }
});

test('with the account closed, changing only the name keeps the account, the charges and their dates', async () => {
  const s = await open(DAY_31, exec => exec("UPDATE accounts SET status = 'closed' WHERE id = 'bank'"));
  try {
    const before = charges(s);
    await s.tap('Ver Netflix', 'Editar suscripción');
    await s.enter('Nombre', 'Netflix casa');
    await s.tap('Guardar cambios');
    expect(await s.api.getSubscriptions()).toEqual([expect.objectContaining({ ...DAY_31, name: 'Netflix casa' })]);
    expect(charges(s)).toEqual(before);
  } finally { await s.close(); }
});
