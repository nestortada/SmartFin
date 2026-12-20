// Phase 3 · 3.5A (D-G6): defects received from 3.1 (board, row 3.5: pending 1, 2, 3 and 6; review findings (a), (b)
// and (c)). Each point has a characterization of today's behavior and a `test.failing` acceptance test. Synthetic data;
// fake fetch only (never the real Gemini). Pure planner tests, except point 2: real SQLite in Node through the controller.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { Account } from '../../src/modules/accounts';
import { AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository } from '../../src/modules/settings';
import {
  applyClarificationAnswer, buildClarificationQuestions, normalizeAiCommandPlan, type AiPlanningContext,
} from '../../src/modules/transactions';
import { useAiAssistantController } from '../../src/modules/transactions/hooks/useAiAssistantController';
import { createGeminiCommandService } from '../../src/services';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from '../helpers/financialIntegrityFixture';
import { installFakeSecretsModule } from '../helpers/fakeSecretsModule';

const account: Account = {
  id: 'bank', balance: { amount: 0, currency: 'COP' }, createdAt: '2026-09-01T00:00:00.000Z', currency: 'COP',
  debtBalance: { amount: 0, currency: 'COP' }, institutionName: 'Banco Uno', name: 'Cuenta principal', status: 'active',
  type: 'bankAccount', updatedAt: '2026-09-01T00:00:00.000Z',
};
const context: AiPlanningContext = { accounts: [account], categories: [], subcategories: [], transactions: [] };
const now = new Date('2026-12-19T15:00:00.000Z');
const D5 = 'El importe debe ser mayor que cero y tener como máximo dos decimales.';

function modelReply(entity: string, fields: Record<string, unknown>) {
  return {
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: 'Plan', actions: [{
      id: 'a1', entity, operation: 'create', fieldsJson: JSON.stringify(fields) }] }) }] } }] }),
    ok: true, status: 200,
  };
}

async function plan(text: string, entity: string, fields: Record<string, unknown>) {
  const fetcher = jest.fn(async () => modelReply(entity, fields)) as unknown as typeof fetch;
  const interpreted = await createGeminiCommandService({ enabled: true, apiKey: 'test-key', fetcher })
    .interpret({ catalog: context, now, text, timeZone: 'America/Bogota' });
  return normalizeAiCommandPlan(interpreted, context);
}

const expense = (amount: number) =>
  ({ accountId: 'bank', amount, date: '2026-12-19', description: 'Mercado', transactionType: 'expense' });
const fieldQuestions = (text: string, planned: Awaited<ReturnType<typeof plan>>, field: string) =>
  buildClarificationQuestions(planned, context, text).filter(question => question.field === field);

describe('pending 1: a rate with a comma and more than two decimals', () => {
  const text = 'crea la tarjeta Visa del Banco Uno con cupo 5.000.000 y tasa 0,2899 EA';
  const reply = jest.fn(async () => modelReply('creditCard', { bankName: 'Banco Uno', creditLimit: 5000000, name: 'Visa' }));
  const interpret = () => createGeminiCommandService({ enabled: true, apiKey: 'test-key', fetcher: reply as unknown as typeof fetch })
    .interpret({ catalog: context, now, text, timeZone: 'America/Bogota' });
  beforeEach(() => reply.mockClear());

  test('characterization: «0,2899 EA» is rejected with the D5 message before the request', async () => {
    await expect(interpret()).rejects.toThrow(D5);
    expect(reply).not.toHaveBeenCalled();
  });

  test.failing('acceptance: «0,2899 EA» is a rate, not an amount, and the request is sent', async () => {
    await interpret();
    expect(reply).toHaveBeenCalledTimes(1);
  });
});

describe('pending 3 and finding (b): the free amount field uses the readings of aiAmountFormat', () => {
  const text = 'gasté 10,50 en mercado con Cuenta principal';
  const freeQuestion = async () => {
    const planned = await plan(text, 'transaction', expense(1050)); // a misread: the guard asks with a free field
    const [question] = fieldQuestions(text, planned, 'amount');
    expect(question).toEqual(expect.objectContaining({ allowCustom: true, options: [] }));
    return { planned, question: question! };
  };
  const answered = async (written: string) => {
    const { planned, question } = await freeQuestion();
    return (applyClarificationAnswer(planned, question, written, context).actions[0]!.fields as { amount?: number }).amount;
  };

  test('characterization: «50,000» is read as 50 and «0.004» as 4, without asking again', async () => {
    expect(await answered('50,000')).toBe(50);
    expect(await answered('0.004')).toBe(4);
  });

  test.failing('acceptance: «50,000» and «0.004» have no valid single reading and the amount is asked again', async () => {
    await expect(answered('50,000')).rejects.toThrow();
    await expect(answered('0.004')).rejects.toThrow();
  });

  test('unambiguous answers keep their reading (today and after the fix)', async () => {
    expect(await answered('10,50')).toBe(10.5);
    expect(await answered('50.000')).toBe(50000);
  });
});

