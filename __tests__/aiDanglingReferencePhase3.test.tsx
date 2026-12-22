// Phase 3, risk 41 of docs/cierre-fase3.md, found by the owner on the phone: Gemini linked a new movement to a category
// that its plan never created. SmartFin asked for the category, kept the dead reference and rejected the plan on confirm.
// Synthetic data and real SQLite in Node (never the real Gemini or the Android driver).
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository } from '../src/modules/settings';
import {
  applyClarificationAnswer, buildClarificationQuestions, normalizeAiCommandPlan, type AiCommandPlan, type AiPlanningContext,
} from '../src/modules/transactions';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { useAiAssistantController } from '../src/modules/transactions/hooks/useAiAssistantController';
import { createSqliteAiDraftRepository } from '../src/modules/transactions/repositories/sqliteAiDraftRepository';
import type { AiCommandDraft } from '../src/modules/transactions/types';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';

const REJECTED = 'La referencia del plan todavía no existe. Revisa el orden de las acciones.';
const ANSWERS: Record<string, string> = {
  accountId: 'bank', categoryId: 'food', initialBalance: '100000', institutionName: 'Davivienda', notes: '__none__',
  recurringIncomeEnabled: 'false', subcategoryId: '__none__', targetAccountId: 'target', transferTaxCharged: 'false',
};

async function setup() {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('food','Alimentación','expense','Vida','#ffffff')");
  f.native.exec("INSERT INTO subcategories (id,category_id,name,created_at,updated_at) VALUES ('rest','food','Restaurante','2026-10-01','2026-10-01')");
  const context = {
    accounts: await f.accountRepository.getAccounts(), categories: [{ id: 'food', name: 'Alimentación', type: 'expense' }],
    subcategories: [], transactions: [],
  } as unknown as AiPlanningContext;
  const answerAll = (start: AiCommandPlan) => {
    const asked: string[] = [];
    let plan = normalizeAiCommandPlan(start, context);
    for (let [question] = buildClarificationQuestions(plan, context); question; [question] = buildClarificationQuestions(plan, context)) {
      asked.push(question.field);
      if (asked.length > 12) throw new Error(`Questions never end: ${asked.join()}`);
      plan = normalizeAiCommandPlan(applyClarificationAnswer(plan, question, ANSWERS[question.field]!, context), context);
    }
    return { asked, plan };
  };
  const balance = (name: string) => (f.native.prepare('SELECT balance_amount AS b FROM accounts WHERE name = ?').all(name) as { b: number }[])[0]?.b;
  const movements = () => f.native.prepare('SELECT type, amount, category_id AS category, subcategory_id AS subcategory FROM transactions ORDER BY id').all();
  return { ...f, answerAll, balance, context, movements };
}

const planOf = (...actions: Record<string, unknown>[]) => ({ actions, answeredFields: [], summary: 'Plan', version: 1 }) as unknown as AiCommandPlan;
const newAccount = { clientRef: 'account-1', entity: 'debitAccount', fields: { name: 'Cuenta de prueba' }, id: 'a1', operation: 'create' };
const movement = (fields: Record<string, unknown>, rest: Record<string, unknown> = {}) => ({
  entity: 'transaction', id: 'a2', operation: 'create', ...rest,
  fields: { amount: 2005, date: '2026-10-11', description: 'Comidas', transactionType: 'expense', ...fields },
});

