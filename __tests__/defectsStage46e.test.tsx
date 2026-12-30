// Stage 4.6E, PR 1 (docs/fase-4/PLAN.md): defects of Suscripciones, Categorías, Asistente and Ajustes that change no rule and no
// saved value. Real screens on real SQLite in Node with synthetic data; fake global fetch and fake Keystore, never Android.
import React from 'react';
import { Alert, AppState, Modal, ScrollView, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';
import { CategoriesScreen } from '../src/modules/categories';
import { createSqliteCategoryRepository, createSqliteSubcategoryRepository } from '../src/modules/categories/repositories';
import { AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository, DEFAULT_SETTINGS } from '../src/modules/settings';
import { createSettingsTaskRunner } from '../src/modules/settings/services/settingsTaskOwner';
import { SecuritySection } from '../src/modules/settings/ui/components/SecuritySection';
import { SettingsScreen } from '../src/modules/settings/ui/SettingsScreen';
import { createSqliteSubscriptionRepository } from '../src/modules/subscriptions/repositories/sqliteSubscriptionRepository';
import { getSubscriptionApi } from '../src/modules/subscriptions/services/subscriptionRuntime';
import { SubscriptionsScreen } from '../src/modules/subscriptions/ui/SubscriptionsScreen';
import { createSubscriptionApi } from '../src/modules/subscriptions/useCases/createSubscriptionApi';
import { useAiAssistantController } from '../src/modules/transactions/hooks/useAiAssistantController';
import { createSqliteAiDraftRepository } from '../src/modules/transactions/repositories/sqliteAiDraftRepository';
import { createWriteGuard, WriteGuardContext } from '../src/shared/hooks';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/modules/subscriptions/services/subscriptionRuntime', () => ({ getSubscriptionApi: jest.fn() }));

jest.setTimeout(30000); // the first cold render of a screen can take over 5 s
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

const textOf = (node: ReactTestInstance) => [node.props.children].flat(9).join('');
const texts = (root: ReactTestInstance, part: string) => root.findAllByType(Text).filter(node => textOf(node).includes(part));
/** A number keeps a failure readable: printing a node prints its whole tree. */
const count = (root: ReactTestInstance, part: string) => texts(root, part).length;
const isInside = (node: ReactTestInstance | null, type: React.ElementType): boolean => !!node && (node.type === type || isInside(node.parent, type));
const labelled = (root: ReactTestInstance, label: string) => root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function');
const press = async (root: ReactTestInstance, label: string) => act(async () => { labelled(root, label)[0]!.props.onPress(); });
const pressText = async (root: ReactTestInstance, label: string) => {
  let node = root.findAllByType(Text).find(item => textOf(item) === label)!;
  while (!node.props.onPress) node = node.parent!;
  await act(async () => { node.props.onPress(); });
};
const enter = async (root: ReactTestInstance, label: string, value: string) =>
  act(async () => { root.findAllByType(TextInput).find(input => input.props.accessibilityLabel === label)!.props.onChangeText(value); });

describe('Suscripciones', () => {
  async function open(prepare?: (f: Awaited<ReturnType<typeof financialIntegrityFixture>>) => void) {
    const f = await financialIntegrityFixture({ managed: true });
    prepare?.(f);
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
    let view!: ReactTestRenderer;
    const mount = () => act(async () => {
      view = create(<WriteGuardContext.Provider value={createWriteGuard()}>
        <SubscriptionsScreen activeTheme="dark" onChanged={() => undefined} />
      </WriteGuardContext.Provider>);
    });
    return { api, f, mount, root: () => view.root, close: async () => { await act(async () => view.unmount()); f.native.close(); } };
  }
  const fill = async (root: ReactTestInstance) => {
    await press(root, 'Añadir suscripción');
    await enter(root, 'Nombre', 'Netflix');
    await enter(root, 'Importe en COP', '44900');
  };

  test('with no subscriptions it does not say that the reminders are off', async () => {
    const s = await open();
    await s.mount();
    try {
      expect(count(s.root(), 'Añade tu primera suscripción')).toBe(1);
      expect(count(s.root(), 'Los recordatorios están desactivados')).toBe(0);
    } finally { await s.close(); }
  });

  test('a failed save shows its error once, without a «Reintentar» that would not save, and leaving the form drops it', async () => {
    const s = await open();
    jest.spyOn(s.api, 'createSubscription').mockRejectedValue(new Error('fallo al guardar'));
    await s.mount();
    try {
      await fill(s.root());
      await press(s.root(), 'Crear suscripción');
      expect(count(s.root(), 'fallo al guardar')).toBe(1);
      expect(labelled(s.root(), 'Reintentar')).toHaveLength(0);
      // A mistake found by the form replaces the previous error instead of adding a second one.
      await enter(s.root(), 'Importe en COP', '0');
      await press(s.root(), 'Crear suscripción');
      expect(count(s.root(), 'fallo al guardar')).toBe(0);
      await enter(s.root(), 'Importe en COP', '44900');
      await press(s.root(), 'Crear suscripción');
      expect(count(s.root(), 'fallo al guardar')).toBe(1);
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      await press(s.root(), 'Volver');
      await act(async () => alert.mock.lastCall![2]![1]!.onPress!());
      expect(count(s.root(), 'fallo al guardar')).toBe(0);
    } finally { await s.close(); }
  });

  test('a failed load shows its error once and «Reintentar» loads again', async () => {
    const s = await open();
    const sync = jest.spyOn(s.api, 'syncSubscriptions').mockRejectedValueOnce(new Error('fallo al cargar'));
    await s.mount();
    try {
      expect(count(s.root(), 'fallo al cargar')).toBe(1);
      await press(s.root(), 'Reintentar');
      expect(sync).toHaveBeenCalledTimes(2);
      expect(count(s.root(), 'fallo al cargar')).toBe(0);
      expect(count(s.root(), 'Añade tu primera suscripción')).toBe(1);
    } finally { await s.close(); }
  });

  test('the error of a sheet is shown once, in the sheet, and does not reach the next one', async () => {
    const s = await open();
    await s.mount();
    try {
      await fill(s.root());
      await press(s.root(), 'Categoría de gasto (opcional)');
      await press(s.root(), 'Crear categoría');
      jest.spyOn(s.api, 'createSubscriptionCategory').mockRejectedValue(new Error('fallo de categoría'));
      await enter(s.root(), 'Nombre de la categoría o subcategoría', 'Streaming');
      await press(s.root(), 'Guardar categoría o subcategoría');
      const shown = texts(s.root(), 'fallo de categoría');
      expect(shown.length).toBe(1);
      expect(isInside(shown[0]!, Modal)).toBe(true);
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      await act(async () => s.root().findAllByType(Modal).at(-1)!.props.onRequestClose());
      await act(async () => alert.mock.lastCall![2]![1]!.onPress!());
      expect(count(s.root(), 'fallo de categoría')).toBe(0);
      jest.mocked(s.api.createSubscriptionCategory).mockRestore();
      await press(s.root(), 'Categoría de gasto (opcional)');
      await press(s.root(), 'Crear categoría');
      await enter(s.root(), 'Nombre de la categoría o subcategoría', 'Streaming');
      await press(s.root(), 'Guardar categoría o subcategoría');
      await press(s.root(), 'Crear suscripción');
      await press(s.root(), 'Ver Netflix');
      jest.spyOn(s.api, 'updateSubscriptionOccurrenceAmount').mockRejectedValue(new Error('fallo del importe'));
      await press(s.root(), 'Editar importe de este cobro');
      await press(s.root(), 'Guardar importe de este cobro');
      const inSheet = texts(s.root(), 'fallo del importe');
      expect(inSheet.length).toBe(1);
      expect(isInside(inSheet[0]!, Modal)).toBe(true);
      await act(async () => s.root().findAllByType(Modal).at(-1)!.props.onRequestClose());
      expect(count(s.root(), 'fallo del importe')).toBe(0);
      await press(s.root(), 'Pausar');
      expect(count(s.root(), 'fallo del importe')).toBe(0);
    } finally { await s.close(); }
  });

  test('it shows no internal ID, and one day before is singular', async () => {
    const s = await open(f => f.native.exec(`INSERT INTO recurring_subscriptions (id,name,amount,currency,periodicity,status,created_at,updated_at)
      VALUES ('internal-bad-id','Herencia',12,'USD','unrecognized','active','2026-01-01','2026-01-01')`));
    const created = await s.api.createSubscription({
      name: 'Netflix', amount: 44900, accountId: 'bank', anchorDate: '2026-10-31', billingDay: 31,
      recurrence: { periodicity: 'monthly' }, reminders: { enabled: true, offsets: [3, 1, 0], hour: 9, minute: 0 },
    });
    const { transaction } = await s.f.save({ accountId: 'bank', amount: 44900, merchantName: 'Netflix' });
    const charge = (await s.api.getSubscriptionHistory(created.value.id)).find(item => item.status === 'pending' || item.status === 'overdue')!;
    await s.api.confirmSubscriptionPayment({ occurrenceId: charge.id, transactionId: transaction.id });
    await s.mount();
    try {
      expect(count(s.root(), 'necesita revisión')).toBe(1);
      expect(count(s.root(), 'internal-bad-id')).toBe(0);
      await press(s.root(), 'Ver Netflix');
      expect(count(s.root(), '3 días antes · 1 día antes · Mismo día')).toBe(1);
      const movement = s.root().findAll(node => String(node.props.accessibilityLabel).startsWith('Ver movimiento') && typeof node.props.onPress === 'function')[0]!;
      await act(async () => movement.props.onPress());
      expect(count(s.root(), 'Este movimiento ya está registrado')).toBe(1);
      expect(count(s.root(), transaction.id)).toBe(0);
    } finally { await s.close(); }
  });
});

describe('Categorías', () => {
  async function open() {
    const f = await financialIntegrityFixture({ managed: true });
    f.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fun','Ocio','expense','other','#ffffff')");
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(<WriteGuardContext.Provider value={createWriteGuard()}>
        <CategoriesScreen activeTheme="dark" database={f.database} onNavigateBack={() => undefined} />
      </WriteGuardContext.Provider>);
    });
    const form = () => view.root.findByType(Modal);
    const name = (value: string) => act(async () => form().findAllByType(TextInput)[0]!.props.onChangeText(value));
    return { f, form, name, root: view.root, close: async () => { await act(async () => view.unmount()); f.native.close(); } };
  }

  test('a rejected save says why inside the form, once, and opening it again starts clean', async () => {
    const s = await open();
    try {
      await pressText(s.root, '+ Añadir Nueva Categoria');
      await s.name('Ocio');
      await pressText(s.root, 'Guardar');
      const shown = texts(s.root, 'Ya existe una categoria');
      expect(shown.length).toBe(1);
      expect(isInside(shown[0]!, Modal)).toBe(true);
      expect(shown[0]!.props).toMatchObject({ accessibilityLiveRegion: 'polite', accessibilityRole: 'alert' });
      await s.name('');
      await act(async () => s.form().props.onRequestClose());
      await pressText(s.root, '+ Añadir Nueva Categoria');
      expect(count(s.root, 'Ya existe una categoria')).toBe(0);
    } finally { await s.close(); }
  });

  test('two quick taps on «Guardar» save one category and show no error', async () => {
    const s = await open();
    try {
      await pressText(s.root, '+ Añadir Nueva Categoria');
      await s.name('Mascotas');
      let save = s.form().findAllByType(Text).find(node => textOf(node) === 'Guardar')!;
      while (!save.props.onPress) save = save.parent!;
      await act(async () => { save.props.onPress(); save.props.onPress(); });
      expect(s.f.query("SELECT name FROM categories WHERE name = 'Mascotas'").rows.length).toBe(1);
      expect(s.form().props.visible).toBe(false);
      expect(count(s.root, 'Ya existe')).toBe(0);
    } finally { await s.close(); }
  });
});

