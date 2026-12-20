// Phase 3 · 3.1 (D-G6): the reading table approved by the owner on 2026-12-19, end to end through the service with a
// fake model (fake fetch, never the real Gemini), normalization and the clarification questions. Pure, no SQLite.
jest.mock('react-native-config', () => ({}));
import type { Account } from '../src/modules/accounts';
import type { Category } from '../src/modules/categories';
import {
  applyClarificationAnswer, buildClarificationQuestions, normalizeAiCommandPlan, type AiPlanningContext,
} from '../src/modules/transactions';
import { buildGeminiPrompt, createGeminiCommandService } from '../src/services';

const account: Account = {
  id: 'bank', balance: { amount: 0, currency: 'COP' }, createdAt: '2026-09-01T00:00:00.000Z', currency: 'COP',
  debtBalance: { amount: 0, currency: 'COP' }, institutionName: 'Banco Uno', name: 'Cuenta principal', status: 'active',
  type: 'bankAccount', updatedAt: '2026-09-01T00:00:00.000Z',
};
const category: Category = { color: '#123456', id: 'food', macroCategory: 'food', name: 'Comida', type: 'expense' };
const context: AiPlanningContext = { accounts: [account], categories: [category], subcategories: [], transactions: [] };
const now = new Date('2026-12-19T15:00:00.000Z');

function fakeModel(amount: number, entity: 'transaction' | 'subscription' = 'transaction') {
  const fields = entity === 'transaction'
    ? { accountId: 'bank', amount, categoryId: 'food', date: '2026-12-19', description: 'Comida', transactionType: 'expense' }
    : { amount, anchorDate: '2026-12-19', name: 'Streaming', periodicity: 'monthly' };
  return jest.fn(async () => ({
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: 'Plan', actions: [{
      id: 'a1', entity, operation: 'create', fieldsJson: JSON.stringify(fields) }] }) }] } }] }),
    ok: true, status: 200,
  })) as unknown as typeof fetch & jest.Mock;
}

async function interpret(written: string, modelAmount: number, entity: 'transaction' | 'subscription' = 'transaction') {
  const text = `gasté ${written} en comida con Cuenta principal`;
  const fetcher = fakeModel(modelAmount, entity);
  const plan = normalizeAiCommandPlan(
    await createGeminiCommandService({ enabled: true, apiKey: 'test-key', fetcher }).interpret({ catalog: context, now, text, timeZone: 'America/Bogota' }),
    context,
  );
  const questions = buildClarificationQuestions(plan, context, text).filter(question => question.field === 'amount');
  return { amount: (plan.actions[0]!.fields as { amount?: number }).amount, plan, questions, text };
}

// [written by the user, approved reading (what the fake model returns)]
const notAsked: [string, number][] = [
  ['50.000', 50000], ['1.250,50', 1250.5], ['10,50', 10.5], ['10.5', 10.5], ['1.500.000', 1500000],
  ['2 millones', 2000000], ['50 mil', 50000], ['50k', 50000], ['$ 50.000', 50000], ['50000', 50000],
  ['1.500', 1500], ['1500.50', 1500.5], ['2,5 millones', 2500000], ['2.5 millones', 2500000], ['1,5k', 1500],
];

test.each(notAsked)('«%s» is read as %d without an amount question', async (written, reading) => {
  const { amount, questions } = await interpret(written, reading);
  expect(amount).toBe(reading);
  expect(questions).toEqual([]);
});

// [written, model amount, options offered]. The «10,005» row is the acceptance test of the 3.1 reproduction
// (__tests__/reproductions/aiNumberFormat.repro.ts, commit 1f6d73d3), promoted here; its characterization was removed.
const asked: [string, number, { label: string; value: string }[]][] = [
  ['50,000', 50000, [{ label: '$50', value: '50' }, { label: '$50.000', value: '50000' }]],
  ['1,250.50', 1250.5, [{ label: '$1.250,50', value: '1250.5' }]],
  ['10,005', 10005, [{ label: '$10.005', value: '10005' }]],
  ['1.25.000', 125000, []],
];

test.each(asked)('«%s» asks for the amount without changing the proposed %d', async (written, modelAmount, options) => {
  const { amount, questions } = await interpret(written, modelAmount);
  expect(amount).toBe(modelAmount);
  expect(questions).toEqual([expect.objectContaining({
    allowCustom: true, id: 'a1.amount', options, valueType: 'number',
    prompt: options.length > 0 ? expect.stringContaining('se puede leer de más de una forma') : expect.stringContaining('no coincide'),
  })]);
});

