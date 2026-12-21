// Phase 3 · 3.5B: planner, Gemini error messages and amount readers, points (d) to (h) of the owner's brief
// (2026-12-20). Acceptance tests promoted from __tests__/reproductions/aiPlanner3_5B.repro.ts (commit 61228a34); the tests
// not marked as acceptance pin what already held. Synthetic data; pure planner tests and a fake fetch (never the real Gemini).
import type { Account } from '../src/modules/accounts';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID } from '../src/modules/accounts/useCases/systemAccounts';
import {
  applyClarificationAnswer, buildClarificationQuestions, buildEditableFields, normalizeAiCommandPlan, updateAiActionField,
  type AiCommandPlan, type AiPlanningContext, type Transaction,
} from '../src/modules/transactions';
import { readAiAmountAnswer } from '../src/modules/transactions/useCases/aiAmountFormat';
import { createGeminiCommandService } from '../src/services';

const base = {
  balance: { amount: 0, currency: 'COP' as const }, createdAt: '2026-09-01T00:00:00.000Z', currency: 'COP' as const,
  debtBalance: { amount: 0, currency: 'COP' as const }, updatedAt: '2026-09-01T00:00:00.000Z',
};
const bank: Account = { ...base, id: 'bank', institutionName: 'Banco Uno', name: 'Cuenta principal', status: 'active', type: 'bankAccount' };
const closed: Account = { ...base, id: 'old', institutionName: 'Banco Dos', name: 'Cuenta vieja', status: 'closed', type: 'bankAccount' };
const system: Account = { ...base, id: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID, name: 'Tarjeta por clasificar', status: 'active', type: 'bankAccount' };
const legacy = {
  accountId: system.id, amount: { amount: 80000, currency: 'COP' }, createdAt: '2026-10-01T00:00:00.000Z', date: '2026-10-01',
  description: 'Compra antigua', id: 'legacy', type: 'expense', updatedAt: '2026-10-01T00:00:00.000Z',
} as unknown as Transaction;
const legacyOnClosed = { ...legacy, accountId: closed.id, description: 'Compra cuenta vieja', id: 'legacy-closed' } as Transaction;
const legacyTransfer = {
  ...legacy, accountId: bank.id, description: 'Traslado antiguo', id: 'legacy-transfer', targetAccountId: closed.id, type: 'internalTransfer',
} as Transaction;
const context: AiPlanningContext = {
  accounts: [bank, closed, system], categories: [], subcategories: [], transactions: [legacy, legacyOnClosed, legacyTransfer],
};

const planOf = (action: Record<string, unknown>): AiCommandPlan =>
  ({ actions: [{ id: 'a1', ...action }], answeredFields: [], summary: 'Plan' }) as unknown as AiCommandPlan;
const fieldsOf = (plan: AiCommandPlan) => plan.actions[0]!.fields as Record<string, unknown>;
const createExpense = (fields: Record<string, unknown>) => planOf({ entity: 'transaction', operation: 'create', fields: {
  amount: 50000, date: '2026-12-19', description: 'Mercado', transactionType: 'expense', ...fields } });

