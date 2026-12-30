// Stage 4.6E, PR 4 (docs/fase-4/PLAN.md): form of a subscription, its sheets and the date picker. What it saves is pinned in
// subscriptionFormSaved46e; here, what the person sees and hears, the draft notice and that two taps write once.
// Real SubscriptionsScreen on real SQLite in Node with synthetic data; never Android, so TalkBack itself is not tested.
import React from 'react';
import { AccessibilityInfo, Alert, AppState, Dimensions, Modal, ScrollView, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { createSqliteCategoryRepository, createSqliteSubcategoryRepository } from '../src/modules/categories/repositories';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { getSubscriptionApi } from '../src/modules/subscriptions/services/subscriptionRuntime';
import { SubscriptionsScreen } from '../src/modules/subscriptions/ui/SubscriptionsScreen';
import { createSubscriptionApi, type SubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';
import { subscriptionDate } from '../src/modules/subscriptions/useCases/subscriptionPresentation';
import { createWriteGuard, WriteGuardContext } from '../src/shared/hooks';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/modules/subscriptions/services/subscriptionRuntime', () => ({ getSubscriptionApi: jest.fn() }));

jest.setTimeout(30000); // the first cold render of the screen can take over 5 s
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout', 'clearTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE); // 2026-10-11 in Colombia
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

const textOf = (node: ReactTestInstance) => [node.props.children].flat(9).join('');

async function open(account = "status = 'closed'") {
  const f = await financialIntegrityFixture({ managed: true });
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
  await api.createSubscription({
    name: 'Netflix', amount: 44900.5, accountId: 'bank', anchorDate: '2026-10-11', billingDay: 11, recurrence: { periodicity: 'monthly' },
  });
  f.native.exec(`UPDATE accounts SET ${account} WHERE id = 'bank'`);
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockClear() // react-native's Jest setup already mocks it, and its calls outlive restoreAllMocks
    .mockImplementation(() => undefined);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<WriteGuardContext.Provider value={createWriteGuard()}>
      <SubscriptionsScreen activeTheme="dark" onChanged={() => undefined} />
    </WriteGuardContext.Provider>);
  });
  const buttons = (label: string) => view.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function');
  /** `times` taps before React renders again: the handler is the same for all of them. */
  const press = async (label: string, times: number) => {
    const button = buttons(label)[0];
    if (!button) throw new Error(`Missing button: ${label}`);
    await act(async () => { for (let i = 0; i < times; i++) button.props.onPress(); });
  };
  const field = (label: string) => view.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === label);
  return {
    alert, api, buttons, field, view,
    tap: async (...labels: string[]) => { for (const label of labels) await press(label, 1); },
    tapTwice: (label: string) => press(label, 2),
    enter: (label: string, value: string) => act(async () => { field(label)!.props.onChangeText(value); }),
    hint: (label: string) => buttons(label)[0]!.props.accessibilityHint as string,
    back: () => act(async () => { view.root.findByType(Modal).props.onRequestClose(); }),
    said: (text: string) => announce.mock.calls.filter(([message]) => message === text).length,
    shown: (text: string) => view.root.findAllByType(Text).filter(node => textOf(node).includes(text)).length,
    count: (table: string) => f.query(`SELECT COUNT(*) AS n FROM ${table}`).rows.item(0)!.n as number,
    close: async () => { await act(async () => view.unmount()); f.native.close(); },
  };
}

test('with the account closed, the form names it, warns and offers only the open ones', async () => {
  const s = await open();
  try {
    await s.tap('Ver Netflix', 'Editar suscripción');
    expect(s.hint('Cuenta (opcional)')).toBe('Banco. Está cerrada. Se conserva mientras no elijas otra.');
    expect([s.shown('Banco'), s.shown('Está cerrada.')]).toEqual([1, 1]);
    await s.tap('Cuenta (opcional)');
    const offered = s.view.root.findByType(Modal).findAll(node => node.props.accessibilityRole === 'radio' && typeof node.props.onPress === 'function');
    expect([...new Set(offered.map(node => node.props.accessibilityLabel))]).toEqual(['Sin cuenta asignada', 'Destino', 'Visa']);
    expect(offered.filter(node => node.props.accessibilityState?.checked)).toEqual([]);
    await s.tap('Destino');
    expect([s.hint('Cuenta (opcional)'), s.shown('Está cerrada.')]).toEqual(['Destino', 0]);
  } finally { await s.close(); }
});