describe('risk 41: a new record never keeps a reference that no action of its plan creates', () => {
  test.each([
    ['category', { categoryRef: 'category-1' }],
    ['subcategory', { subcategoryRef: 'subcategory-1' }],
    ['category and subcategory', { categoryRef: 'category-1', subcategoryRef: 'subcategory-1' }],
  ])('acceptance: with a dead %s reference, the answered plan is saved with the chosen category', async (_label, refs) => {
    const s = await setup();
    try {
      const { asked, plan } = s.answerAll(planOf(newAccount, movement({ accountRef: 'account-1', ...refs })));
      expect(asked).toEqual(['institutionName', 'initialBalance', 'recurringIncomeEnabled', 'categoryId', 'subcategoryId', 'notes']);
      await executeAiCommandPlan(s.database, 'draft', plan);
      expect(s.movements()).toEqual([{ amount: 2005, category: 'food', subcategory: null, type: 'expense' }]);
      expect(s.balance('Cuenta de prueba')).toBe(97995);
      expect(s.balance('Banco')).toBe(1000000);
    } finally { s.native.close(); }
  });

  test('acceptance: a dead reference next to a category resolved by name does not block it', async () => {
    const s = await setup();
    try {
      const { asked, plan } = s.answerAll(planOf(movement({ accountId: 'bank', categoryName: 'Alimentación', categoryRef: 'category-1' })));
      expect(asked).not.toContain('categoryId');
      await executeAiCommandPlan(s.database, 'draft', plan);
      expect(s.movements()).toEqual([{ amount: 2005, category: 'food', subcategory: null, type: 'expense' }]);
    } finally { s.native.close(); }
  });

  test('acceptance: dead account references are asked for and the transfer moves the money once', async () => {
    const s = await setup();
    try {
      const { asked, plan } = s.answerAll(planOf(movement({ accountRef: 'x', targetAccountRef: 'y', transactionType: 'internalTransfer' })));
      expect(asked).toEqual(['accountId', 'targetAccountId', 'transferTaxCharged', 'notes']);
      await executeAiCommandPlan(s.database, 'draft', plan);
      expect([s.balance('Banco'), s.balance('Destino')]).toEqual([997995, 2005]);
    } finally { s.native.close(); }
  });

  test('a reference that the plan does create is kept', async () => {
    const s = await setup();
    try {
      const { asked, plan } = s.answerAll(planOf(
        { clientRef: 'category-1', entity: 'category', fields: { color: '#ffffff', name: 'Comidas', type: 'expense' }, id: 'a1', operation: 'create' },
        movement({ accountId: 'bank', categoryRef: 'category-1' }),
      ));
      expect(asked).not.toContain('categoryId');
      await executeAiCommandPlan(s.database, 'draft', plan);
      const created = s.native.prepare("SELECT id FROM categories WHERE name = 'Comidas'").all() as { id: string }[];
      expect(s.movements()).toEqual([{ amount: 2005, category: created[0]!.id, subcategory: null, type: 'expense' }]);
    } finally { s.native.close(); }
  });

  test('editing a saved movement with a dead reference is still rejected without writing, never silently ignored', async () => {
    const s = await setup();
    try {
      const { transaction } = await s.save();
      s.context.transactions.push(transaction);
      const before = [s.movements(), s.balance('Banco')];
      const plan = normalizeAiCommandPlan(planOf({ entity: 'transaction', fields: { accountRef: 'x' }, id: 'a1', operation: 'update', targetId: transaction.id }), s.context);
      await expect(executeAiCommandPlan(s.database, 'draft', plan)).rejects.toThrow(REJECTED);
      expect([s.movements(), s.balance('Banco')]).toEqual(before);
    } finally { s.native.close(); }
  });
});

