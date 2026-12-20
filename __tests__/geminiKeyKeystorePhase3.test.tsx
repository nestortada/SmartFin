// Phase 3 · 3.4A (D-G3 = A): the Gemini key comes only from the Keystore, read right before each request.
// Real SQLite in Node; fake global fetch (never the real Gemini); fake SmartFinSecrets module with the
// native JS contract (helpers/fakeSecretsModule.ts). Real Keystore encryption is verified on a device.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import React from 'react';
import { NativeModules } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';
import { useAiAssistantController } from '../src/modules/transactions/hooks/useAiAssistantController';
import { AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository } from '../src/modules/settings';
import { AI_ASSISTANT_DISABLED_MESSAGE, GEMINI_API_KEY_MISSING_MESSAGE } from '../src/services';
import {
  clearGeminiApiKey, GEMINI_API_KEY_INVALID_MESSAGE, getGeminiApiKey, hasGeminiApiKey,
  normalizeGeminiApiKey, saveGeminiApiKey,
} from '../src/native/geminiApiKey';

const SENTINEL = 'AIzaSENTINEL-3.4A-key';
const realFetch = globalThis.fetch;
let fetchSpy: jest.Mock;
let secrets: ReturnType<typeof installFakeSecretsModule> | undefined;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  fetchSpy = jest.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; secrets?.uninstall(); secrets = undefined; jest.useRealTimers(); });

const subscriptionReply = { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
  summary: 'Crear suscripción', actions: [{ id: 'subscription-1', entity: 'subscription', operation: 'create', fieldsJson: JSON.stringify({
    name: 'Netflix', amount: 44900, anchorDate: '2026-10-31', periodicity: 'monthly', remindersEnabled: false }) }],
}) }] } }] }) };

async function setup(options: { consent?: boolean; key?: string } = {}) {
  secrets = installFakeSecretsModule(options.key);
  const f = await financialIntegrityFixture({ managed: true });
  if (options.consent !== false) await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
  let controller!: ReturnType<typeof useAiAssistantController>;
  function Probe() { controller = useAiAssistantController(f.database, jest.fn()); return null; }
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<Probe />); });
  const interpret = async () => {
    await act(async () => { controller.setInput('Netflix 44.900 al mes'); });
    await act(async () => { await controller.submit(); });
  };
  const dumpDatabase = () => JSON.stringify(
    f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
      .map(({ name }) => f.native.prepare(`SELECT * FROM "${String(name)}"`).all()));
  const close = async () => { await act(async () => renderer.unmount()); f.native.close(); };
  return { close, current: () => controller, dumpDatabase, interpret, secrets: secrets! };
}

const sentKeys = () => fetchSpy.mock.calls.map(call => (call[1] as { headers: Record<string, string> }).headers['x-goog-api-key']);

// Promoted acceptance (was test.failing in reproductions/geminiKeyKeystore.repro.tsx).
test('acceptance: with consent and no stored key, no request is made and the user is asked to set the key', async () => {
  const f = await setup();
  try {
    await f.interpret();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(f.current().errorMessage).toBe(GEMINI_API_KEY_MISSING_MESSAGE);
  } finally { await f.close(); }
});