// A model that misreads an unambiguous number is caught: [written, misread amount]
const misread: [string, number][] = [['10,50', 1050], ['1.500', 1.5], ['2,5 millones', 25000000], ['1,5k', 15000], ['50 mil', 50], ['50.000', 50]];

test.each(misread)('«%s» misread as %d asks with a free field and keeps the proposed amount', async (written, modelAmount) => {
  const { amount, questions } = await interpret(written, modelAmount);
  expect(amount).toBe(modelAmount);
  expect(questions).toEqual([expect.objectContaining({ allowCustom: true, options: [], prompt: expect.stringContaining('no coincide'), valueType: 'number' })]);
});

test('«0,004» is rejected with the D5 message before any request, whatever the model would return', async () => {
  const fetcher = fakeModel(4);
  await expect(createGeminiCommandService({ enabled: true, apiKey: 'test-key', fetcher })
    .interpret({ catalog: context, now, text: 'gasté 0,004 en comida', timeZone: 'America/Bogota' }))
    .rejects.toThrow('El importe debe ser mayor que cero y tener como máximo dos decimales.');
  await expect(createGeminiCommandService({ enabled: true, apiKey: 'test-key', fetcher }).revise({
    catalog: context, clarificationHistory: [], correction: 'mejor 0,004', currentPlan: { actions: [], answeredFields: [], summary: '', version: 1 },
    now, text: 'mejor 0,004', timeZone: 'America/Bogota',
  })).rejects.toThrow('El importe debe ser mayor que cero y tener como máximo dos decimales.');
  expect(fetcher).not.toHaveBeenCalled();
});


test('the answer is the only thing that changes the amount, and the question is not asked again', async () => {
  const { plan, questions, text } = await interpret('10,005', 10005);
  const amountQuestions = (answered: typeof plan) =>
    buildClarificationQuestions(answered, context, text).filter(question => question.field === 'amount');
  const chosen = normalizeAiCommandPlan(applyClarificationAnswer(plan, questions[0]!, '10005', context), context);
  expect((chosen.actions[0]!.fields as { amount?: number }).amount).toBe(10005);
  expect(amountQuestions(chosen)).toEqual([]);
  const other = normalizeAiCommandPlan(applyClarificationAnswer(plan, questions[0]!, '10,50', context), context);
  expect((other.actions[0]!.fields as { amount?: number }).amount).toBe(10.5);
  expect(amountQuestions(other)).toEqual([]);
});

test('subscription amounts go through the same guard', async () => {
  expect((await interpret('10,005', 10005, 'subscription')).questions).toEqual([expect.objectContaining({ options: [{ label: '$10.005', value: '10005' }] })]);
  expect((await interpret('50.000', 50000, 'subscription')).questions).toEqual([]);
});

test('zero and percentages with many decimals are not rejected as amounts: only more than two decimals are', async () => {
  for (const text of ['crea la cuenta Ahorro con saldo inicial 0,00', 'tarjeta Visa con tasa 1,2345% y gasté 50.000']) {
    const fetcher = fakeModel(50000);
    await createGeminiCommandService({ enabled: true, apiKey: 'test-key', fetcher }).interpret({ catalog: context, now, text, timeZone: 'America/Bogota' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
  const { text, plan } = await interpret('el 15% de 200.000', 15);
  expect(buildClarificationQuestions(plan, context, text).filter(question => question.field === 'amount')).toHaveLength(1);
});

test('a text without digits is not checked, and other numbers of the text do not ask', async () => {
  expect((await interpret('cincuenta mil', 50000)).questions).toEqual([]);
  const { questions } = await interpret('50.000 el 19/12 a las 10:00 en 3 cuotas', 50000);
  expect(questions).toEqual([]);
});

test('the prompt states the es-CO convention (changes of 3.1 to the interpretation prompt)', () => {
  const prompt = buildGeminiPrompt({ catalog: { accounts: [], categories: [], subcategories: [] }, now, text: 'gasté 10,005', timeZone: 'America/Bogota' });
  expect(prompt).toContain('el punto separa miles y la coma separa decimales');
  expect(prompt).toContain('amount es un número JSON sin separadores de miles');
});
