// Phase 3 · 3.3A (D-G1, D-G2): the assistant reaches the network only with the current consent stored.
// Real SQLite in Node; fake global fetch only (never the real Gemini). A key is stored in the fake
// Keystore module so the missing-key check cannot be what stops the request.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { useAiAssistantController } from '../src/modules/transactions/hooks/useAiAssistantController';
import { createSqliteAiDraftRepository } from '../src/modules/transactions/repositories/sqliteAiDraftRepository';
import type { AiCommandDraft } from '../src/modules/transactions/types';
import {
  AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository, createSqliteFinancialDataRepository,
  createSqliteSettingsRepository, isAiConsentCurrent,
} from '../src/modules/settings';
import { AI_ASSISTANT_DISABLED_MESSAGE, createGeminiCommandService } from '../src/services';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';

const realFetch = globalThis.fetch;
let fetchSpy: jest.Mock;
let secrets: ReturnType<typeof installFakeSecretsModule>;
beforeEach(() => {
  secrets = installFakeSecretsModule('test-key');
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  // 429 fails fast with a single attempt: exactly one call per entry point that reaches the network.
  fetchSpy = jest.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; secrets.uninstall(); jest.useRealTimers(); });

const serviceInput = { catalog: { accounts: [], categories: [], subcategories: [] },
  now: FINANCIAL_TEST_DATE, text: 'gasté 50.000 en comida', timeZone: 'America/Bogota' };

// A complete local draft (no pending questions), as in aiConfirmationPhase4.
const localDraft: AiCommandDraft = {
  id: 'local', rawInput: 'Netflix', phase: 'review', messages: [], clarificationHistory: [],
  createdAt: FINANCIAL_TEST_DATE.toISOString(), updatedAt: FINANCIAL_TEST_DATE.toISOString(),
  plan: { version: 1, summary: 'Netflix', answeredFields: ['netflix.subcategoryId'], actions: [{ id: 'netflix', entity: 'subscription', operation: 'create', fields: {
    name: 'Netflix', merchantName: 'Netflix', amount: 44900, accountId: 'bank', categoryId: 'entertainment', subcategoryId: null,
    anchorDate: '2026-10-31', billingDay: 31, periodicity: 'monthly', remindersEnabled: false,
  } }] },
};

async function setup(storedConsent?: string) {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories VALUES ('entertainment','Entretenimiento','expense','entertainment','#000')");
  if (storedConsent !== undefined) await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(storedConsent);
  await createSqliteAiDraftRepository(f.database).saveActiveDraft(localDraft);
  let controller!: ReturnType<typeof useAiAssistantController>;
  function Probe() { controller = useAiAssistantController(f.database, jest.fn()); return null; }
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<Probe />); });
  const close = async () => { await act(async () => renderer.unmount()); f.native.close(); };
  return { ...f, close, current: () => controller };
}

async function controllerNetworkCalls(f: Awaited<ReturnType<typeof setup>>) {
  await act(async () => { f.current().setInput('gasté 50.000 en comida'); });
  await act(async () => { await f.current().submit(); });
  const interpret = fetchSpy.mock.calls.length;
  const interpretError = f.current().errorMessage;
  await act(async () => { f.current().setInput('mejor 40.000'); });
  await act(async () => { await f.current().reviseDraft(); });
  return { interpret, interpretError, revise: fetchSpy.mock.calls.length - interpret, reviseError: f.current().errorMessage };
}

const disabled = { interpret: 0, interpretError: AI_ASSISTANT_DISABLED_MESSAGE, revise: 0, reviseError: AI_ASSISTANT_DISABLED_MESSAGE };

// Promoted acceptance (was test.failing in reproductions/aiConsentGate.repro.tsx).
test('acceptance: without consent no entry point calls fetch', async () => {
  await createGeminiCommandService().interpret(serviceInput).catch(() => undefined);
  expect(fetchSpy).not.toHaveBeenCalled();
  const f = await setup();
  try {
    expect(await createSqliteAiConsentRepository(f.database).getAiConsentVersion()).toBeUndefined();
    expect(await controllerNetworkCalls(f)).toEqual(disabled);
    expect(f.current().draft?.id).toBe('local');
  } finally { await f.close(); }
});