test.each([
  { method: 'createSubscription', table: 'recurring_subscriptions', steps: [], confirm: 'Crear suscripción' },
  { method: 'createSubscriptionCategory', table: 'categories', steps: ['Categoría de gasto (opcional)', 'Crear categoría'], confirm: 'Guardar categoría o subcategoría' },
  { method: 'createSubscriptionSubcategory', table: 'subcategories', steps: ['Subcategoría (opcional)', 'Crear subcategoría'], confirm: 'Guardar categoría o subcategoría' },
] as const)('two taps write once and nothing can be changed or closed meanwhile: $method', async ({ method, table, steps, confirm }) => {
  const s = await open();
  try {
    await s.tap('Añadir suscripción');
    await s.enter('Nombre', 'Luz');
    await s.enter('Importe en COP', '1500,75');
    if (method === 'createSubscriptionSubcategory') {
      await s.tap('Categoría de gasto (opcional)', 'Crear categoría');
      await s.enter('Nombre de la categoría o subcategoría', 'Hogar');
      await s.tap('Guardar categoría o subcategoría');
    }
    await s.tap(...steps);
    if (steps.length) await s.enter('Nombre de la categoría o subcategoría', 'Servicios');
    const before = s.count(table);
    let finish!: () => void;
    const held = new Promise<void>(resolve => { finish = resolve; });
    const real = s.api[method].bind(s.api) as (...args: unknown[]) => Promise<never>;
    const write = jest.spyOn(s.api as SubscriptionApi, method).mockImplementation(async (...args: unknown[]) => { await held; return real(...args); });
    await s.tapTwice(confirm);
    expect(s.field('Nombre')!.props.editable).toBe(false);
    expect(s.buttons('Periodicidad')[0]!.props.disabled).toBe(true);
    if (steps.length) {
      expect(s.buttons('Cerrar')[0]!.props.disabled).toBe(true);
      await s.back();
      expect(s.alert).not.toHaveBeenCalled();
      expect(s.field('Nombre de la categoría o subcategoría')!.props.editable).toBe(false);
    }
    await act(async () => { finish(); });
    expect(write).toHaveBeenCalledTimes(1);
    expect(s.count(table)).toBe(before + 1);
    if (steps.length) {
      // The new one is chosen, and what was typed before is still there.
      expect(s.hint(steps[0])).toBe('Servicios');
      expect(s.field('Nombre')!.props.value).toBe('Luz');
    }
  } finally { await s.close(); }
});

test.each([
  ["status = 'inactive'", 'Está inactiva. Se conserva mientras no elijas otra.'],
  ["type = 'loan'", 'Ya no se puede elegir para una suscripción.'],
])('an account with %s is named with its own warning and kept on saving', async (change, warning) => {
  const s = await open(change);
  try {
    await s.tap('Ver Netflix', 'Editar suscripción');
    expect(s.hint('Cuenta (opcional)')).toBe(`Banco. ${warning}`);
    await s.tap('Guardar cambios');
    expect((await s.api.getSubscriptions())[0]!.accountId).toBe('bank');
  } finally { await s.close(); }
});

test('leaving asks after a change of text, account, date or reminders, and not after only looking at the sheets', async () => {
  const s = await open();
  const changes: (() => Promise<unknown>)[] = [
    () => s.tap('Cuenta (opcional)', 'Destino'),
    () => s.tap('Fecha contractual de anclaje', '20 de octubre de 2026'),
    () => s.tap('5 días antes'),
    () => s.enter('Nombre', 'Luz'),
  ];
  try {
    for (const change of changes) {
      s.alert.mockClear();
      await s.tap('Ver Netflix', 'Editar suscripción');
      await s.tap('Cuenta (opcional)', 'Cerrar', 'Fecha contractual de anclaje', 'Usar fecha', 'Volver');
      expect(s.alert).not.toHaveBeenCalled();
      await s.tap('Editar suscripción');
      await change();
      await s.tap('Volver');
      expect(s.alert).toHaveBeenCalledTimes(1);
      expect(s.field('Nombre')).toBeDefined();
      await act(async () => s.alert.mock.lastCall![2]![1]!.onPress!());
      await s.tap('Volver');
    }
    expect((await s.api.getSubscriptions())[0]).toMatchObject({ accountId: 'bank', anchorDate: '2026-10-11', reminders: { offsets: [3, 1, 0] } });
  } finally { await s.close(); }
});

