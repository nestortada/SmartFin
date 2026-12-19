// Phase 3 · 3.3A (D-G1, D-G2): with no consent stored, the default service and the controller still reach the network.
// Fake global fetch only (never the real Gemini); a build key is mocked so the missing-key check cannot hide the call.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-config', () => ({ GEMINI_API_KEY: 'test-key' }));
import React from 'react';
import { act, create } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from '../helpers/financialIntegrityFixture';
import { useAiAssistantController } from '../../src/modules/transactions/hooks/useAiAssistantController';
import { createSqliteAiDraftRepository } from '../../src/modules/transactions/repositories/sqliteAiDraftRepository';
import type { AiCommandDraft } from '../../src/modules/transactions/types';
import { createGeminiCommandService } from '../../src/services';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

async function networkCallsWithoutConsent() {
  // 429 fails fast with a single attempt: one call per entry point that reaches the network.
  const fetchSpy = jest.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  const input = { catalog: { accounts: [], categories: [], subcategories: [], transactions: [] },
    now: FINANCIAL_TEST_DATE, text: 'gasté 50.000 en comida', timeZone: 'America/Bogota' };
  await createGeminiCommandService().interpret(input).catch(() => undefined);
  const service = fetchSpy.mock.calls.length;

  const f = await financialIntegrityFixture({ managed: true });
  const draft: AiCommandDraft = { id: 'local', rawInput: 'Comida', phase: 'review', messages: [], clarificationHistory: [],
    createdAt: FINANCIAL_TEST_DATE.toISOString(), updatedAt: FINANCIAL_TEST_DATE.toISOString(),
    plan: { version: 1, summary: 'Comida', answeredFields: [], actions: [{ id: 'a1', entity: 'transaction', operation: 'create',
      fields: { amount: 50000, transactionType: 'expense', accountId: 'bank', date: '2026-10-11', merchantName: 'Comida' } }] } };
  await createSqliteAiDraftRepository(f.database).saveActiveDraft(draft);
  let controller!: ReturnType<typeof useAiAssistantController>;
  function Probe() { controller = useAiAssistantController(f.database, jest.fn()); return null; }
  const renderer = await act(async () => create(<Probe />));
  try {
    await act(async () => { controller.setInput('gasté 50.000 en comida'); });
    await act(async () => { await controller.submit(); });
    const interpret = fetchSpy.mock.calls.length - service;
    await act(async () => { controller.setInput('mejor 40.000'); });
    await act(async () => { await controller.reviseDraft(); });
    const revise = fetchSpy.mock.calls.length - service - interpret;
    return { interpret, revise, service };
  } finally { await act(async () => renderer.unmount()); f.native.close(); }
}

test('characterization: without consent the default service, interpret and revise each call fetch', async () => {
  expect(await networkCallsWithoutConsent()).toEqual({ interpret: 1, revise: 1, service: 1 });
});

test.failing('acceptance: without consent no entry point calls fetch', async () => {
  expect(await networkCallsWithoutConsent()).toEqual({ interpret: 0, revise: 0, service: 0 });
});
