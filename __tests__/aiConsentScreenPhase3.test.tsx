// Phase 3 · 3.3B (D-G1, D-G2, D-G5): consent UI in Ajustes and the gate of «Hablar con IA».
// Real SQLite in Node; fake global fetch and mocked native recognizer (never the real Gemini or Android).
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('rn-speech-recognition', () => ({
  RNSpeechRecognitionModule: {
    abort: jest.fn(),
    isRecognitionAvailable: jest.fn(() => true),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    start: jest.fn(),
    stop: jest.fn(),
  },
  useSpeechRecognitionEvent: jest.fn(),
}));
import React from 'react';
import { Switch, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { AiAssistantScreen } from '../src/modules/transactions/ui/AiAssistantScreen';
import { createSqliteAiDraftRepository } from '../src/modules/transactions/repositories/sqliteAiDraftRepository';
import type { AiCommandDraft } from '../src/modules/transactions/types';
import { AI_DISCLOSURE, AiDisclosureModal } from '../src/modules/settings/ui/components/AiDisclosureModal';
import { AiAssistantSection } from '../src/modules/settings/ui/components/AiAssistantSection';
import { SettingsScreen } from '../src/modules/settings/ui/SettingsScreen';
import { AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository, DEFAULT_SETTINGS, isAiConsentCurrent, useAiConsent } from '../src/modules/settings';
import type { SmartFinSQLiteDatabase } from '../src/database/sqliteDatabase';
import { useAiSpeechInput } from '../src/modules/transactions/hooks/useAiSpeechInput';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';

const { RNSpeechRecognitionModule: speech } = jest.requireMock('rn-speech-recognition') as { RNSpeechRecognitionModule: { requestPermissionsAsync: jest.Mock; start: jest.Mock } };
const realFetch = globalThis.fetch;
let fetchSpy: jest.Mock;
// A stored key in the fake Keystore, so only the consent gate can explain zero requests.
let secrets: ReturnType<typeof installFakeSecretsModule>;
beforeEach(() => {
  secrets = installFakeSecretsModule('test-key');
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  speech.start.mockClear();
  fetchSpy = jest.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; secrets.uninstall(); jest.useRealTimers(); });

const shownText = (view: ReactTestRenderer) =>
  view.root.findAllByType(Text).map(node => [node.props.children].flat().join('')).join('\n');
async function press(view: ReactTestRenderer, label: string) {
  let node: ReactTestInstance | null = view.root.find(item => item.type === Text && [item.props.children].flat().join('') === label);
  while (node && !node.props.onPress) node = node.parent;
  await act(async () => { await node!.props.onPress(); });
}
const disclosure = (view: ReactTestRenderer) => view.root.findByType(AiDisclosureModal);

const localDraft: AiCommandDraft = {
  id: 'local', rawInput: 'Netflix', phase: 'review', messages: [], clarificationHistory: [],
  createdAt: FINANCIAL_TEST_DATE.toISOString(), updatedAt: FINANCIAL_TEST_DATE.toISOString(),
  plan: { version: 1, summary: 'Netflix', answeredFields: ['netflix.subcategoryId'], actions: [{ id: 'netflix', entity: 'subscription', operation: 'create', fields: {
    name: 'Netflix', merchantName: 'Netflix', amount: 44900, accountId: 'bank', categoryId: 'entertainment', subcategoryId: null,
    anchorDate: '2026-10-31', billingDay: 31, periodicity: 'monthly', remindersEnabled: false,
  } }] },
};

async function aiScreen(aiEnabled: boolean, withDraft = false) {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories VALUES ('entertainment','Entretenimiento','expense','entertainment','#000')");
  if (withDraft) await createSqliteAiDraftRepository(f.database).saveActiveDraft(localDraft);
  const onAiConsentChange = jest.fn(async () => undefined);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<AiAssistantScreen accessLocked={false} activeTheme="dark" aiEnabled={aiEnabled} database={f.database}
      onAiConsentChange={onAiConsentChange} onBack={jest.fn()} onCommitted={jest.fn()} />);
  });
  const close = async () => { await act(async () => view.unmount()); f.native.close(); };
  return { ...f, close, onAiConsentChange, view };
}

// Promoted acceptance (was test.failing in reproductions/aiConsentScreen.repro.tsx).
test('acceptance: without consent the microphone does not start and the false claim is gone', async () => {
  const s = await aiScreen(false);
  try {
    expect(shownText(s.view)).not.toContain('Nunca se envían saldos');
    const mic = s.view.root.findByProps({ accessibilityLabel: 'Iniciar dictado' });
    expect(mic.props.disabled).toBe(true);
    await act(async () => { await mic.props.onPress(); });
    expect(speech.start).not.toHaveBeenCalled();
    expect(shownText(s.view)).toContain('El dictado solo funciona con el asistente de IA activo.');
  } finally { await s.close(); }
});