describe('risk 41 through the assistant, with the draft stored in SQLite', () => {
  const realFetch = globalThis.fetch;
  let secrets: ReturnType<typeof installFakeSecretsModule>;
  beforeEach(() => {
    secrets = installFakeSecretsModule('test-key');
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
    jest.setSystemTime(FINANCIAL_TEST_DATE);
  });
  afterEach(() => { globalThis.fetch = realFetch; secrets.uninstall(); jest.useRealTimers(); });

  async function open(plan: AiCommandPlan) {
    const s = await setup();
    await createSqliteAiConsentRepository(s.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
    const at = FINANCIAL_TEST_DATE.toISOString();
    const draft: AiCommandDraft = { clarificationHistory: [], createdAt: at, id: 'draft', messages: [], phase: 'review', plan, rawInput: 'gasto 2005', updatedAt: at };
    await createSqliteAiDraftRepository(s.database).saveActiveDraft(draft);
    let controller!: ReturnType<typeof useAiAssistantController>;
    function Probe() { controller = useAiAssistantController(s.database, jest.fn()); return null; }
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Probe />); });
    const correct = async (fields: Record<string, unknown>, ...created: Record<string, unknown>[]) => {
      const actions = [...created, { entity: 'transaction', fieldsJson: JSON.stringify(fields), id: 'a2', operation: 'create' }];
      globalThis.fetch = jest.fn(async () => ({ json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ actions, summary: 'Plan' }) }] } }] }),
        ok: true, status: 200 })) as unknown as typeof fetch;
      await act(async () => { controller.setInput('no, usa otra nueva'); });
      await act(async () => { await controller.reviseDraft(); });
      expect(controller.errorMessage).toBeUndefined();
    };
    return { ...s, close: async () => { await act(async () => renderer.unmount()); s.native.close(); }, confirm: () => act(async () => { await controller.confirm(); }), correct, current: () => controller };
  }
  const base = { amount: 2005, date: '2026-10-11', description: 'Comidas', transactionType: 'expense' };
  const answered = (fields: Record<string, unknown>) => ({ ...planOf(movement({ accountId: 'bank', categoryId: 'food', notes: null, subcategoryId: null, ...fields })),
    answeredFields: ['a2.accountId', 'a2.categoryId', 'a2.subcategoryId', 'a2.notes'] }) as AiCommandPlan;

  test('acceptance: a draft answered and stored by the previous version can be reopened and confirmed once', async () => {
    const s = await open(answered({ categoryRef: 'category-1', subcategoryRef: 'subcategory-1' }));
    try {
      expect(s.current().questions).toEqual([]);
      await s.confirm();
      expect(s.current().errorMessage).toBeUndefined();
      await s.confirm();
      expect(s.movements()).toEqual([{ amount: 2005, category: 'food', subcategory: null, type: 'expense' }]);
      expect(s.balance('Banco')).toBe(997995);
    } finally { await s.close(); }
  });

  test.each([
    ['account', 'accountId', {}, { accountRef: 'account-9', categoryId: 'food' }],
    ['category', 'categoryId', {}, { accountId: 'bank', categoryRef: 'category-9' }],
    ['«Sin categoría»', 'categoryId', { categoryId: null }, { accountId: 'bank', categoryRef: 'category-9' }],
    ['account next to the repeated old one', 'accountId', {}, { accountId: 'bank', accountRef: 'account-9', categoryId: 'food' }],
    ['category next to the repeated old one', 'categoryId', {}, { accountId: 'bank', categoryId: 'food', categoryName: 'Alimentación', categoryRef: 'category-9' }],
    ['category with an answered subcategory', 'categoryId', { subcategoryId: 'rest' }, { accountId: 'bank', categoryRef: 'category-9' }],
    ['category next to the repeated old subcategory', 'categoryId', { subcategoryId: 'rest' }, { accountId: 'bank', categoryRef: 'category-9', subcategoryId: 'rest' }],
  ])('acceptance: a correction to a dead %s asks again instead of saving the previous answer', async (_label, field, before, after) => {
    const s = await open(answered(before));
    try {
      expect(s.current().questions).toEqual([]);
      await s.correct({ ...base, ...after });
      expect(s.current().questions.map(question => question.field)).toContain(field);
      await s.confirm();
      expect(s.current().errorMessage).toBe('Responde todas las preguntas antes de confirmar.');
      expect(s.movements()).toEqual([]);
      expect(s.balance('Banco')).toBe(1000000);
    } finally { await s.close(); }
  });

  test('acceptance: a correction to a new category never keeps the subcategory of the previous one', async () => {
    const s = await open(answered({ subcategoryId: 'rest' }));
    try {
      await s.correct({ ...base, accountId: 'bank', categoryRef: 'trips' },
        { clientRef: 'trips', entity: 'category', fieldsJson: JSON.stringify({ color: '#ffffff', name: 'Viajes', type: 'expense' }), id: 'a1', operation: 'create' });
      const [question, ...others] = s.current().questions;
      expect([question?.field, others]).toEqual(['subcategoryId', []]);
      await act(async () => { await s.current().answerQuestion(question!, '__none__'); });
      await s.confirm();
      const created = s.native.prepare("SELECT id FROM categories WHERE name = 'Viajes'").all() as { id: string }[];
      expect(s.movements()).toEqual([{ amount: 2005, category: created[0]!.id, subcategory: null, type: 'expense' }]);
    } finally { await s.close(); }
  });

  test('a correction that names no other record keeps the previous answers', async () => {
    const s = await open(answered({}));
    try {
      await s.correct({ ...base, description: 'Almuerzo' });
      expect(s.current().questions).toEqual([]);
      await s.confirm();
      expect(s.movements()).toEqual([{ amount: 2005, category: 'food', subcategory: null, type: 'expense' }]);
    } finally { await s.close(); }
  });
});
