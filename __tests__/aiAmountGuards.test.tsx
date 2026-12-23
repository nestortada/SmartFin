// Phase 3 · 3.5A (D-G6): defects received from 3.1 (board, row 3.5: pending 1, 2, 3 and 6; review findings (a), (b)
// and (c)). Acceptance tests promoted from __tests__/reproductions/aiAmountGuards.repro.tsx (commit 9b825c48), whose
// characterizations were removed. Synthetic data; fake fetch only (never the real Gemini). Pure planner tests, except
// point 2: real SQLite in Node through the controller.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { Account } from '../src/modules/accounts';
import { AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository } from '../src/modules/settings';
import {
  applyClarificationAnswer, buildClarificationQuestions, normalizeAiCommandPlan, type AiPlanningContext,
} from '../src/modules/transactions';
import { useAiAssistantController } from '../src/modules/transactions/hooks/useAiAssistantController';
import { readAiAmountAnswer } from '../src/modules/transactions/useCases/aiAmountFormat';
import { createGeminiCommandService } from '../src/services';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';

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
  const reply = jest.fn(async () => modelReply('creditCard', { bankName: 'Banco Uno', creditLimit: 5000000, name: 'Visa' }));
  const interpret = (text: string) => createGeminiCommandService({ enabled: true, apiKey: 'test-key', fetcher: reply as unknown as typeof fetch })
    .interpret({ catalog: context, now, text, timeZone: 'America/Bogota' });
  beforeEach(() => reply.mockClear());

  test('acceptance: «0,2899 EA» is a rate, not an amount, and the request is sent', async () => {
    await interpret('crea la tarjeta Visa del Banco Uno con cupo 5.000.000 y tasa 0,2899 EA');
    await interpret('tarjeta Visa con cupo 5.000.000 y tasa 2,1234 E.M.');
    expect(reply).toHaveBeenCalledTimes(2);
  });

  test('a number with more than two decimals and no rate marker is still rejected with D5 before the request', async () => {
    await expect(interpret('gasté 0,004 en mercado; tasa 0,2899 EA')).rejects.toThrow(D5);
    await expect(interpret('gasté 0,004 empanadas')).rejects.toThrow(D5);
    expect(reply).not.toHaveBeenCalled();
  });
});

describe('pending 3 and finding (b): the free amount field uses the readings of aiAmountFormat', () => {
  const text = 'gasté 10,50 en mercado con Cuenta principal';
  const answered = async (written: string) => {
    const planned = await plan(text, 'transaction', expense(1050)); // a misread: the guard asks with a free field
    const [question] = fieldQuestions(text, planned, 'amount');
    expect(question).toEqual(expect.objectContaining({ allowCustom: true, options: [] }));
    return (applyClarificationAnswer(planned, question!, written, context).actions[0]!.fields as { amount?: number }).amount;
  };

  test('acceptance: «50,000» and «0.004» have no valid single reading and the amount is asked again', async () => {
    await expect(answered('50,000')).rejects.toThrow('punto para miles y coma para decimales');
    await expect(answered('0.004')).rejects.toThrow('punto para miles y coma para decimales');
  });

  test('unambiguous answers keep their reading', async () => {
    expect(await answered('10,50')).toBe(10.5);
    expect(await answered('50.000')).toBe(50000);
  });

  test('the answer reading: one number with a single reading that meets D5; «$» allowed, rates and extra text not', () => {
    const readings: [string, number | undefined][] = [
      ['$ 50.000', 50000], ['2 millones', 2000000], ['50 mil', 50000], ['1500.50', 1500.5], ['10.05', 10.05], ['1250.5', 1250.5],
      ['50,000', undefined], ['0.004', undefined], ['0,004', undefined], ['1,250.50', undefined], ['15%', undefined],
      ['50.000 y 20.000', undefined], ['cincuenta', undefined], ['', undefined],
      ['0', undefined], ['-200.000', undefined], ['99999999999999999999', undefined],
    ];
    expect(readings.map(([written]) => [written, readAiAmountAnswer(written)])).toEqual(readings);
  });

  test('only a balance answer may be zero or negative, and it still needs at most two decimals', () => {
    const balances: [string, number | undefined][] = [
      ['0', 0], ['-0', 0], ['-200.000', -200000], ['$ 1.500,50', 1500.5], ['0,004', undefined], ['99999999999999999999', undefined],
    ];
    expect(balances.map(([written]) => [written, readAiAmountAnswer(written, true)])).toEqual(balances);
  });
});

describe('finding (a): an incidental number does not hide the ambiguous one', () => {
  test('acceptance: «10,000» can be read as 10, so the amount is asked even if «10 cuotas» matches', async () => {
    const text = 'compré en 10 cuotas, gasté 10,000 en mercado con Cuenta principal';
    expect(fieldQuestions(text, await plan(text, 'transaction', expense(10)), 'amount')).toEqual([expect.objectContaining({
      options: [{ label: '$10', value: '10' }, { label: '$10.000', value: '10000' }],
    })]);
  });
});