test('disabled gate: «Interpretar» opens the disclosure; «Ahora no» keeps it off; «Activar» asks to store consent; no fetch', async () => {
  const s = await aiScreen(false);
  try {
    expect(disclosure(s.view).props.visible).toBe(false);
    await act(async () => { s.view.root.findByType(TextInput).props.onChangeText('gasté 50.000'); });
    await press(s.view, 'Interpretar');
    expect(disclosure(s.view).props.visible).toBe(true);
    await press(s.view, AI_DISCLOSURE.decline);
    expect(disclosure(s.view).props.visible).toBe(false);
    expect(s.onAiConsentChange).not.toHaveBeenCalled();
    await press(s.view, 'Revisar y activar');
    await press(s.view, AI_DISCLOSURE.accept);
    expect(s.onAiConsentChange).toHaveBeenCalledWith(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { await s.close(); }
});

test('disabled gate keeps an existing local draft visible: correcting asks to activate, confirming works with no network', async () => {
  const s = await aiScreen(false, true);
  try {
    await press(s.view, 'Responder/Corregir');
    expect(disclosure(s.view).props.visible).toBe(true);
    expect(s.view.root.findAllByType(TextInput)).toHaveLength(0);
    await press(s.view, AI_DISCLOSURE.decline);
    await press(s.view, 'Confirmar todo');
    expect(s.query('SELECT name FROM recurring_subscriptions').rows.raw()).toEqual([{ name: 'Netflix' }]);
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { await s.close(); }
});

test('disabled gate lets an existing local draft be cancelled with no network', async () => {
  const s = await aiScreen(false, true);
  try {
    await press(s.view, 'Cancelar borrador');
    expect(await createSqliteAiDraftRepository(s.database).loadActiveDraft()).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { await s.close(); }
});

test('enabled: no gate, the microphone starts and «Responder/Corregir» opens the composer', async () => {
  const s = await aiScreen(true, true);
  try {
    expect(s.view.root.findAll(item => item.type === Text && item.props.children === 'Revisar y activar')).toHaveLength(0);
    await press(s.view, 'Responder/Corregir');
    expect(disclosure(s.view).props.visible).toBe(false);
    expect(s.view.root.findAllByType(TextInput)).toHaveLength(1);
    await act(async () => { await s.view.root.findByProps({ accessibilityLabel: 'Iniciar dictado' }).props.onPress(); });
    expect(speech.start).toHaveBeenCalledTimes(1);
    // The active notice opens the same approved text, read-only.
    await press(s.view, 'Qué se envía');
    expect(disclosure(s.view).props).toMatchObject({ onAccept: undefined, visible: true });
    expect(s.onAiConsentChange).not.toHaveBeenCalled();
  } finally { await s.close(); }
});

test('Ajustes: the switch opens the consent modal; only «Activar» stores it; turning it off revokes', async () => {
  const onAiConsentChange = jest.fn(async () => undefined);
  let view!: ReactTestRenderer;
  const render = (aiEnabled: boolean) => <AiAssistantSection aiEnabled={aiEnabled} onAiConsentChange={onAiConsentChange}
    palette={{ background: '#000', border: '#111', card: '#222', cardStrong: '#333', danger: '#f00', dangerSoft: '#f00', inverseText: '#fff',
      muted: '#999', primary: '#00f', primarySoft: '#00f', secondary: '#0f0', secondarySoft: '#0f0', tertiary: '#0ff', tertiarySoft: '#0ff', text: '#fff' }} />;
  await act(async () => { view = create(render(false)); });
  const toggle = () => view.root.findByType(Switch);
  expect(toggle().props).toMatchObject({ accessibilityLabel: 'Asistente de IA', value: false });
  await act(async () => toggle().props.onValueChange(true));
  expect(disclosure(view).props).toMatchObject({ visible: true });
  await press(view, AI_DISCLOSURE.decline);
  expect(onAiConsentChange).not.toHaveBeenCalled();
  await act(async () => toggle().props.onValueChange(true));
  await press(view, AI_DISCLOSURE.accept);
  expect(onAiConsentChange).toHaveBeenLastCalledWith(true);
  await act(async () => { view.update(render(true)); });
  expect(toggle().props.value).toBe(true);
  await act(async () => toggle().props.onValueChange(false));
  expect(onAiConsentChange).toHaveBeenLastCalledWith(false);
  expect(disclosure(view).props.visible).toBe(false);
  // «Qué se envía» shows the same approved text, read-only.
  await press(view, 'Qué se envía');
  expect(disclosure(view).props).toMatchObject({ onAccept: undefined, visible: true });
  const shown = shownText(view);
  for (const section of AI_DISCLOSURE.sections) {
    expect(shown).toContain(section.heading);
    for (const line of [section.body, ...(section.bullets ?? [])].filter(Boolean)) expect(shown).toContain(line);
  }
  expect(onAiConsentChange).toHaveBeenCalledTimes(2);
  await act(async () => view.unmount());
});

test('SettingsScreen renders the AI section with the consent state and handler it receives', async () => {
  const onAiConsentChange = jest.fn(async () => undefined);
  const noop = jest.fn(async () => undefined);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<SettingsScreen aiEnabled onAiConsentChange={onAiConsentChange} settings={DEFAULT_SETTINGS} onBack={jest.fn()}
      onChooseDriveBackupDirectory={noop} onDeleteFinancialData={noop} onExportDriveBackup={noop} onNavigateToHome={jest.fn()}
      onNavigateToTransactions={jest.fn()} onOpenCategories={jest.fn()} onOpenCreditCards={jest.fn()} onOpenDebitCards={jest.fn()}
      onSaveCredential={noop} onThemeChange={noop} onToggleBiometrics={noop} onToggleLocalCredential={noop} />);
  });
  expect(view.root.findByType(AiAssistantSection).props).toMatchObject({ aiEnabled: true, onAiConsentChange });
  await act(async () => view.unmount());
});

test('useAiConsent: absent, older and unreadable consent are disabled; current is enabled; set and revoke persist', async () => {
  const f = await financialIntegrityFixture({ managed: true });
  const state: { current?: ReturnType<typeof useAiConsent> } = {};
  function Probe({ database }: { database: SmartFinSQLiteDatabase }) { state.current = useAiConsent(database); return null; }
  const enabledWith = async (database: SmartFinSQLiteDatabase) => {
    let view!: ReactTestRenderer;
    await act(async () => { view = create(<Probe database={database} />); });
    const enabled = state.current!.aiEnabled;
    return { enabled, unmount: () => act(async () => view.unmount()) };
  };
  try {
    const consent = createSqliteAiConsentRepository(f.database);
    const results: Record<string, boolean> = {};
    for (const [name, version] of [['absent', null], ['older', '2026-01-01'], ['current', AI_DISCLOSURE_VERSION]] as const) {
      await consent.saveAiConsentVersion(version);
      const probe = await enabledWith(f.database);
      results[name] = probe.enabled;
      await probe.unmount();
    }
    const failing = { executeSql: jest.fn(async () => { throw new Error('database locked'); }) } as unknown as SmartFinSQLiteDatabase;
    const unreadable = await enabledWith(failing);
    results.unreadable = unreadable.enabled;
    await unreadable.unmount();
    expect(results).toEqual({ absent: false, current: true, older: false, unreadable: false });

    await consent.saveAiConsentVersion(null);
    const probe = await enabledWith(f.database);
    await act(async () => { await state.current!.setAiConsent(true); });
    expect({ enabled: state.current!.aiEnabled, stored: await consent.getAiConsentVersion() }).toEqual({ enabled: true, stored: AI_DISCLOSURE_VERSION });
    await act(async () => { await state.current!.setAiConsent(false); });
    expect({ enabled: state.current!.aiEnabled, stored: await consent.getAiConsentVersion() }).toEqual({ enabled: false, stored: undefined });
    await probe.unmount();
  } finally { f.native.close(); }
});

test('revoking the consent while the microphone permission dialog is open keeps dictation from starting', async () => {
  let grant!: (value: { granted: boolean }) => void;
  speech.requestPermissionsAsync.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
  const hook: { current?: ReturnType<typeof useAiSpeechInput> } = {};
  function Probe({ aiEnabled }: { aiEnabled: boolean }) { hook.current = useAiSpeechInput(jest.fn(), aiEnabled); return null; }
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<Probe aiEnabled />); });
  let pending!: Promise<void>;
  await act(async () => { pending = hook.current!.toggleListening(); });
  await act(async () => { view.update(<Probe aiEnabled={false} />); });
  await act(async () => { grant({ granted: true }); await pending; });
  expect(speech.start).not.toHaveBeenCalled();
  await act(async () => view.unmount());
});

// Changing the approved text without bumping AI_DISCLOSURE_VERSION would skip asking for consent again (D-G1).
// 3.4B (D-G3 = A, approved 2026-12-20): the key sections changed the text, so the version moved from
// '2026-12-19' and a consent stored for that version no longer counts.
test('the approved disclosure text is pinned to its version', () => {
  const textHash = require('crypto').createHash('sha256').update(JSON.stringify(AI_DISCLOSURE)).digest('hex');
  expect({ textHash, version: AI_DISCLOSURE_VERSION }).toEqual({ textHash: '2fed3f566a25e1ee96ecdfb99da87ea344139070cc3459eb46929dac810c6eea', version: '2026-12-20' });
  expect(isAiConsentCurrent('2026-12-19')).toBe(false);
  expect(JSON.stringify(AI_DISCLOSURE)).not.toContain('cuota gratuita');
});
