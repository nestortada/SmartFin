// Stage 4.6E, PR 3 (docs/fase-4/PLAN.md): detail of a subscription and its sheets. Only the design changes: every action must
// still write once with two taps, and TalkBack must know which charge a button is about and hear each new message once.
// Real SubscriptionsScreen on real SQLite in Node with synthetic data; never Android, so TalkBack itself is not tested.
import React from 'react';
import { AccessibilityInfo, AppState, Modal, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { SQLiteCommandFailure } from '../src/database/atomicSQLite';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { createSqliteCategoryRepository, createSqliteSubcategoryRepository } from '../src/modules/categories/repositories';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { getSubscriptionApi } from '../src/modules/subscriptions/services/subscriptionRuntime';
import { SubscriptionsScreen } from '../src/modules/subscriptions/ui/SubscriptionsScreen';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';
import { createWriteGuard, WriteGuardContext } from '../src/shared/hooks';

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

const textOf = (node: ReactTestInstance) => [node.props.children].flat(9).join('');

async function open() {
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
  // Due today, 2026-10-11 in Colombia.
  await api.createSubscription({
    name: 'Netflix', amount: 44900.5, accountId: 'bank', anchorDate: '2026-10-11', billingDay: 11,
    recurrence: { periodicity: 'monthly' }, reminders: { enabled: true, offsets: [1], hour: 9, minute: 0 },
  });
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockClear() // react-native's Jest setup already mocks it, and its calls outlive restoreAllMocks
    .mockImplementation(() => undefined);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<WriteGuardContext.Provider value={createWriteGuard()}>
      <SubscriptionsScreen activeTheme="dark" onChanged={() => undefined} onCreateTransaction={() => undefined} />
    </WriteGuardContext.Provider>);
  });
  const buttons = (label: string) => view.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function');
  /** `times` taps before React renders again: the handler is the same for all of them. */
  const tap = async (label: string, times = 1) => {
    const { onPress } = buttons(label)[0]!.props;
    await act(async () => { for (let i = 0; i < times; i++) onPress(); });
  };
  return {
    announce, api, buttons, f, tap, view,
    said: (text: string) => announce.mock.calls.filter(([message]) => message === text).length,
    shown: (text: string) => view.root.findAllByType(Text).filter(node => textOf(node).includes(text)).length,
    enter: (label: string, value: string) => act(async () => {
      view.root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === label)!.props.onChangeText(value);
    }),
    movements: () => f.query('SELECT COUNT(*) AS n FROM transactions').rows.item(0)!.n,
    close: async () => { await act(async () => view.unmount()); f.native.close(); },
  };
}
type Screen = Awaited<ReturnType<typeof open>>;

/** Keeps a write running until `finish`, so what happens meanwhile can be checked. */
function hold(s: Screen, method: 'pauseSubscription' | 'updateSubscriptionOccurrenceAmount') {
  let finish!: () => void;
  const held = new Promise<void>(resolve => { finish = resolve; });
  const real = s.api[method].bind(s.api) as (...args: unknown[]) => Promise<never>;
  const spy = jest.spyOn(s.api, method).mockImplementation(async (...args: unknown[]) => { await held; return real(...args); });
  return { finish: () => act(async () => finish()), spy };
}

// Upcoming shows the next 7 days; the detail, every charge of the next 90.
test.each([
  { place: 'Próximos cobros', charges: 1 },
  { place: 'Ver Netflix', charges: 3 },
])('«Saltar» and «Vincular» say which charge they are about: $place', async ({ place, charges }) => {
  const s = await open();
  try {
    await s.tap(place);
    for (const label of ['Saltar', 'Vincular']) {
      const hints = s.buttons(label).map(button => button.props.accessibilityHint);
      expect(hints).toContain('Netflix, 11 de octubre de 2026');
      expect(new Set(hints).size).toBe(charges);
      expect(s.buttons(label)[0]!.findAllByType(Text).map(textOf)).toContain(label);
    }
  } finally { await s.close(); }
});