test('a mistake is shown once, next to where it is, and said on every try', async () => {
  const s = await open();
  const name = 'El nombre es obligatorio.';
  const category = 'Selecciona primero una categoría de gasto.';
  try {
    await s.tap('Añadir suscripción', 'Crear suscripción', 'Crear suscripción');
    expect([s.shown(name), s.said(name)]).toEqual([1, 2]);
    await s.tap('Subcategoría (opcional)', 'Crear subcategoría');
    expect([s.shown(name), s.shown(category), s.said(category)]).toEqual([0, 1, 1]);
    expect(s.hint('Subcategoría (opcional)')).toBe(`Sin subcategoría. ${category}`);
    await s.tap('Categoría de gasto (opcional)', 'Crear categoría');
    await s.enter('Nombre de la categoría o subcategoría', 'Hogar');
    await s.tap('Guardar categoría o subcategoría');
    expect(s.shown(category)).toBe(0);
    const decimals = 'Usa máximo 2 decimales; no escribas los puntos de miles';
    await s.enter('Nombre', 'Luz');
    await s.enter('Importe en COP', '1,234');
    const typed = s.said(decimals);
    await s.tap('Crear suscripción');
    expect([s.shown(decimals), s.said(decimals)]).toEqual([1, typed + 1]);
  } finally { await s.close(); }
});

test('a category that could not be saved says why in its sheet and keeps the name', async () => {
  const s = await open();
  try {
    jest.spyOn(s.api, 'createSubscriptionCategory').mockRejectedValue(new Error('fallo al crear'));
    await s.tap('Añadir suscripción', 'Categoría de gasto (opcional)', 'Crear categoría');
    await s.enter('Nombre de la categoría o subcategoría', 'Hogar');
    await s.tap('Guardar categoría o subcategoría');
    expect([s.shown('fallo al crear'), s.said('fallo al crear')]).toEqual([1, 1]);
    expect(s.field('Nombre de la categoría o subcategoría')!.props.value).toBe('Hogar');
  } finally { await s.close(); }
});

test('the calendar opens on the month of the date, moves by months and says each day in words', async () => {
  const s = await open();
  const label = 'Fecha contractual de anclaje';
  try {
    await s.tap('Añadir suscripción', label);
    const days = () => s.view.root.findByType(Modal).findAll(node => typeof node.props.onPress === 'function' && / de 20\d\d$/.test(node.props.accessibilityLabel));
    expect(s.shown('octubre de 2026')).toBeGreaterThan(0);
    expect(days().filter(day => day.props.accessibilityState?.selected).map(day => day.props.accessibilityLabel)).toContain('11 de octubre de 2026');
    await s.tap('Mes anterior', 'Mes siguiente', 'Mes siguiente', 'Mes siguiente', '31 de diciembre de 2026');
    expect([s.hint(label), s.field('Día contractual (1–31)')!.props.value]).toEqual(['31 de diciembre de 2026', '31']);
    // An unfinished date is kept to correct it, and the calendar still offers real days.
    await s.tap(label);
    await s.enter('Fecha YYYY-MM-DD', '2026-1');
    await s.tap('Usar fecha');
    expect(s.hint(label)).toBe('2026-1');
    await s.tap(label, '31 de octubre de 2026');
    expect(s.hint(label)).toBe('31 de octubre de 2026');
  } finally { await s.close(); }
});

test('«Editar importe de este cobro» says which charge it changes', async () => {
  const s = await open();
  try {
    await s.tap('Ver Netflix');
    const hints = new Set(s.buttons('Editar importe de este cobro').map(button => button.props.accessibilityHint));
    expect([...hints].sort()).toEqual(['Netflix, 11 de diciembre de 2026', 'Netflix, 11 de noviembre de 2026', 'Netflix, 11 de octubre de 2026']);
  } finally { await s.close(); }
});