test('gate order: consent before key, so without consent the Keystore is not even read', async () => {
  const f = await setup({ consent: false, key: SENTINEL });
  try {
    await f.interpret();
    expect(f.current().errorMessage).toBe(AI_ASSISTANT_DISABLED_MESSAGE);
    expect(f.secrets.module.getGeminiApiKey).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

test('the stored key is read per request: it reaches the header, and clearing it stops the next request', async () => {
  const f = await setup({ key: SENTINEL });
  try {
    await f.interpret();
    expect(sentKeys()).toEqual([SENTINEL]);
    await clearGeminiApiKey();
    await f.interpret();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(f.current().errorMessage).toBe(GEMINI_API_KEY_MISSING_MESSAGE);
  } finally { await f.close(); }
});

test('an entry the native side could not decrypt (it answers null) is read as no key', async () => {
  const f = await setup({ key: SENTINEL });
  try {
    f.secrets.module.getGeminiApiKey.mockResolvedValueOnce(null);
    await f.interpret();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(f.current().errorMessage).toBe(GEMINI_API_KEY_MISSING_MESSAGE);
  } finally { await f.close(); }
});

test('the key never lands in SQLite, the draft or an error, even when Gemini echoes it in a 400, 401 or 403 body', async () => {
  const f = await setup({ key: SENTINEL });
  try {
    fetchSpy.mockResolvedValueOnce(subscriptionReply);
    await f.interpret();
    expect(f.current().draft).toBeDefined();
    expect(JSON.stringify(f.current().draft)).not.toContain(SENTINEL);
    for (const status of [400, 401, 403]) {
      const echo = { error: { message: `API key ${SENTINEL} not valid` } };
      fetchSpy.mockResolvedValueOnce({ ok: false, status, json: async () => echo, text: async () => JSON.stringify(echo) });
      await f.interpret();
      expect(f.current().errorMessage).toContain(`HTTP ${status}`);
      // Only 401/403 point at the key; a 400 can also be a bad request or an unsupported region.
      expect(f.current().errorMessage?.includes('Revisa tu clave')).toBe(status !== 400);
      expect(f.current().errorMessage).not.toContain(SENTINEL);
    }
    expect(sentKeys()).toEqual([SENTINEL, SENTINEL, SENTINEL, SENTINEL]);
    expect(f.dumpDatabase()).not.toContain(SENTINEL);
  } finally { await f.close(); }
});

test('a Keystore read that fails shows a fixed error, makes no request and leaves the screen usable', async () => {
  const f = await setup({ key: SENTINEL });
  try {
    f.secrets.module.getGeminiApiKey.mockRejectedValueOnce(new Error(`keystore failed near ${SENTINEL}`));
    await f.interpret();
    expect(f.current().errorMessage).toBe('No se pudo leer la clave de Gemini.');
    expect(f.current().busyMessage).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

describe('TypeScript bridge', () => {
  test('save trims, rejects empty, inner whitespace, line breaks and more than 256 characters, and imposes no prefix', async () => {
    secrets = installFakeSecretsModule();
    expect(normalizeGeminiApiKey(`  ${SENTINEL}\n`)).toBe(SENTINEL);
    expect(normalizeGeminiApiKey('x'.repeat(256))).toHaveLength(256);
    expect(normalizeGeminiApiKey('any-key')).toBe('any-key');
    for (const invalid of ['', '   ', `${SENTINEL} x`, `${SENTINEL}\nx`, `${SENTINEL}\tx`, 'x'.repeat(257)]) {
      await expect(saveGeminiApiKey(invalid)).rejects.toThrow(GEMINI_API_KEY_INVALID_MESSAGE);
    }
    expect(secrets.module.saveGeminiApiKey).not.toHaveBeenCalled();
    await saveGeminiApiKey(` ${SENTINEL} `);
    expect(secrets.stored()).toBe(SENTINEL);
    expect(await hasGeminiApiKey()).toBe(true);
    expect(secrets.module.getGeminiApiKey).not.toHaveBeenCalled();
  });

  test('native answers are validated and native errors never reach the caller with the key', async () => {
    secrets = installFakeSecretsModule(SENTINEL);
    secrets.module.getGeminiApiKey.mockResolvedValueOnce(42 as unknown as string);
    expect(await getGeminiApiKey()).toBeUndefined();
    secrets.module.getGeminiApiKey.mockResolvedValueOnce(`${SENTINEL} broken`);
    expect(await getGeminiApiKey()).toBeUndefined();
    secrets.module.hasGeminiApiKey.mockResolvedValueOnce('yes' as unknown as boolean);
    expect(await hasGeminiApiKey()).toBe(false);
    const leak = new Error(`failed with ${SENTINEL}`);
    secrets.module.getGeminiApiKey.mockRejectedValueOnce(leak);
    await expect(getGeminiApiKey()).rejects.toThrow('No se pudo leer la clave de Gemini.');
    secrets.module.saveGeminiApiKey.mockRejectedValueOnce(leak);
    const saveError = await saveGeminiApiKey(SENTINEL).catch((error: Error) => error);
    expect(saveError).toEqual(new Error('No se pudo guardar la clave de Gemini.'));
  });

  test('without the native module there is no key, and saving or clearing fails explicitly', async () => {
    expect((NativeModules as Record<string, unknown>).SmartFinSecrets).toBeUndefined();
    expect(await getGeminiApiKey()).toBeUndefined();
    expect(await hasGeminiApiKey()).toBe(false);
    await expect(saveGeminiApiKey(SENTINEL)).rejects.toThrow('El almacén seguro no está disponible');
    await expect(clearGeminiApiKey()).rejects.toThrow('El almacén seguro no está disponible');
  });
});