test.each([
  { method: 'pauseSubscription', open: ['Pausar'], confirm: 'Confirmar pausa' },
  { method: 'updateSubscriptionOccurrenceAmount', open: ['Editar importe de este cobro'], confirm: 'Guardar importe de este cobro' },
] as const)('two taps on «$confirm» write once, and the sheet cannot be closed meanwhile', async ({ method, open: steps, confirm }) => {
  const s = await open();
  try {
    await s.tap('Ver Netflix');
    for (const step of steps) await s.tap(step, 2);
    const { finish, spy } = hold(s, method);
    await s.tap(confirm, 2);
    expect(s.buttons('Cerrar')[0]!.props.disabled).toBe(true);
    await act(async () => s.view.root.findByType(Modal).props.onRequestClose());
    expect(s.buttons(confirm).length).toBeGreaterThan(0);
    await finish();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(s.buttons(confirm)).toHaveLength(0);
    expect(s.movements()).toBe(0);
    expect(s.said('Cambios guardados.')).toBe(1);
  } finally { await s.close(); }
});

test('a rejected action is said once and shown once, in its sheet; the same failure on a second try is said again', async () => {
  const s = await open();
  try {
    jest.spyOn(s.api, 'skipSubscriptionOccurrence').mockRejectedValue(new Error('fallo al saltar'));
    await s.tap('Ver Netflix');
    await s.tap('Saltar');
    await s.tap('Confirmar salto');
    expect([s.said('fallo al saltar'), s.shown('fallo al saltar')]).toEqual([1, 1]);
    await s.tap('Confirmar salto');
    expect([s.said('fallo al saltar'), s.shown('fallo al saltar')]).toEqual([2, 1]);
  } finally { await s.close(); }
});

test('a wrong amount replaces the failure of the previous try', async () => {
  const s = await open();
  try {
    jest.spyOn(s.api, 'updateSubscriptionOccurrenceAmount').mockRejectedValue(new Error('fallo del importe'));
    await s.tap('Ver Netflix');
    await s.tap('Editar importe de este cobro');
    await s.tap('Guardar importe de este cobro');
    expect(s.shown('fallo del importe')).toBe(1);
    await s.enter('Importe esperado de este cobro', '0');
    await s.tap('Guardar importe de este cobro');
    expect([s.shown('fallo del importe'), s.shown('El importe debe ser mayor que cero.')]).toEqual([0, 1]);
  } finally { await s.close(); }
});

test('the note of a skipped charge is saved trimmed', async () => {
  const s = await open();
  try {
    await s.tap('Próximos cobros');
    await s.tap('Saltar');
    await s.enter('Nota opcional', '  vacaciones ');
    await s.tap('Confirmar salto');
    expect(s.f.query("SELECT notes FROM subscription_occurrences WHERE status = 'skipped'").rows.item(0)).toEqual({ notes: 'vacaciones' });
  } finally { await s.close(); }
});

test('after a lost COMMIT receipt the sheet stays open with the reason, and a second tap does not write again', async () => {
  const s = await open();
  try {
    const pause = jest.spyOn(s.api, 'pauseSubscription')
      .mockRejectedValue(new SQLiteCommandFailure({ status: 'unknown', error: new Error('lost receipt') }));
    await s.tap('Ver Netflix');
    await s.tap('Pausar');
    await s.tap('Confirmar pausa');
    await s.tap('Confirmar pausa');
    expect(pause).toHaveBeenCalledTimes(1);
    expect(s.shown('cierra SmartFin por completo')).toBe(1);
  } finally { await s.close(); }
});

test('a notice shown in the reminders sheet and behind it is said once, and closing the sheet does not repeat it', async () => {
  const s = await open();
  const notice = 'Estado de recordatorios actualizado.';
  try {
    await s.tap('Estado de recordatorios');
    await s.tap('Reintentar programación');
    expect([s.shown(notice), s.said(notice)]).toEqual([2, 1]);
    await s.tap('Cerrar');
    expect([s.shown(notice), s.said(notice)]).toEqual([1, 1]);
  } finally { await s.close(); }
});