describe('finding (a): an incidental number hides the ambiguous one', () => {
  const text = 'compré en 10 cuotas, gasté 10,000 en mercado con Cuenta principal';

  test('characterization: with the model returning 10 there is no amount question', async () => {
    expect(fieldQuestions(text, await plan(text, 'transaction', expense(10)), 'amount')).toEqual([]);
  });

  test.failing('acceptance: «10,000» can be read as 10, so the amount is asked', async () => {
    expect(fieldQuestions(text, await plan(text, 'transaction', expense(10)), 'amount')).toEqual([expect.objectContaining({
      options: [{ label: '$10', value: '10' }, { label: '$10.000', value: '10000' }],
    })]);
  });
});

describe('pending 6 and finding (c): credit limit, initial balance and recurring income have no guard', () => {
  const cases: [string, string, string, Record<string, unknown>][] = [
    ['creditLimit', 'crea la tarjeta Visa del Banco Uno con cupo 2,500', 'creditCard', { bankName: 'Banco Uno', creditLimit: 2500, name: 'Visa' }],
    ['initialBalance', 'crea la cuenta Ahorro en Banco Uno con saldo inicial 10,005', 'debitAccount',
      { initialBalance: 10005, institutionName: 'Banco Uno', name: 'Ahorro', recurringIncomeEnabled: false }],
    ['recurringIncomeAmount', 'crea la cuenta Nómina en Banco Uno con saldo 0 y salario mensual de 3,500', 'debitAccount', {
      initialBalance: 0, institutionName: 'Banco Uno', name: 'Nómina', recurringIncomeAmount: 3500,
      recurringIncomeEnabled: true, recurringIncomeFrequency: 'monthly', recurringIncomeType: 'salary' }],
  ];

  test.each(cases)('characterization: an ambiguous %s does not ask', async (field, text, entity, fields) => {
    expect(fieldQuestions(text, await plan(text, entity, fields), field)).toEqual([]);
  });

  test.failing.each(cases)('acceptance: an ambiguous %s asks without changing the proposed value', async (field, text, entity, fields) => {
    const planned = await plan(text, entity, fields);
    expect(fieldQuestions(text, planned, field)).toEqual([expect.objectContaining({ allowCustom: true, valueType: 'number' })]);
    expect((planned.actions[0]!.fields as Record<string, unknown>)[field]).toBe(fields[field]);
  });
});

describe('pending 2: a correction after the amount was answered', () => {
  const realFetch = globalThis.fetch;
  let secrets: ReturnType<typeof installFakeSecretsModule>;
  beforeEach(() => {
    secrets = installFakeSecretsModule('test-key');
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
    jest.setSystemTime(FINANCIAL_TEST_DATE);
  });
  afterEach(() => { globalThis.fetch = realFetch; secrets.uninstall(); jest.useRealTimers(); });

  async function answerThenCorrect() {
    const f = await financialIntegrityFixture({ managed: true });
    await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
    globalThis.fetch = jest.fn()
      .mockResolvedValueOnce(modelReply('transaction', expense(10005)))
      .mockResolvedValueOnce(modelReply('transaction', expense(10050))) as unknown as typeof fetch;
    let controller!: ReturnType<typeof useAiAssistantController>;
    function Probe() { controller = useAiAssistantController(f.database, jest.fn()); return null; }
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Probe />); });
    try {
      await act(async () => { controller.setInput('gasté 10,005 en mercado con Banco'); });
      await act(async () => { await controller.submit(); });
      const asked = controller.questions.find(question => question.field === 'amount');
      expect(asked?.options).toEqual([{ label: '$10.005', value: '10005' }]);
      await act(async () => { await controller.answerQuestion(asked!, '10005'); });
      expect(controller.questions.filter(question => question.field === 'amount')).toEqual([]);
      await act(async () => { controller.setInput('no, eran 10,050'); });
      await act(async () => { await controller.reviseDraft(); });
      expect(controller.errorMessage).toBeUndefined();
      expect((controller.draft!.plan.actions[0]!.fields as { amount?: number }).amount).toBe(10050);
      return controller.questions.filter(question => question.field === 'amount');
    } finally {
      await act(async () => renderer.unmount());
      f.native.close();
    }
  }

  test('characterization: the corrected amount 10050 from «10,050» is not checked again', async () => {
    expect(await answerThenCorrect()).toEqual([]);
  });

  test.failing('acceptance: the corrected amount goes through the guard again', async () => {
    expect(await answerThenCorrect()).toEqual([expect.objectContaining({
      options: [{ label: '$10,05', value: '10.05' }, { label: '$10.050', value: '10050' }],
    })]);
  });
});