test('Asistente: two taps in the same instant send one request, and the next one is accepted', async () => {
  const realFetch = globalThis.fetch;
  const secrets = installFakeSecretsModule('test-key');
  const fetchSpy = jest.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories VALUES ('entertainment','Entretenimiento','expense','entertainment','#000')");
  const at = FINANCIAL_TEST_DATE.toISOString();
  await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
  await createSqliteAiDraftRepository(f.database).saveActiveDraft({
    id: 'local', rawInput: 'Netflix', phase: 'review', messages: [], clarificationHistory: [], createdAt: at, updatedAt: at,
    plan: { version: 1, summary: 'Netflix', answeredFields: ['netflix.subcategoryId'], actions: [{ id: 'netflix', entity: 'subscription', operation: 'create', fields: {
      name: 'Netflix', merchantName: 'Netflix', amount: 44900, accountId: 'bank', categoryId: 'entertainment', subcategoryId: null,
      anchorDate: '2026-10-31', billingDay: 31, periodicity: 'monthly', remindersEnabled: false,
    } }] },
  });
  let controller!: ReturnType<typeof useAiAssistantController>;
  function Probe() { controller = useAiAssistantController(f.database, jest.fn()); return null; }
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<Probe />); });
  try {
    for (const action of ['submit', 'reviseDraft'] as const) {
      fetchSpy.mockClear();
      await act(async () => { controller.setInput('gasté 50.000 en comida'); });
      const send = controller[action];
      await act(async () => { await Promise.all([send(), send()]); });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      // The first one failed (429): it must not leave the button blocked.
      await act(async () => { await controller[action](); });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    }
  } finally {
    await act(async () => view.unmount());
    f.native.close();
    secrets.uninstall();
    globalThis.fetch = realFetch;
  }
});