test('an empty period is said once, also when the same data is read again', async () => {
  const s = await open();
  const empty = 'No hay cobros próximos dentro de este periodo.';
  try {
    await s.tap('Próximos cobros');
    expect(s.said(empty)).toBe(0);
    await s.tap('Saltar');
    await s.tap('Confirmar salto');
    expect([s.shown(empty), s.said(empty)]).toEqual([1, 1]);
    const read = jest.spyOn(s.api, 'getUpcomingSubscriptionCharges');
    const { onRefresh } = s.view.root.findAll(node => node.props.refreshControl)[0]!.props.refreshControl.props;
    await act(async () => { onRefresh(); });
    expect(read).toHaveBeenCalled();
    expect([s.shown(empty), s.said(empty)]).toEqual([1, 1]);
  } finally { await s.close(); }
});

test('a subscription that is no longer there is said once, also when the list is read again', async () => {
  const s = await open();
  const gone = 'Esta suscripción ya no está disponible. Vuelve al listado para consultar los datos actuales.';
  try {
    await s.tap('Ver Netflix');
    const list = jest.spyOn(s.api, 'getSubscriptions').mockResolvedValue([]);
    const sync = s.api.syncSubscriptions;
    const refresh = async () => {
      // Held, so the screen renders while it reads: that is when the message goes away and comes back.
      let finish!: () => void;
      jest.spyOn(s.api, 'syncSubscriptions').mockImplementation(async (...args) => {
        await new Promise<void>(resolve => { finish = resolve; });
        return sync(...args);
      });
      await act(async () => { s.view.root.findAll(node => node.props.refreshControl)[0]!.props.refreshControl.props.onRefresh(); });
      expect(s.shown(gone)).toBe(0);
      await act(async () => { finish(); });
      await act(async () => { await new Promise<void>(resolve => setImmediate(() => resolve())); });
    };
    await refresh();
    expect([s.shown(gone), s.said(gone)]).toEqual([1, 1]);
    await refresh();
    expect(list).toHaveBeenCalledTimes(2);
    expect([s.shown(gone), s.said(gone)]).toEqual([1, 1]);
  } finally { await s.close(); }
});

test('the sheet to link shows the stored amounts and the difference, and TalkBack hears the whole movement', async () => {
  const s = await open();
  try {
    await s.f.save({ accountId: 'bank', amount: 47200, merchantName: 'Netflix' });
    await s.f.save({ accountId: 'bank', amount: 44900.5, merchantName: 'Netflix' });
    const before = await s.f.snapshot();
    await s.tap('Próximos cobros');
    await s.tap('Vincular');
    const movement = () => s.buttons('Seleccionar Netflix').find(button => button.props.accessibilityHint?.startsWith('47.200 pesos'))!;
    await act(async () => movement().props.onPress());
    expect(movement().props.accessibilityState).toEqual({ checked: true, disabled: false });
    // Right under the chosen movement, so the button fixed below never links a difference that was not on screen.
    let block = movement();
    while (!block.findAllByType(Text).some(text => textOf(text).startsWith('Diferencia'))) block = block.parent!;
    const inBlock = block.findAll(node => node.props.accessibilityLabel === 'Seleccionar Netflix').map(node => node.props.accessibilityHint);
    expect(new Set(inBlock).size).toBe(1);
    expect(new Set(s.buttons('Seleccionar Netflix').map(button => button.props.accessibilityHint)).size).toBe(2);
    const spoken = () => s.view.root.findAllByType(Text).map(node => node.props.accessibilityLabel).filter(Boolean);
    expect(spoken()).toEqual(expect.arrayContaining(['Esperado: 44.900,50 pesos', 'Real: 47.200 pesos', 'Diferencia: más 2.299,50 pesos']));
    await s.tap('Vincular movimiento seleccionado', 2);
    expect(s.f.query("SELECT expected_amount AS expected, actual_amount AS actual FROM subscription_occurrences WHERE status = 'paid'").rows.item(0))
      .toEqual({ expected: 44900.5, actual: 47200 });
    expect(await s.f.snapshot()).toEqual(before);
  } finally { await s.close(); }
});