test('the service rejects before fetch unless enabled is exactly true', async () => {
  for (const enabled of [undefined, false]) {
    await expect(createGeminiCommandService({ enabled, fetcher: fetchSpy as unknown as typeof fetch }).interpret(serviceInput))
      .rejects.toThrow(AI_ASSISTANT_DISABLED_MESSAGE);
    await expect(createGeminiCommandService({ enabled, fetcher: fetchSpy as unknown as typeof fetch }).revise({
      ...serviceInput, clarificationHistory: [], correction: 'mejor 40.000', currentPlan: localDraft.plan,
    })).rejects.toThrow(AI_ASSISTANT_DISABLED_MESSAGE);
  }
  expect(fetchSpy).not.toHaveBeenCalled();
  await createGeminiCommandService({ enabled: true, apiKey: 'test-key' }).interpret(serviceInput).catch(() => undefined);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

test('a consent stored for an earlier disclosure keeps the assistant disabled (update from a previous build)', async () => {
  const f = await setup('2026-01-01');
  try {
    expect(isAiConsentCurrent(await createSqliteAiConsentRepository(f.database).getAiConsentVersion())).toBe(false);
    expect(await controllerNetworkCalls(f)).toEqual(disabled);
    // Granting while the controller stays mounted enables the very next request (read per call).
    await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
    const granted = await controllerNetworkCalls(f);
    expect({ interpret: granted.interpret, revise: granted.revise }).toEqual({ interpret: 1, revise: 1 });
  } finally { await f.close(); }
});

test('the current consent lets interpret and revise reach the network; revoking it stops the next request', async () => {
  const f = await setup(AI_DISCLOSURE_VERSION);
  try {
    const enabled = await controllerNetworkCalls(f);
    expect({ interpret: enabled.interpret, revise: enabled.revise }).toEqual({ interpret: 1, revise: 1 });
    expect(enabled.reviseError).not.toBe(AI_ASSISTANT_DISABLED_MESSAGE);
    await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(null);
    expect(await createSqliteAiConsentRepository(f.database).getAiConsentVersion()).toBeUndefined();
    fetchSpy.mockClear();
    expect(await controllerNetworkCalls(f)).toEqual(disabled);
  } finally { await f.close(); }
});

test('saving the theme or other settings never touches the consent, and getSettings ignores it', async () => {
  const f = await financialIntegrityFixture();
  try {
    const consent = createSqliteAiConsentRepository(f.database);
    const settings = createSqliteSettingsRepository(f.database);
    await consent.saveAiConsentVersion(AI_DISCLOSURE_VERSION);
    await settings.saveSettings({ theme: 'light', biometricsEnabled: true, localCredentialEnabled: true });
    await settings.saveSettings({ theme: 'dark', biometricsEnabled: false, localCredentialEnabled: false });
    expect(await consent.getAiConsentVersion()).toBe(AI_DISCLOSURE_VERSION);
    expect(Object.keys(await settings.getSettings()).sort()).toEqual(['biometricsEnabled', 'localCredentialEnabled', 'theme']);
  } finally { f.native.close(); }
});

test('financial deletion preserves the consent row in app_settings', async () => {
  const f = await financialIntegrityFixture({ managed: true });
  try {
    await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
    expect(f.query('SELECT COUNT(*) AS n FROM accounts').rows.item(0)?.n).toBeGreaterThan(0);
    const result = await createSqliteFinancialDataRepository(f.database)
      .deleteFinancialData('44444444-4444-4444-8444-444444444444', { workIds: [], backupJobIds: [], snapshotIds: [] });
    expect(result.status).toBe('confirmed');
    expect(f.query('SELECT COUNT(*) AS n FROM accounts').rows.item(0)?.n).toBe(0);
    expect(f.query("SELECT setting_value FROM app_settings WHERE setting_key = 'aiConsentVersion'").rows.raw())
      .toEqual([{ setting_value: AI_DISCLOSURE_VERSION }]);
  } finally { f.native.close(); }
});

// Over-blocking guards, not evidence of the gate: confirm and cancel never use the network.
test('without consent an existing local draft can be confirmed with no network', async () => {
  const f = await setup();
  try {
    await act(async () => { await f.current().confirm(); });
    expect(f.current().draft).toBeUndefined();
    expect(f.query('SELECT name FROM recurring_subscriptions').rows.raw()).toEqual([{ name: 'Netflix' }]);
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

test('without consent an existing local draft can be cancelled with no network', async () => {
  const f = await setup();
  try {
    await act(async () => { await f.current().cancelDraft(); });
    expect(f.current().draft).toBeUndefined();
    expect(await createSqliteAiDraftRepository(f.database).loadActiveDraft()).toBeUndefined();
    expect(f.query('SELECT COUNT(*) AS n FROM recurring_subscriptions').rows.item(0)?.n).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { await f.close(); }
});
