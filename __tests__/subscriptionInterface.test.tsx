import React from 'react';
import {
  ActivityIndicator, Alert, AppState, KeyboardAvoidingView, Modal, Pressable, ScrollView, StatusBar, Switch, Text, TextInput,
} from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { realSQLite } from './helpers/realSQLite';
import { SQLiteCommandFailure } from '../src/database/atomicSQLite';
import { SQLITE_SCHEMA_STATEMENTS } from '../src/database/sqliteSchema';
import { applyVersionedMigrations } from '../src/database/migrations';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';
import { getSubscriptionApi } from '../src/modules/subscriptions/services/subscriptionRuntime';
import { createWriteGuard, ScreenNavigationContext, WriteGuardContext } from '../src/shared/hooks';
import { SubscriptionsScreen } from '../src/modules/subscriptions/ui/SubscriptionsScreen';
import type { SubscriptionReminderService } from '../src/modules/subscriptions/services/SubscriptionReminderService';
import {
  createSqliteCategoryRepository,
  createSqliteSubcategoryRepository,
} from '../src/modules/categories/repositories';

jest.mock('react-native-sqlite-storage', () => ({
  enablePromise: jest.fn(),
  openDatabase: jest.fn(),
}));
jest.mock('../src/modules/subscriptions/services/subscriptionRuntime', () => ({
  getSubscriptionApi: jest.fn(),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

// Test-environment warm-up only: react-native exposes these components through lazy getters, so the first test that
// rendered SubscriptionsScreen paid for loading them (and, with a cold Jest cache, transforming them) inside its own
// 5 s timeout: 3.9-4.0 s of its 4.2-4.4 s, measured per getter on a cold cache. Reading the getters here moves that
// one-off cost into a hook with its own timeout. No render, no database, no mocks, no state.
// The list is every getter costing >= 50 ms during that first render (ScrollView ~1.4 s, Modal ~1.1 s,
// KeyboardAvoidingView ~0.6 s, ...). See docs/diagnostico-jest-transactionsScreen/correccion-ci/.
beforeAll(() => {
  const lazy = { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StatusBar, Switch, Text, TextInput };
  for (const [name, component] of Object.entries(lazy)) if (component == null) throw new Error(`react-native ${name} missing`);
}, 30_000);

async function setup(host?: React.ContextType<typeof ScreenNavigationContext>) {
  const sql = realSQLite();
  for (const statement of SQLITE_SCHEMA_STATEMENTS)
    await sql.database.executeSql(statement);
  await applyVersionedMigrations(sql.database);
  const service: SubscriptionReminderService = {
    getStatus: async () => ({ available: true, permission: 'granted' }),
    requestPermission: jest.fn(async () => ({
      available: true,
      permission: 'granted' as const,
    })),
    schedule: async () => undefined,
    cancel: async () => undefined,
    cancelAll: async () => undefined,
    ensureMaintenance: async () => undefined,
  };
  const api = createSubscriptionApi({
    repository: createSqliteSubscriptionRepository(sql.database),
    reminderService: service,
    categoryRepository: createSqliteCategoryRepository(sql.database),
    subcategoryRepository: createSqliteSubcategoryRepository(sql.database),
  });
  jest.mocked(getSubscriptionApi).mockResolvedValue(api);
  const changed = jest.fn();
  const createMovement = jest.fn();
  const guard = createWriteGuard();
  const tree = (key: string) => (
    <WriteGuardContext.Provider value={guard}><ScreenNavigationContext.Provider value={host}>
      <SubscriptionsScreen
        key={key}
        activeTheme="dark"
        onChanged={changed}
        onCreateTransaction={createMovement}
      />
    </ScreenNavigationContext.Provider></WriteGuardContext.Provider>
  );
  let renderer: ReactTestRenderer | undefined;
  await act(async () => { renderer = create(tree('first')); });
  if (!renderer) throw new Error('Renderer missing');
  const view = renderer;
  /** Leaves the screen and opens it again, as the navigator does. */
  const remount = async () => { await act(async () => view.update(tree('second'))); };
  const press = async (label: string) => {
    const button = view.root
      .findAll(node => typeof node.props.onPress === 'function')
      .find(value => value.props.accessibilityLabel === label);
    if (!button)
      throw new Error(
        `Missing button: ${label}: ${JSON.stringify(view.toJSON()).slice(
          0,
          1800,
        )}`,
      );
    await act(async () => {
      button.props.onPress();
    });
  };
  const enter = async (label: string, value: string) => {
    const input = view.root
      .findAllByType(TextInput)
      .find(field => field.props.accessibilityLabel === label);
    if (!input) throw new Error(`Missing field: ${label}`);
    await act(async () => {
      input.props.onChangeText(value);
    });
  };
  const close = () => {
    act(() => view.unmount());
    sql.native.close();
  };
  return {
    view,
    remount,
    api,
    service,
    press,
    enter,
    changed,
    close,
    sql,
    createMovement,
  };
}
beforeEach(() => {
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    value: true,
    configurable: true,
  });
  jest
    .spyOn(AppState, 'addEventListener')
    .mockReturnValue({ remove: jest.fn() });
});
afterEach(() => {
  jest.restoreAllMocks();
});

test('list, creation, filters and terminal cancellation use the real domain without new transactions', async () => {
  const f = await setup();
  try {
    await f.press('Añadir suscripción');
    await f.enter('Nombre', 'Netflix');
    await f.enter('Importe en COP', '38.900');
    await f.press('Crear suscripción');
    expect((await f.api.getSubscriptions())[0]?.amount).toBe(38900);
    expect(f.changed).toHaveBeenCalledTimes(1);
    await f.press('Pausadas (0)');
    expect(
      f.view.root.findAllByProps({ accessibilityLabel: 'Ver Netflix' }),
    ).toHaveLength(0);
    await f.press('Todas (1)');
    await f.press('Ver Netflix');
    await f.press('Pausar');
    await f.press('Confirmar pausa');
    expect((await f.api.getSubscriptions())[0]?.status).toBe('paused');
    await f.press('Reanudar');
    await f.press('Confirmar reanudación');
    await f.press('Cancelar');
    await f.press('Cancelar compromiso definitivamente');
    expect((await f.api.getSubscriptions())[0]?.status).toBe('cancelled');
    expect(
      f.view.root.findAllByProps({ accessibilityLabel: 'Editar suscripción' }),
    ).toHaveLength(0);
    expect(
      f.sql.query('SELECT COUNT(*) AS count FROM transactions').rows.item(0)
        ?.count,
    ).toBe(0);
  } finally {
    f.close();
  }
});
test('permission is requested only by explicit action and failed reminders retain saved subscription', async () => {
  const f = await setup();
  try {
    expect(f.service.requestPermission).not.toHaveBeenCalled();
    f.service.schedule = async () => {
      throw new Error('Platform unavailable');
    };
    await f.press('Añadir suscripción');
    await f.enter('Nombre', 'Netflix');
    await f.enter('Importe en COP', '100');
    await f.press('Crear suscripción');
    expect(await f.api.getSubscriptions()).toHaveLength(1);
    expect(
      f.view.root.findAllByProps({
        accessibilityLabel: 'Reintentar recordatorios',
      }).length,
    ).toBeGreaterThan(0);
    await f.press('Estado de recordatorios');
    await f.press('Solicitar permiso de notificaciones');
    expect(f.service.requestPermission).toHaveBeenCalledTimes(1);
  } finally {
    f.close();
  }
});
test('Back steps from overlay to detail to list, waits for a save and hides the bar outside the list', async () => {
  const screen: { current?: { current: { back?: () => boolean } } } = {};
  const setBarHidden = jest.fn();
  const f = await setup({ register: value => { screen.current = value; return () => undefined; }, setBarHidden });
  const back = async () => {
    let handled: boolean | undefined;
    await act(async () => { handled = screen.current?.current.back?.(); });
    return handled;
  };
  const shows = (label: string) => f.view.root.findAllByProps({ accessibilityLabel: label }).length > 0;
  try {
    expect(await back()).toBe(false);
    await f.press('Añadir suscripción');
    expect(setBarHidden).toHaveBeenLastCalledWith(true);
    await f.enter('Nombre', 'Netflix');
    await f.enter('Importe en COP', '38.900');
    let finish: () => void = () => undefined;
    const createForReal = f.api.createSubscription.bind(f.api);
    jest.spyOn(f.api, 'createSubscription').mockImplementation(async input => {
      await new Promise<void>(resolve => { finish = resolve; });
      return createForReal(input);
    });
    await f.press('Crear suscripción');
    expect(await back()).toBe(true);
    expect(shows('Nombre')).toBe(true);
    await act(async () => finish());
    expect(setBarHidden).toHaveBeenLastCalledWith(false);
    await f.press('Ver Netflix');
    await f.press('Pausar');
    expect(await back()).toBe(true);
    expect(shows('Confirmar pausa')).toBe(false);
    await f.press('Editar suscripción');
    expect(await back()).toBe(true);
    expect(shows('Pausar')).toBe(true);
    expect(await back()).toBe(true);
    expect(shows('Ver Netflix')).toBe(true);
    expect(await back()).toBe(false);
  } finally {
    f.close();
  }
});
test('Back asks before losing a changed subscription form, and not when it is untouched', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const f = await setup();
  const shows = (label: string) => f.view.root.findAllByProps({ accessibilityLabel: label }).length > 0;
  try {
    await f.press('Añadir suscripción');
    await f.press('Volver');
    expect(alert).not.toHaveBeenCalled();
    expect(shows('Nombre')).toBe(false);
    await f.press('Añadir suscripción');
    await f.enter('Nombre', 'Netflix');
    await f.press('Volver');
    expect(alert).toHaveBeenCalledTimes(1);
    expect(shows('Nombre')).toBe(true);
    await act(async () => alert.mock.lastCall![2]![1]!.onPress!());
    expect(shows('Nombre')).toBe(false);
  } finally {
    f.close();
  }
});
test('after a lost COMMIT receipt, leaving and coming back does not let the same subscription be created twice', async () => {
  // Same failure as the emulator run of stage 4.5: SQLite saved the row, but the confirmation never arrived.
  const f = await setup();
  const createForReal = f.api.createSubscription.bind(f.api);
  const creation = jest.spyOn(f.api, 'createSubscription').mockImplementation(async input => {
    await createForReal(input);
    throw new SQLiteCommandFailure({ status: 'unknown', error: new Error('lost receipt') });
  });
  const fill = async () => {
    await f.press('Añadir suscripción');
    await f.enter('Nombre', 'Netflix');
    await f.enter('Importe en COP', '38.900');
    await f.press('Crear suscripción');
  };
  try {
    await fill();
    await f.remount();
    await fill();
    expect(creation).toHaveBeenCalledTimes(1);
    expect(await f.api.getSubscriptions()).toHaveLength(1);
    expect(f.view.root.findAll(node => typeof node.props.children === 'string'
      && node.props.children.includes('cierra SmartFin por completo'))).not.toHaveLength(0);
    // On Android the form scrolls back to the focused field, so one copy must stay outside the list.
    const inList = (node: ReactTestInstance | null): boolean => !!node && ((node.type === ScrollView && !!node.props.refreshControl) || inList(node.parent));
    expect(f.view.root.findAllByType(Text).some(text => String(text.props.children).includes('cierra SmartFin por completo') && !inList(text))).toBe(true);
  } finally {
    f.close();
  }
});
test('closing the sheets of a subscription asks only when something was typed', async () => {
  const f = await setup();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const field = (label: string) => f.view.root.findAllByType(TextInput).some(input => input.props.accessibilityLabel === label);
  const back = () => act(async () => f.view.root.findAllByType(Modal).filter(modal => modal.props.visible !== false).at(-1)!.props.onRequestClose());
  const check = async (open: string[], label: string, text: string) => {
    alert.mockClear();
    for (const step of open) await f.press(step);
    await back();
    expect(alert).not.toHaveBeenCalled();
    expect(field(label)).toBe(false);
    for (const step of open) await f.press(step);
    await f.enter(label, text);
    await back();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(field(label)).toBe(true);
    await act(async () => alert.mock.lastCall![2]![1]!.onPress!());
    expect(field(label)).toBe(false);
  };
  try {
    await f.press('Añadir suscripción');
    await check(['Categoría de gasto (opcional)', 'Crear categoría'], 'Nombre de la categoría o subcategoría', 'Streaming');
    await f.enter('Nombre', 'Netflix');
    await f.enter('Importe en COP', '44900');
    await f.press('Crear suscripción');
    await f.press('Ver Netflix');
    await check(['Editar importe de este cobro'], 'Importe esperado de este cobro', '47200');
    await check(['Saltar'], 'Nota opcional', 'vacaciones');
  } finally {
    f.close();
  }
});
test('invalid forms preserve drafts and never call a financial mutation', async () => {
  const f = await setup();
  try {
    await f.press('Añadir suscripción');
    await f.enter('Nombre', 'Netflix');
    await f.enter('Importe en COP', '-5');
    await f.press('Crear suscripción');
    expect(await f.api.getSubscriptions()).toHaveLength(0);
    expect(f.changed).not.toHaveBeenCalled();
    expect(
      f.view.root
        .findAllByType(TextInput)
        .find(input => input.props.accessibilityLabel === 'Nombre')?.props
        .value,
    ).toBe('Netflix');
  } finally {
    f.close();
  }
});