describe('pending 6 and finding (c): credit limit, initial balance and recurring income are guarded', () => {
  const cases: [string, string, string, Record<string, unknown>][] = [
    ['creditLimit', 'crea la tarjeta Visa del Banco Uno con cupo 2,500', 'creditCard', { bankName: 'Banco Uno', creditLimit: 2500, name: 'Visa' }],
    ['initialBalance', 'crea la cuenta Ahorro en Banco Uno con saldo inicial 10,005', 'debitAccount',
      { initialBalance: 10005, institutionName: 'Banco Uno', name: 'Ahorro', recurringIncomeEnabled: false }],
    ['initialBalance', 'crea la cuenta Ahorro en Banco Uno sobregirada en 10,005', 'debitAccount',
      { initialBalance: -10005, institutionName: 'Banco Uno', name: 'Ahorro', recurringIncomeEnabled: false }],
    ['recurringIncomeAmount', 'crea la cuenta Nómina en Banco Uno con saldo 0 y salario mensual de 3,500', 'debitAccount', {
      initialBalance: 0, institutionName: 'Banco Uno', name: 'Nómina', recurringIncomeAmount: 3500,
      recurringIncomeEnabled: true, recurringIncomeFrequency: 'monthly', recurringIncomeType: 'salary' }],
  ];

  test.each(cases)('acceptance: an ambiguous %s («%s») asks without changing the proposed value', async (field, text, entity, fields) => {
    const planned = await plan(text, entity, fields);
    expect(fieldQuestions(text, planned, field)).toEqual([expect.objectContaining({ allowCustom: true, valueType: 'number' })]);
    expect((planned.actions[0]!.fields as Record<string, unknown>)[field]).toBe(fields[field]);
  });

  test('an overdraft keeps its sign: the options are negative and choosing one stores the negative balance', async () => {
    const text = 'crea la cuenta Ahorro en Banco Uno sobregirada en 10,005';
    const planned = await plan(text, 'debitAccount', { initialBalance: -10005, institutionName: 'Banco Uno', name: 'Ahorro', recurringIncomeEnabled: false });
    const [question] = fieldQuestions(text, planned, 'initialBalance');
    expect(question?.options).toEqual([{ label: '-$10.005', value: '-10005' }]);
    const answered = applyClarificationAnswer(planned, question!, '-10005', context);
    expect((answered.actions[0]!.fields as { initialBalance?: number }).initialBalance).toBe(-10005);
  });

  test('a free answer may be zero or negative only for the initial balance', async () => {
    const cardText = 'crea la tarjeta Visa del Banco Uno con cupo 2,500';
    const card = await plan(cardText, 'creditCard', { bankName: 'Banco Uno', creditLimit: 2500, name: 'Visa' });
    const [limitQuestion] = fieldQuestions(cardText, card, 'creditLimit');
    for (const written of ['0', '-200.000']) {
      expect(() => applyClarificationAnswer(card, limitQuestion!, written, context)).toThrow('punto para miles y coma para decimales');
    }
    const accountText = 'crea la cuenta Ahorro en Banco Uno con saldo inicial 10,005';
    const savings = await plan(accountText, 'debitAccount', { initialBalance: 10005, institutionName: 'Banco Uno', name: 'Ahorro', recurringIncomeEnabled: false });
    const [balanceQuestion] = fieldQuestions(accountText, savings, 'initialBalance');
    const balance = (written: string) =>
      (applyClarificationAnswer(savings, balanceQuestion!, written, context).actions[0]!.fields as { initialBalance?: number }).initialBalance;
    expect([balance('0'), balance('-200.000')]).toEqual([0, -200000]);
  });

  test('unambiguous values, a zero balance and a negative balance written without the sign do not ask', async () => {
    const quiet: [string, string, string, Record<string, unknown>][] = [
      ['creditLimit', 'tarjeta Visa del Banco Uno con cupo 5.000.000', 'creditCard', { bankName: 'Banco Uno', creditLimit: 5000000, name: 'Visa' }],
      ['initialBalance', 'cuenta Ahorro en Banco Uno con saldo inicial 0', 'debitAccount',
        { initialBalance: 0, institutionName: 'Banco Uno', name: 'Ahorro', recurringIncomeEnabled: false }],
      ['initialBalance', 'cuenta Ahorro en Banco Uno sobregirada en 200.000', 'debitAccount',
        { initialBalance: -200000, institutionName: 'Banco Uno', name: 'Ahorro', recurringIncomeEnabled: false }],
      ['recurringIncomeAmount', 'cuenta Nómina en Banco Uno con salario mensual de 3.500.000', 'debitAccount', {
        institutionName: 'Banco Uno', name: 'Nómina', recurringIncomeAmount: 3500000,
        recurringIncomeEnabled: true, recurringIncomeFrequency: 'monthly', recurringIncomeType: 'salary' }],
    ];
    for (const [field, text, entity, fields] of quiet) expect(fieldQuestions(text, await plan(text, entity, fields), field)).toEqual([]);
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

  async function answerThenCorrect(correction: string, correctedAmount: number) {
    const f = await financialIntegrityFixture({ managed: true });
    await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
    globalThis.fetch = jest.fn()
      .mockResolvedValueOnce(modelReply('transaction', expense(10005)))
      .mockResolvedValueOnce(modelReply('transaction', expense(correctedAmount))) as unknown as typeof fetch;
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
      await act(async () => { controller.setInput(correction); });
      await act(async () => { await controller.reviseDraft(); });
      expect(controller.errorMessage).toBeUndefined();
      expect((controller.draft!.plan.actions[0]!.fields as { amount?: number }).amount).toBe(correctedAmount);
      return controller.questions.filter(question => question.field === 'amount');
    } finally {
      await act(async () => renderer.unmount());
      f.native.close();
    }
  }

  test('acceptance: the corrected amount goes through the guard again', async () => {
    expect(await answerThenCorrect('no, eran 10,050', 10050)).toEqual([expect.objectContaining({
      options: [{ label: '$10,05', value: '10.05' }, { label: '$10.050', value: '10050' }],
    })]);
  });

  test('a correction that does not touch the answered amount does not ask it again', async () => {
    expect(await answerThenCorrect('no, la descripción era Almacén', 10005)).toEqual([]);
  });
});
