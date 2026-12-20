// Phase 3 · 3.4A (D-G3 = A): the Gemini key must come from the Keystore, not from the build.
// Real SQLite in Node; fake global fetch only (never the real Gemini). The build key is mocked
// as it is today; the Keystore module is a fake with nothing stored.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({ GEMINI_API_KEY: 'build-key' }));
import React from 'react';
import { NativeModules } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture } from '../helpers/financialIntegrityFixture';
import { useAiAssistantController } from '../../src/modules/transactions/hooks/useAiAssistantController';
import { AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository } from '../../src/modules/settings';

const realFetch = globalThis.fetch;
let fetchSpy: jest.Mock;
beforeEach(() => {
  fetchSpy = jest.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  (NativeModules as Record<string, unknown>).SmartFinSecrets = { getGeminiApiKey: jest.fn(async () => null) };
});
afterEach(() => { globalThis.fetch = realFetch; delete (NativeModules as Record<string, unknown>).SmartFinSecrets; });

async function interpretWithConsentAndNoStoredKey() {
  const f = await financialIntegrityFixture({ managed: true });
  await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
  let controller!: ReturnType<typeof useAiAssistantController>;
  function Probe() { controller = useAiAssistantController(f.database, jest.fn()); return null; }
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<Probe />); });
  try {
    await act(async () => { controller.setInput('gasté 50.000 en comida'); });
    await act(async () => { await controller.submit(); });
    const headers = (fetchSpy.mock.calls[0]?.[1] as { headers?: Record<string, string> } | undefined)?.headers;
    return { calls: fetchSpy.mock.calls.length, sentKey: headers?.['x-goog-api-key'], error: controller.errorMessage };
  } finally { await act(async () => renderer.unmount()); f.native.close(); }
}

test('characterization: with consent and no stored key, the compiled build key reaches the network', async () => {
  const result = await interpretWithConsentAndNoStoredKey();
  expect({ calls: result.calls, sentKey: result.sentKey }).toEqual({ calls: 1, sentKey: 'build-key' });
});

test.failing('acceptance: with consent and no stored key, no request is made and the user is asked to set the key', async () => {
  const result = await interpretWithConsentAndNoStoredKey();
  expect(result.calls).toBe(0);
  expect(result.error).toContain('Configura tu clave de Gemini en Ajustes');
});
