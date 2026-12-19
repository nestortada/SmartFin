// Phase 3 · 3.1 (D-G6) es-CO number format in the AI assistant. A fake model (fake fetch), never the real Gemini.
jest.mock('react-native-config', () => ({}));
import type { Account } from '../../src/modules/accounts';
import type { Category } from '../../src/modules/categories';
import { buildClarificationQuestions, normalizeAiCommandPlan, type AiPlanningContext } from '../../src/modules/transactions';
import { createGeminiCommandService } from '../../src/services';

const account: Account = {
  id: 'bank', balance: { amount: 0, currency: 'COP' }, createdAt: '2026-09-01T00:00:00.000Z', currency: 'COP',
  debtBalance: { amount: 0, currency: 'COP' }, institutionName: 'Banco Uno', name: 'Cuenta principal', status: 'active',
  type: 'bankAccount', updatedAt: '2026-09-01T00:00:00.000Z',
};
const category: Category = { color: '#123456', id: 'food', macroCategory: 'food', name: 'Comida', type: 'expense' };
const context: AiPlanningContext = { accounts: [account], categories: [category], subcategories: [], transactions: [] };

/** A fake Gemini that reads «10,005» as 10005 (case 4 of cierre-fase1b.md §7). */
const fakeModel = jest.fn(async () => ({
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: 'Gasto', actions: [{
    id: 'a1', entity: 'transaction', operation: 'create', fieldsJson: JSON.stringify({
      accountId: 'bank', amount: 10005, categoryId: 'food', date: '2026-12-19', description: 'Comida', transactionType: 'expense',
    }) }] }) }] } }] }),
  ok: true, status: 200,
})) as unknown as typeof fetch;

async function amountQuestions(text: string) {
  const interpreted = await createGeminiCommandService({ apiKey: 'test-key', fetcher: fakeModel })
    .interpret({ catalog: context, now: new Date('2026-12-19T15:00:00.000Z'), text, timeZone: 'America/Bogota' });
  const plan = normalizeAiCommandPlan(interpreted, context);
  return { amount: plan.actions[0]!.fields, questions: buildClarificationQuestions(plan, context, text).filter(q => q.field === 'amount') };
}

test('characterization: «gasté 10,005» reaches review as 10005 without an amount question', async () => {
  const { amount, questions } = await amountQuestions('gasté 10,005 en comida con Cuenta principal');
  expect(amount).toMatchObject({ amount: 10005 });
  expect(questions).toEqual([]);
});

test.failing('acceptance: «gasté 10,005» asks for the amount, offering $10.005 and another amount, without changing it', async () => {
  const { amount, questions } = await amountQuestions('gasté 10,005 en comida con Cuenta principal');
  expect(amount).toMatchObject({ amount: 10005 });
  expect(questions).toHaveLength(1);
  expect(questions[0]).toMatchObject({ allowCustom: true, options: [{ label: '$10.005', value: '10005' }], valueType: 'number' });
});