describe('(d) creating resolves accounts by name without system or closed accounts; editing keeps the current one', () => {
  test.each([
    ['the system account by name', { accountName: 'Tarjeta por clasificar' }],
    ['the system account by id', { accountId: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID }],
    ['a closed account by name', { accountName: 'Cuenta vieja' }],
    ['a closed account by id', { accountId: 'old' }],
  ])('acceptance: a new movement with %s is left without account and asks for it', (_label, fields) => {
    const plan = normalizeAiCommandPlan(createExpense(fields), context);
    expect(fieldsOf(plan).accountId).toBeUndefined();
    expect(buildClarificationQuestions(plan, context, 'gasté 50.000').map(question => question.field)).toContain('accountId');
  });

  test('acceptance: a new subscription never resolves to the system account', () => {
    const plan = normalizeAiCommandPlan(planOf({ entity: 'subscription', operation: 'create', fields: {
      accountName: 'Tarjeta por clasificar', amount: 38900, name: 'Netflix' } }), context);
    expect(fieldsOf(plan).accountId).toBeUndefined();
  });

  test('acceptance: a written answer «Tarjeta por clasificar» to the account question is not resolved to it', () => {
    const plan = normalizeAiCommandPlan(createExpense({}), context);
    const question = buildClarificationQuestions(plan, context, 'gasté 50.000').find(item => item.field === 'accountId')!;
    const answered = fieldsOf(applyClarificationAnswer(plan, question, 'Tarjeta por clasificar', context));
    expect(answered.accountId).toBeUndefined();
    expect(answered.pendingAccountName).toBe('Tarjeta por clasificar');
  });

  test.each([['legacy', system.id], ['legacy-closed', closed.id]])('editing movement %s keeps its current account', (targetId, accountId) => {
    const plan = normalizeAiCommandPlan(planOf({ entity: 'transaction', operation: 'update', targetId, fields: {
      accountId, amount: 90000, transactionType: 'expense' } }), context);
    expect(fieldsOf(plan).accountId).toBe(accountId);
    const field = buildEditableFields(plan.actions[0]!, plan, context).find(item => item.field === 'accountId')!;
    expect(field.options.find(option => option.value === accountId)?.label).toBe(context.accounts.find(item => item.id === accountId)!.name);
  });

  test.each([
    ['the system account by name', { targetAccountName: 'Tarjeta por clasificar' }],
    ['a closed account by id', { targetAccountId: 'old' }],
  ])('a new transfer to %s is left without target account', (_label, fields) => {
    const plan = normalizeAiCommandPlan(createExpense({ accountId: 'bank', transactionType: 'internalTransfer', ...fields }), context);
    expect(fieldsOf(plan).targetAccountId).toBeUndefined();
  });

  test('editing a transfer keeps its current closed target account', () => {
    const plan = normalizeAiCommandPlan(planOf({ entity: 'transaction', operation: 'update', targetId: 'legacy-transfer', fields: {
      accountId: 'bank', amount: 90000, targetAccountId: closed.id, transactionType: 'internalTransfer' } }), context);
    expect(fieldsOf(plan).targetAccountId).toBe(closed.id);
  });

  test.each([
    ['legacy', { accountName: 'Cuenta vieja' }],
    ['legacy', { accountId: 'old' }],
    ['legacy-closed', { accountName: 'Tarjeta por clasificar' }],
  ])('editing movement %s cannot move it to another system or closed account (%o)', (targetId, fields) => {
    const plan = normalizeAiCommandPlan(planOf({ entity: 'transaction', operation: 'update', targetId, fields: {
      amount: 90000, transactionType: 'expense', ...fields } }), context);
    expect(fieldsOf(plan).accountId).toBeUndefined();
  });

  test('an active account by name still resolves', () => {
    expect(fieldsOf(normalizeAiCommandPlan(createExpense({ accountName: 'Cuenta principal' }), context)).accountId).toBe('bank');
  });
});

// The assistant only creates subscriptions and the controller normalizes every plan, so by (d) a system account never
// stays on one: the review shows no bare id, it asks for the account (financial review of 3.5B, finding 1).
describe('(e) a subscription linked to the system account never shows a bare id in review', () => {
  test('acceptance: the normalized plan drops the system account, asks for one and never offers it', () => {
    const plan = normalizeAiCommandPlan(planOf({ entity: 'subscription', operation: 'create', fields: {
      accountId: UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID, amount: 38900, name: 'Netflix' } }), context);
    const field = buildEditableFields(plan.actions[0]!, plan, context).find(item => item.field === 'accountId')!;
    expect(field.value).toBe('__none__');
    expect(field.options.find(option => option.value === '__none__')?.label).toBe('Sin cuenta asignada');
    expect(field.options.map(option => option.value)).not.toContain(UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID);
    expect(buildClarificationQuestions(plan, context, 'suscripción Netflix').map(question => question.field)).toContain('accountId');
  });
});

