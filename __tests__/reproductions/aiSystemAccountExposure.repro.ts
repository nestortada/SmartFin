// Phase 3 · 3.2 (D-G4, point 7(b)): «Tarjeta por clasificar» is sent to Gemini and offered by the planner.
// Fake fetch only (never the real Gemini); synthetic catalog.
jest.mock('react-native-config', () => ({}));
import type { Account } from '../../src/modules/accounts';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID } from '../../src/modules/accounts/useCases/systemAccounts';
import { buildClarificationQuestions, type AiCommandPlan, type AiPlanningContext } from '../../src/modules/transactions';
import { createGeminiCommandService } from '../../src/services';

const base = { balance: { amount: 0, currency: 'COP' as const }, createdAt: '2026-09-01T00:00:00.000Z', currency: 'COP' as const,
  status: 'active' as const, type: 'bankAccount' as const, updatedAt: '2026-09-01T00:00:00.000Z' };
const accounts: Account[] = [
  { ...base, id: 'bank', name: 'Cuenta principal' },
  { ...base, id: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID, name: 'Tarjeta por clasificar' },
];
const context: AiPlanningContext = { accounts, categories: [], subcategories: [], transactions: [] };

async function exposure() {
  const fetcher = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{
    text: JSON.stringify({ summary: 'Gasto', actions: [{ id: 'a1', entity: 'transaction', operation: 'create', fieldsJson: '{}' }] }) }] } }] }) }));
  await createGeminiCommandService({ apiKey: 'test-key', fetcher: fetcher as unknown as typeof fetch })
    .interpret({ catalog: context, now: new Date('2026-12-19T15:00:00.000Z'), text: 'gasté 50.000', timeZone: 'America/Bogota' });
  const body = String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body);
  const plan: AiCommandPlan = { actions: [{ entity: 'transaction', fields: { amount: 50000, transactionType: 'expense' }, id: 'a1', operation: 'create' }],
    answeredFields: [], summary: 'Gasto', version: 1 };
  const offered = buildClarificationQuestions(plan, context, 'gasté 50.000')
    .find(question => question.field === 'accountId')?.options.map(option => option.value) ?? [];
  return { offered, sent: body.includes(UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID) };
}

test('characterization: the system account is sent in the catalog and offered as an account option', async () => {
  expect(await exposure()).toEqual({ offered: ['bank', UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID], sent: true });
});

test.failing('acceptance: the system account is neither sent nor offered', async () => {
  expect(await exposure()).toEqual({ offered: ['bank'], sent: false });
});