describe('Ajustes', () => {
  test('a settings task tells whether it finished: a failed or a refused one did not', async () => {
    const run = createSettingsTaskRunner({ busy: jest.fn(), error: jest.fn(), notice: jest.fn() });
    let release!: () => void;
    const first = run('primera', () => new Promise<void>(resolve => { release = resolve; }));
    expect(await run('segunda', async () => undefined)).toBe(false);
    release();
    expect(await first).toBe(true);
    expect(await run('tercera', async () => { throw new Error('fallo'); })).toBe(false);
  });

  test('the PIN editor keeps what was typed when it was not saved, and closes when it was', async () => {
    let saved = false;
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(<SecuritySection biometricsEnabled={false} localCredentialEnabled={false} palette={{} as never}
        onSaveCredential={async () => saved} onToggleBiometrics={async () => undefined} onToggleLocalCredential={async () => undefined} />);
    });
    const field = () => view.root.findAllByType(TextInput)[0];
    await pressText(view.root, 'Crear PIN');
    await act(async () => field()!.props.onChangeText('4826'));
    // A PIN left visible with «Ver» is hidden again after the failure.
    await pressText(view.root, 'Ver');
    expect(field()!.props.secureTextEntry).toBe(false);
    await pressText(view.root, 'Guardar');
    expect(field()?.props).toMatchObject({ secureTextEntry: true, value: '4826' });
    saved = true;
    await pressText(view.root, 'Guardar');
    expect(field()).toBeUndefined();
    await act(async () => view.unmount());
  });

  test('its error is shown once and stays in view, no control does nothing, and the version is the one of the app', async () => {
    const noop = async () => undefined;
    let view!: ReactTestRenderer;
    const screen = (busyMessage?: string) => (
      <SettingsScreen aiEnabled={false} settings={DEFAULT_SETTINGS} busyMessage={busyMessage} errorMessage="fallo de la tarea" backupNotice="aviso del respaldo"
        onAiConsentChange={noop} onBack={noop} onChooseDriveBackupDirectory={noop} onDeleteFinancialData={noop} onExportDriveBackup={noop}
        onOpenCategories={noop} onSaveCredential={noop} onThemeChange={noop} onToggleBiometrics={noop} onToggleLocalCredential={noop} />
    );
    await act(async () => { view = create(screen('tarea en curso')); });
    for (const message of ['fallo de la tarea', 'tarea en curso', 'aviso del respaldo']) {
      if (message === 'aviso del respaldo') await act(async () => view.update(screen()));
      const shown = texts(view.root, message);
      expect(shown.length).toBe(1);
      // Outside the list: the button that failed can be far below the start of the screen.
      expect(listOf(shown[0]!)).not.toBe(listOf(texts(view.root, 'Seguridad')[0]!));
    }
    expect(view.root.findAll(node => String(node.type) === 'Icon' && node.props.name === 'notifications-active')).toHaveLength(0);
    const gradle: string = require('fs').readFileSync('android/app/build.gradle', 'utf8');
    expect(count(view.root, `SmartFin ${/versionName "([^"]+)"/.exec(gradle)![1]}`)).toBe(1);
    expect(count(view.root, 'Build 8291')).toBe(0);
    await act(async () => view.unmount());
  });
});

/** The list that holds a node. */
function listOf(node: ReactTestInstance): ReactTestInstance | null {
  let at: ReactTestInstance | null = node;
  while (at && at.type !== ScrollView) at = at.parent;
  return at;
}