describe('(f) Gemini 400 with API_KEY_INVALID', () => {
  const KEY = 'AIzaSyntheticKey-3-5B';
  const TEXT = 'gasté 50.000 en mercado';
  const failing = (body: unknown) => jest.fn(async () => ({
    json: async () => (typeof body === 'string' ? JSON.parse(body) as unknown : body), ok: false, status: 400,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  })) as unknown as typeof fetch;
  const echo = (reason: string) => ({ error: { code: 400, details: [{
    '@type': 'type.googleapis.com/google.rpc.ErrorInfo', domain: 'googleapis.com', metadata: { key: KEY, request: TEXT }, reason,
  }], message: `API key not valid: ${KEY}. Request: ${TEXT}`, status: 'INVALID_ARGUMENT' } });
  const run = (fetcher: typeof fetch) => createGeminiCommandService({ apiKey: KEY, enabled: true, fetcher })
    .interpret({ catalog: { accounts: [bank], categories: [], subcategories: [] }, now: new Date('2026-12-19T15:00:00.000Z'), text: TEXT, timeZone: 'America/Bogota' });
  const caught = async (fetcher: typeof fetch) => { try { await run(fetcher); } catch (error) { return error as Error; } throw new Error('no error'); };
  let logs: jest.SpyInstance[];
  beforeEach(() => { logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map(level => jest.spyOn(console, level).mockImplementation(() => undefined)); });
  afterEach(() => logs.forEach(spy => spy.mockRestore()));

  test('acceptance: the reason API_KEY_INVALID gives the key message, and the body never leaks', async () => {
    const error = await caught(failing(echo('API_KEY_INVALID')));
    expect(error.message).toBe('Gemini rechazó la clave. Revisa tu clave de Gemini en Ajustes.');
    expect(`${error.message} ${error.stack ?? ''} ${JSON.stringify(error)}`).not.toMatch(/AIzaSynthetic|mercado|INVALID_ARGUMENT/);
    logs.forEach(spy => expect(spy).not.toHaveBeenCalled());
  });

  test.each([
    ['another reason', echo('API_KEY_SERVICE_BLOCKED')],
    ['the reason only in the message text', { error: { message: `API_KEY_INVALID ${KEY} ${TEXT}` } }],
    ['a body that is not JSON', `<html>${KEY} ${TEXT}</html>`],
  ])('any other 400 (%s) keeps the current message, without the body', async (_label, body) => {
    const error = await caught(failing(body));
    expect(error.message).toBe('Gemini rechazó la solicitud (HTTP 400).');
    expect(`${error.message} ${error.stack ?? ''} ${JSON.stringify(error)}`).not.toMatch(/AIzaSynthetic|mercado|INVALID_ARGUMENT/);
    logs.forEach(spy => expect(spy).not.toHaveBeenCalled());
  });

  test('a 400 body that fails to read keeps the generic message and is not retried', async () => {
    const fetcher = jest.fn(async () => ({
      json: async () => { throw new TypeError(`body ${KEY} ${TEXT}`); }, ok: false, status: 400,
    })) as unknown as typeof fetch;
    const error = await caught(fetcher);
    expect(error.message).toBe('Gemini rechazó la solicitud (HTTP 400).');
    expect(`${error.message} ${error.stack ?? ''} ${JSON.stringify(error)}`).not.toMatch(/AIzaSynthetic|mercado/);
    expect(fetcher).toHaveBeenCalledTimes(1);
    logs.forEach(spy => expect(spy).not.toHaveBeenCalled());
  });
});