test('custom daily creation navigates through 50-item history pages without losing occurrences', async () => {
  const f = await setup();
  try {
    await f.press('Añadir suscripción');
    await f.enter('Nombre', 'Servicio diario');
    await f.enter('Importe en COP', '100');
    await f.press('Periodicidad');
    await f.press('Personalizada');
    await f.enter('Cada cuántos periodos', '1');
    await f.press('Unidad');
    await f.press('Días');
    await f.press('Crear suscripción');
    const subscription = (await f.api.getSubscriptions())[0];
    if (!subscription) throw new Error('Daily subscription was not saved');
    expect(subscription.recurrence).toEqual({
      periodicity: 'custom',
      interval: 1,
      unit: 'days',
    });
    const history = jest.spyOn(f.api, 'getSubscriptionHistory');
    await f.press('Ver Servicio diario');
    expect(history).toHaveBeenLastCalledWith(subscription.id, {
      limit: 50,
      offset: 0,
    });
    await f.press('Más historial');
    expect(history).toHaveBeenLastCalledWith(subscription.id, {
      limit: 50,
      offset: 50,
    });
    await f.press('Página anterior');
    expect(history).toHaveBeenLastCalledWith(subscription.id, {
      limit: 50,
      offset: 0,
    });
    const all = await f.api.getSubscriptionHistory(subscription.id, {
      limit: 500,
    });
    expect(all).toHaveLength(91);
    expect(
      f.sql.query('SELECT COUNT(*) AS count FROM transactions').rows.item(0)
        ?.count,
    ).toBe(0);
  } finally {
    f.close();
  }
});