test.each(['Desde', 'Hasta (incluido)'])('typing a date of the custom range in «%s» keeps the screen, explains the error and recovers', async label => {
  const s = await open();
  const invalid = 'Fecha civil inválida. Usa YYYY-MM-DD.';
  const typed = label === 'Desde' ? '2026-10-10' : '2026-10-20';
  try {
    await s.tap('Próximos cobros', 'Personalizado', label);
    await s.enter('Fecha YYYY-MM-DD', typed.slice(0, -1));
    expect([s.field('Fecha YYYY-MM-DD')!.props.value, s.shown(invalid)]).toEqual([typed.slice(0, -1), 1]);
    await s.enter('Fecha YYYY-MM-DD', typed);
    expect([s.shown(invalid), s.shown(label === 'Desde' ? `${subscriptionDate(typed)} a ` : ` a ${subscriptionDate(typed)}`)]).toEqual([0, 1]);
  } finally { await s.close(); }
});

test('the date proposes the billing day only when it is complete, and never changes one chosen by hand or saved', async () => {
  const s = await open();
  const label = 'Fecha contractual de anclaje';
  const day = () => s.field('Día contractual (1–31)')!.props.value;
  const type = async (date: string) => { await s.tap(label); await s.enter('Fecha YYYY-MM-DD', date); await s.tap('Usar fecha'); return day(); };
  try {
    await s.tap('Añadir suscripción');
    expect([day(), await type('2026-1'), await type('2026-02-30'), await type('2026-12-05')]).toEqual(['11', '11', '11', '5']);
    await s.enter('Día contractual (1–31)', '28');
    expect(await type('2026-12-07')).toBe('28');
    await s.enter('Día contractual (1–31)', '');
    expect(await type('2026-12-08')).toBe('8'); // emptied, there is none chosen
    await s.tap('Volver');
    await act(async () => s.alert.mock.lastCall![2]![1]!.onPress!());
    await s.tap('Ver Netflix', 'Editar suscripción');
    expect(await type('2026-10-20')).toBe('11');
    await s.tap('Guardar cambios');
    expect((await s.api.getSubscriptions())[0]).toMatchObject({ anchorDate: '2026-10-20', billingDay: 11 });
  } finally { await s.close(); }
});

test('an unfinished date of the custom range is explained in its sheet, said once and not searched', async () => {
  const s = await open();
  const invalid = 'Fecha civil inválida. Usa YYYY-MM-DD.';
  try {
    await s.tap('Próximos cobros', 'Personalizado', 'Desde');
    const asked = jest.spyOn(s.api, 'getUpcomingSubscriptionCharges');
    for (const typed of ['2026-10-1', '2026-10-', '2026-10']) await s.enter('Fecha YYYY-MM-DD', typed);
    const sheet = s.view.root.findByType(Modal);
    expect(sheet.findAllByType(Text).filter(node => textOf(node) === invalid)).toHaveLength(1);
    expect([s.shown(invalid), s.said(invalid), asked.mock.calls.length]).toEqual([1, 1, 0]);
    await s.tap('Usar fecha');
    expect([s.shown(invalid), s.hint('Desde')]).toEqual([1, `2026-10. ${invalid}`]); // now under the field
    await s.tap('Próximos 30 días', 'Personalizado');
    expect([s.shown(invalid), s.hint('Desde')]).toEqual([0, '11 de octubre de 2026']);
  } finally { await s.close(); }
});

test.each([[1, false], [2, true]])('with text at %s, the button of a new category scrolls with its field: %s', async (fontScale, scrolls) => {
  const window = Dimensions.get('window');
  Dimensions.set({ window: { ...window, fontScale } });
  const s = await open();
  try {
    await s.tap('Añadir suscripción', 'Categoría de gasto (opcional)', 'Crear categoría');
    const label = 'Guardar categoría o subcategoría';
    const scroll = s.view.root.findByType(Modal).findByType(ScrollView);
    expect(scroll.findAll(node => node.props.accessibilityLabel === label).length > 0).toBe(scrolls);
    await s.enter('Nombre de la categoría o subcategoría', 'Hogar');
    await s.tap(label);
    expect(s.hint('Categoría de gasto (opcional)')).toBe('Hogar');
  } finally { await s.close(); Dimensions.set({ window }); }
});