describe('(g) the management fee reads like the other amounts, in answers and in review edits', () => {
  const card = () => normalizeAiCommandPlan(planOf({ entity: 'creditCard', operation: 'create', fields: {
    bankName: 'Banco Uno', closingDay: 10, creditLimit: 5000000, name: 'Visa', paymentDay: 25 } }), context);
  const answer = (written: string) => {
    const plan = card();
    const question = buildClarificationQuestions(plan, context, 'crea la tarjeta Visa').find(item => item.field === 'managementFee')!;
    return fieldsOf(applyClarificationAnswer(plan, question, written, context)).managementFee;
  };
  const edit = (written: string) => {
    const plan = card();
    const field = buildEditableFields(plan.actions[0]!, plan, context).find(item => item.field === 'managementFee')!;
    return fieldsOf(updateAiActionField(plan, field, written, context)).managementFee;
  };

  test.each([['answer', answer], ['edit', edit]])('acceptance (%s): «50,000» and «-5.000» are rejected', (_label, read) => {
    expect(() => read('50,000')).toThrow('punto para miles y coma para decimales');
    expect(() => read('-5.000')).toThrow('punto para miles y coma para decimales');
  });

  test.each([['answer', answer], ['edit', edit]])('(%s) unambiguous fees and a zero fee keep their reading', (_label, read) => {
    expect([read('50.000'), read('12,50'), read('0')]).toEqual([50000, 12.5, 0]);
  });

  test('editing a guarded amount in review already uses the D-G6 readings', () => {
    const plan = createExpense({ accountId: 'bank' });
    const field = buildEditableFields(plan.actions[0]!, plan, context).find(item => item.field === 'amount')!;
    expect(() => updateAiActionField(plan, field, '50,000', context)).toThrow('punto para miles y coma para decimales');
    expect(fieldsOf(updateAiActionField(plan, field, '50.000', context)).amount).toBe(50000);
  });
});

describe('(h) a free amount answer ignores «$», «COP» and «pesos»', () => {
  test('acceptance: currency words around one number are ignored', () => {
    const readings: [string, number | undefined][] = [
      ['50.000 pesos', 50000], ['$ 50.000 COP', 50000], ['50.000 cop', 50000], ['COP 1.250,50', 1250.5], ['50.000 Pesos', 50000],
      ['50.000pesos', 50000], ['$50.000', 50000], ['pesos 50.000', 50000],
    ];
    expect(readings.map(([written]) => [written, readAiAmountAnswer(written)])).toEqual(readings);
  });

  test('a balance answer keeps its sign with a currency word', () => {
    expect(readAiAmountAnswer('-50.000 pesos', true)).toBe(-50000);
    expect(readAiAmountAnswer('-50.000 pesos')).toBeUndefined();
  });

  test('a currency word does not rescue an invalid or ambiguous number', () => {
    const readings: [string, number | undefined][] = [
      ['0.004 pesos', undefined], ['0,004 COP', undefined], ['50,000 pesos', undefined], ['pesos', undefined], ['50.000 pesitos', undefined],
    ];
    expect(readings.map(([written]) => [written, readAiAmountAnswer(written)])).toEqual(readings);
  });
});

// Inner spaces (owner, 2026-12-20): promoted from __tests__/reproductions/aiAmountSpaces3_5B.repro.ts (commit f01407d5).
describe('3.5B: inner spaces in a free amount answer', () => {
  const read = (rows: [string, number | undefined][], signedBalance = false) =>
    rows.map(([written]) => [written, readAiAmountAnswer(written, signedBalance)]);

  test('acceptance: a space that does not separate groups of exactly three digits gives no reading', () => {
    const rows: [string, number | undefined][] = [
      ['10 20', undefined], ['5 0.000', undefined], ['1.250 000', undefined], ['50 00', undefined], ['1 2', undefined],
      ['1234 567', undefined], ['50 000 0', undefined], ['1,250 000', undefined], ['50  000', undefined], ['50.000 y 20.000', undefined],
    ];
    expect(read(rows)).toEqual(rows);
    expect(readAiAmountAnswer('-10 20', true)).toBeUndefined();
  });

  test('thousands grouped with spaces, and spaces around the number or before a multiplier, keep their reading', () => {
    const rows: [string, number | undefined][] = [
      ['50 000', 50000], ['1 250 000', 1250000], ['$ 50 000 pesos', 50000], ['50 000,50', 50000.5], ['2 millones', 2000000],
      ['50 mil', 50000], [' 50.000 ', 50000], ['$ 10,50', 10.5], ['COP 1.250,50', 1250.5], ['1 500 mil', 1500000],
      ['50 000.50', 50000.5], ['50\u00a0000', 50000], ['50\u202f000', 50000],
    ];
    expect(read(rows)).toEqual(rows);
    expect(readAiAmountAnswer('-1 250 000', true)).toBe(-1250000);
    expect(readAiAmountAnswer('- 200.000', true)).toBe(-200000);
  });
});