test('inline category creation keeps the draft and month editing changes only the selected occurrence', async () => {
  const f = await setup();
  try {
    await f.press('Añadir suscripción');
    await f.enter('Nombre', 'Netflix');
    await f.enter('Importe en COP', '44900');
    expect(
      f.view.root
        .findAllByType(TextInput)
        .find(input => input.props.accessibilityLabel === 'Importe en COP')
        ?.props.value,
    ).toBe('44.900');
    await f.press('Categoría de gasto (opcional)');
    await f.press('Crear categoría');
    await f.enter('Nombre de la categoría o subcategoría', 'Streaming');
    await f.press('Guardar categoría o subcategoría');
    await f.press('Subcategoría (opcional)');
    await f.press('Crear subcategoría');
    await f.enter('Nombre de la categoría o subcategoría', 'Video');
    await f.press('Guardar categoría o subcategoría');
    await f.press('Crear suscripción');
    const subscription = (await f.api.getSubscriptions())[0];
    if (!subscription) throw new Error('Missing subscription');
    expect(subscription).toMatchObject({ name: 'Netflix', amount: 44900 });
    expect(subscription.categoryId).toBeTruthy();
    expect(subscription.subcategoryId).toBeTruthy();
    await f.press('Ver Netflix');
    const before = await f.api.getSubscriptionHistory(subscription.id);
    await f.press('Editar importe de este cobro');
    await f.enter('Importe esperado de este cobro', '47200');
    await f.press('Guardar importe de este cobro');
    const after = await f.api.getSubscriptionHistory(subscription.id);
    expect(after.filter(item => item.expectedAmount === 47200)).toHaveLength(1);
    expect(after.filter(item => item.expectedAmount === 44900)).toHaveLength(
      before.length - 1,
    );
    expect((await f.api.getSubscriptionById(subscription.id))?.amount).toBe(
      44900,
    );
  } finally {
    f.close();
  }
});

test('registering a missing expense opens Movimientos with the occurrence and never creates or links automatically', async () => {
  const f = await setup();
  try {
    await f.press('Añadir suscripción');
    await f.enter('Nombre', 'Netflix');
    await f.enter('Importe en COP', '44900');
    await f.press('Crear suscripción');
    await f.press('Próximos cobros');
    await f.press('Vincular');
    await f.press('Registrar nuevo gasto');
    expect(f.createMovement).toHaveBeenCalledWith(
      expect.objectContaining({
        subscriptionName: 'Netflix',
        expectedAmount: 44900,
      }),
      expect.objectContaining({ name: 'Netflix' }),
    );
    expect(
      f.sql.query('SELECT COUNT(*) AS count FROM transactions').rows.item(0)
        ?.count,
    ).toBe(0);
  } finally {
    f.close();
  }
});