test('a chosen movement can be linked only while its page is on screen', async () => {
  const s = await open();
  try {
    await s.f.save({ accountId: 'bank', amount: 44900.5, merchantName: 'Netflix' });
    const real = s.api.getSubscriptionPaymentCandidates.bind(s.api);
    // A first page of 30 copies with their own ids, one more to say that there is another page, and a second one with another movement.
    jest.spyOn(s.api, 'getSubscriptionPaymentCandidates').mockImplementation(async input => {
      const [found] = await real({ ...input, offset: 0 });
      return Array.from({ length: input.offset ? 1 : 31 }, (_, index) => ({
        ...found!, transaction: { ...found!.transaction, id: `copy-${input.offset}-${index}` },
      }));
    });
    const confirm = () => s.buttons('Vincular movimiento seleccionado')[0]!.props.disabled;
    await s.tap('Próximos cobros');
    await s.tap('Vincular');
    expect(confirm()).toBe(true);
    await s.tap('Seleccionar Netflix');
    expect(confirm()).toBe(false);
    await s.tap('Más movimientos');
    expect(confirm()).toBe(true);
    await s.tap('Anteriores');
    expect(confirm()).toBe(false);
  } finally { await s.close(); }
});

test('the page of movements goes back to the first one only when the search changes', async () => {
  const s = await open();
  // The clock of the search is moved by hand, so a slow machine cannot start it early.
  jest.useFakeTimers({ now: Date.now(), doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
  const wait = () => act(async () => { jest.advanceTimersByTime(250); });
  try {
    await s.f.save({ accountId: 'bank', amount: 44900.5, merchantName: 'Netflix' });
    const real = s.api.getSubscriptionPaymentCandidates.bind(s.api);
    const asked = jest.spyOn(s.api, 'getSubscriptionPaymentCandidates').mockImplementation(async input => {
      const [found] = await real({ ...input, query: '', suggestedOnly: false, offset: 0 });
      return Array.from({ length: 31 }, (_, index) => ({
        ...found!, transaction: { ...found!.transaction, id: `copy-${input.offset}-${index}` },
      }));
    });
    const last = () => { const { query, offset } = asked.mock.lastCall![0]; return { query, offset }; };
    const search = (text: string) => act(async () => {
      s.view.root.findAll(node => node.props.accessibilityLabel === 'Buscar movimientos' && node.props.onChangeText)[0]!.props.onChangeText(text);
    });
    await s.tap('Próximos cobros');
    await s.tap('Vincular');
    // Before the 250 ms of the search have passed since the sheet opened.
    await s.tap('Más movimientos');
    await wait();
    expect(last()).toEqual({ query: '', offset: 30 });
    // The page changes at once, and again if it was moved before the new search started.
    await search('net');
    expect(last()).toEqual({ query: '', offset: 0 });
    await s.tap('Más movimientos');
    await wait();
    expect(last()).toEqual({ query: 'net', offset: 0 });
    // Text changed and put back before the search starts: the list is another one, so it starts over too.
    await s.tap('Más movimientos');
    await search('netf');
    await search('net');
    await wait();
    expect(last()).toEqual({ query: 'net', offset: 0 });
  } finally { await s.close(); }
});

test.each([[30, false], [31, true]])('with exactly %s movements, another page is offered: %s', async (count, offered) => {
  const s = await open();
  try {
    for (let index = 0; index < count; index++) await s.f.save({ accountId: 'bank', amount: 44900.5, merchantName: 'Netflix' });
    await s.tap('Próximos cobros');
    await s.tap('Vincular');
    const shown = () => new Set(s.view.root.findAll(node => node.props.accessibilityRole === 'radio' && node.props.accessibilityLabel === 'Seleccionar Netflix' && node.props.onPress)
      .map(node => node.props.onPress)).size;
    expect([shown(), s.buttons('Más movimientos').length > 0]).toEqual([30, offered]);
    if (offered) {
      await s.tap('Más movimientos');
      expect([shown(), s.buttons('Más movimientos').length]).toEqual([1, 0]);
      // The one of the second page was also asked for by the first, which does not show it: it cannot be linked from there.
      const confirm = () => s.buttons('Vincular movimiento seleccionado')[0]!.props.disabled;
      await s.tap('Seleccionar Netflix');
      expect(confirm()).toBe(false);
      await s.tap('Anteriores');
      expect(confirm()).toBe(true);
    }
  } finally { await s.close(); }
});
