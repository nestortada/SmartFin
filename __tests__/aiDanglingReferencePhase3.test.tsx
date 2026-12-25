// Phase 3, risks 41 to 43 of docs/cierre-fase3.md, found by the owner on the phone: Gemini linked a new movement to a category
// that its plan never created. SmartFin asked for the category, kept the dead reference and rejected the plan on confirm.
// Synthetic data and real SQLite in Node (never the real Gemini or the Android driver).
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository } from '../src/modules/settings';
import {
  applyClarificationAnswer, buildClarificationQuestions, buildEditableFields, normalizeAiCommandPlan, type AiCommandPlan, type AiPlanningContext,
} from '../src/modules/transactions';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { useAiAssistantController } from '../src/modules/transactions/hooks/useAiAssistantController';
import { createSqliteAiDraftRepository } from '../src/modules/transactions/repositories/sqliteAiDraftRepository';
import type { AiCommandDraft } from '../src/modules/transactions/types';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';

const REJECTED = 'La referencia del plan todavía no existe. Revisa el orden de las acciones.';
const ANSWERS: Record<string, string> = {
  accountId: 'bank', categoryId: 'food', color: '#ffffff', initialBalance: '100000', institutionName: 'Davivienda', notes: '__none__',
  recurringIncomeEnabled: 'false', subcategoryId: '__none__', targetAccountId: 'target', transferTaxCharged: 'false',
};

async function setup() {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('food','Alimentación','expense','Vida','#ffffff')");
  f.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('home','Hogar','expense','Vida','#ffffff')");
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

describe('risks 41 to 43 through the assistant, with the draft stored in SQLite', () => {
  const realFetch = globalThis.fetch;
  let secrets: ReturnType<typeof installFakeSecretsModule>;
  beforeEach(() => {
    secrets = installFakeSecretsModule('test-key');
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
    jest.setSystemTime(FINANCIAL_TEST_DATE);
  });
  afterEach(() => { globalThis.fetch = realFetch; secrets.uninstall(); jest.useRealTimers(); });

  type Setup = Awaited<ReturnType<typeof setup>>;
  async function open(start: AiCommandPlan | ((s: Setup) => Promise<AiCommandPlan>)) {
    const s = await setup();
    const plan = typeof start === 'function' ? await start(s) : start;
    await createSqliteAiConsentRepository(s.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
    const at = FINANCIAL_TEST_DATE.toISOString();
    const draft: AiCommandDraft = { clarificationHistory: [], createdAt: at, id: 'draft', messages: [], phase: 'review', plan, rawInput: 'gasto 2005', updatedAt: at };
    await createSqliteAiDraftRepository(s.database).saveActiveDraft(draft);
    let controller!: ReturnType<typeof useAiAssistantController>;
    function Probe() { controller = useAiAssistantController(s.database, jest.fn()); return null; }
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<Probe />); });
    const correct = async (fields: Record<string, unknown>, ...created: Record<string, unknown>[]) => {
      const { operation, targetId } = controller.draft!.plan.actions.find(action => action.id === 'a2')!;
      const actions = [...created, { entity: 'transaction', fieldsJson: JSON.stringify(fields), id: 'a2', operation, targetId }];
      globalThis.fetch = jest.fn(async () => ({ json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ actions, summary: 'Plan' }) }] } }] }),
        ok: true, status: 200 })) as unknown as typeof fetch;
      await act(async () => { controller.setInput('no, usa otra nueva'); });
      await act(async () => { await controller.reviseDraft(); });
      expect(controller.errorMessage).toBeUndefined();
    };
    const edit = async (field: string, value: string) => {
      const action = controller.draft!.plan.actions.find(item => item.id === 'a2')!;
      const editable = buildEditableFields(action, controller.draft!.plan, controller.context!).find(item => item.field === field)!;
      await act(async () => { await controller.editField(editable, value); });
    };
    const answerRest = async (answers: Record<string, string> = {}) => {
      const asked: string[] = [];
      for (let [question] = controller.questions; question; [question] = controller.questions) {
        asked.push(question.field);
        if (asked.length > 12) throw new Error(`Questions never end: ${asked.join()}`);
        const next = question;
        await act(async () => { await controller.answerQuestion(next, answers[next.field] ?? ANSWERS[next.field]!); });
        expect(controller.errorMessage).toBeUndefined();
      }
      await act(async () => { await controller.confirm(); });
      expect(controller.errorMessage).toBeUndefined();
      return asked;
    };
    const names = (table: string) => (s.native.prepare(`SELECT name FROM ${table} ORDER BY name`).all() as { name: string }[]).map(row => row.name);
    const links = () => s.native.prepare(`SELECT a.name AS account, c.name AS category, s.name AS subcategory FROM transactions t
      JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN subcategories s ON s.id = t.subcategory_id ORDER BY t.id`).all();
    return { ...s, answerRest, edit, links, names, close: async () => { await act(async () => renderer.unmount()); s.native.close(); }, confirm: () => act(async () => { await controller.confirm(); }), correct, current: () => controller };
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

  test('risk 42, acceptance: a new category typed while editing is created and linked', async () => {
    const s = await open(answered({}));
    try {
      await s.edit('categoryId', 'Viajes');
      expect(await s.answerRest()).toEqual(['color']);
      expect(s.links()).toEqual([{ account: 'Banco', category: 'Viajes', subcategory: null }]);
      expect(s.balance('Banco')).toBe(997995);
    } finally { await s.close(); }
  });

  test.each([
    ['another new one', 'Mascotas', 'Mascotas', ['color']],
    ['an existing one', 'food', 'Alimentación', []],
    ['«Sin categoría»', '__none__', null, []],
  ])('risk 42, acceptance: replacing the typed category with %s does not create the first one', async (_label, value, category, questions) => {
    const s = await open(answered({}));
    try {
      const before = s.names('categories');
      await s.edit('categoryId', 'Viajes');
      await act(async () => { await s.current().answerQuestion(s.current().questions[0]!, '#ffffff'); });
      await s.edit('categoryId', value);
      expect(await s.answerRest()).toEqual(questions);
      expect(s.links()).toEqual([{ account: 'Banco', category, subcategory: null }]);
      expect(s.names('categories')).toEqual([...before, ...(value === 'Mascotas' ? ['Mascotas'] : [])].sort());
    } finally { await s.close(); }
  });

  test('risk 42, acceptance: a new category typed while editing never keeps the subcategory of the previous one', async () => {
    const s = await open(answered({ subcategoryId: 'rest' }));
    try {
      await s.edit('categoryId', 'Viajes');
      expect(await s.answerRest()).toEqual(['color', 'subcategoryId']);
      expect(s.links()).toEqual([{ account: 'Banco', category: 'Viajes', subcategory: null }]);
    } finally { await s.close(); }
  });

  test('risk 42, acceptance: a new subcategory typed twice while editing is created once and linked', async () => {
    const s = await open(answered({}));
    try {
      await s.edit('subcategoryId', 'Mercado');
      await s.edit('subcategoryId', 'Panadería');
      expect(await s.answerRest({ color: '__none__' })).toEqual(['color']);
      expect(s.links()).toEqual([{ account: 'Banco', category: 'Alimentación', subcategory: 'Panadería' }]);
      expect(s.names('subcategories')).toEqual(['Panadería', 'Restaurante']);
    } finally { await s.close(); }
  });

  test('risk 42, acceptance: a new account typed twice while editing is created once and pays the movement', async () => {
    const s = await open(answered({}));
    try {
      const before = s.names('accounts');
      for (const name of ['Nequi', 'Lulo']) {
        await s.edit('accountId', name);
        expect(s.current().questions[0]?.field).toBe('pendingAccountKind');
        await act(async () => { await s.current().answerQuestion(s.current().questions[0]!, 'debitAccount'); });
      }
      expect(await s.answerRest({ name: 'Cuenta Lulo' })).toEqual(['name', 'initialBalance', 'recurringIncomeEnabled']);
      expect(s.links()).toEqual([{ account: 'Cuenta Lulo', category: 'Alimentación', subcategory: null }]);
      expect(s.names('accounts')).toEqual([...before, 'Cuenta Lulo'].sort());
      expect([s.balance('Cuenta Lulo'), s.balance('Banco')]).toEqual([97995, 1000000]);
    } finally { await s.close(); }
  });

  test('risk 42: a typed category that another movement also uses is kept when the first one changes', async () => {
    const plan = answered({});
    const other = { ...plan.actions[0]!, id: 'a3' };
    const s = await open({ ...plan, actions: [...plan.actions, other], answeredFields: [...plan.answeredFields, 'a3.notes', 'a3.subcategoryId'] } as AiCommandPlan);
    try {
      await s.edit('categoryId', 'Viajes');
      const second = s.current().draft!.plan.actions.find(action => action.id === 'a3')!;
      const field = buildEditableFields(second, s.current().draft!.plan, s.current().context!).find(item => item.field === 'categoryId')!;
      await act(async () => { await s.current().editField(field, field.options.find(option => option.value.startsWith('__ref__'))!.value); });
      await s.edit('categoryId', 'Mascotas');
      expect(await s.answerRest()).toEqual(['color', 'color']);
      expect((s.links() as { category: string }[]).map(row => row.category).sort()).toEqual(['Mascotas', 'Viajes']);
    } finally { await s.close(); }
  });

  test.each([
    ['only the name', {}],
    ['the name and the previous ID', { accountId: 'bank' }],
    ['the name and an empty ID', { accountId: null }],
  ])('risk 43: a correction to another account with %s uses the new account', async (_label, id) => {
    const s = await open(answered({}));
    try {
      await s.correct({ ...base, ...id, accountName: 'Destino' });
      expect(await s.answerRest()).toEqual([]);
      expect(s.links()).toEqual([{ account: 'Destino', category: 'Alimentación', subcategory: null }]);
      expect(s.balance('Banco')).toBe(1000000);
    } finally { await s.close(); }
  });

  test('risk 43, acceptance: a correction to an account name that does not exist asks again and writes nothing', async () => {
    const s = await open(answered({}));
    try {
      await s.correct({ ...base, accountName: 'Cuenta desconocida' });
      expect(s.current().questions.map(question => question.field)).toEqual(['accountId']);
      await s.confirm();
      expect(s.movements()).toEqual([]);
      expect(s.balance('Banco')).toBe(1000000);
    } finally { await s.close(); }
  });

  test('risk 43, acceptance: a correction that names another category drops the previous one and its subcategory', async () => {
    const s = await open(answered({ subcategoryId: 'rest' }));
    try {
      await s.correct({ ...base, categoryName: 'hogar', subcategoryId: 'rest' });
      expect(await s.answerRest()).toEqual(['subcategoryId']);
      expect(s.links()).toEqual([{ account: 'Banco', category: 'Hogar', subcategory: null }]);
    } finally { await s.close(); }
  });

  test('risk 43, acceptance: a correction from a new account to a saved one by name creates no account', async () => {
    const s = await open(answered({}));
    try {
      const before = s.names('accounts');
      await s.edit('accountId', 'Nequi');
      await act(async () => { await s.current().answerQuestion(s.current().questions[0]!, 'debitAccount'); });
      const created = s.current().draft!.plan.actions[0]!;
      await s.correct({ ...base, accountName: 'Destino' }, { clientRef: created.clientRef, entity: created.entity, fieldsJson: JSON.stringify(created.fields), id: created.id, operation: 'create' });
      expect(await s.answerRest()).toEqual([]);
      expect(s.links()).toEqual([{ account: 'Destino', category: 'Alimentación', subcategory: null }]);
      expect(s.names('accounts')).toEqual(before);
    } finally { await s.close(); }
  });

  test('risk 43: a correction that repeats the current names keeps every answer', async () => {
    const s = await open(answered({ subcategoryId: 'rest' }));
    try {
      await s.correct({ ...base, accountName: 'banco', categoryName: 'alimentacion', subcategoryName: 'Restaurante' });
      expect(await s.answerRest()).toEqual([]);
      expect(s.links()).toEqual([{ account: 'Banco', category: 'Alimentación', subcategory: 'Restaurante' }]);
    } finally { await s.close(); }
  });

  test('risk 42: choosing a category that the plan creates drops the subcategory of the previous one', async () => {
    const plan = answered({ subcategoryId: 'rest' });
    const trips = { clientRef: 'c1', entity: 'category', fields: { color: '#ffffff', name: 'Viajes', type: 'expense' }, id: 'a1', operation: 'create' };
    const s = await open({ ...plan, actions: [trips, ...plan.actions] } as unknown as AiCommandPlan);
    try {
      await s.edit('categoryId', '__ref__c1');
      expect(await s.answerRest()).toEqual(['subcategoryId']);
      expect(s.links()).toEqual([{ account: 'Banco', category: 'Viajes', subcategory: null }]);
    } finally { await s.close(); }
  });

  test('risk 42: choosing a saved account after typing a new one forgets the new one', async () => {
    const s = await open(answered({}));
    try {
      const before = s.names('accounts');
      await s.edit('accountId', 'Nequi');
      await s.edit('accountId', 'target');
      expect(await s.answerRest()).toEqual([]);
      expect(s.links()).toEqual([{ account: 'Destino', category: 'Alimentación', subcategory: null }]);
      expect(s.names('accounts')).toEqual(before);
    } finally { await s.close(); }
  });

  test('risk 42: an unused answer record is dropped even when Gemini returns it without its reference', () => {
    const orphan = { entity: 'category', fields: { color: '#ffffff', name: 'Viajes', type: 'expense' }, id: 'a2-create-category', operation: 'create' };
    const context = { accounts: [], categories: [], subcategories: [], transactions: [] } as AiPlanningContext;
    expect(normalizeAiCommandPlan(planOf(orphan, movement({ categoryId: null })), context).actions.map(action => action.id)).toEqual(['a2']);
    // Without its movement the category is what the user asked for.
    expect(normalizeAiCommandPlan(planOf(orphan), context).actions).toHaveLength(1);
  });

  test.each([
    ['a saved one', 'Ahorro', []],
    ['an unknown one', 'Rara', ['targetAccountId']],
  ])('risk 43: correcting the target of a transfer to %s never keeps the previous target', async (_label, targetAccountName, asked) => {
    const transfer = { ...base, transactionType: 'internalTransfer', transferTaxCharged: false, notes: null };
    const plan = { ...planOf(movement({ ...transfer, accountId: 'bank', targetAccountId: 'target' })),
      answeredFields: ['a2.accountId', 'a2.targetAccountId', 'a2.notes', 'a2.transferTaxCharged'] } as AiCommandPlan;
    const s = await open(async prepared => {
      const accounts = await prepared.accountRepository.getAccounts();
      await prepared.accountRepository.saveAccounts([...accounts, { ...accounts.find(item => item.id === 'target')!, id: 'savings', name: 'Ahorro' }]);
      return plan;
    });
    try {
      const balances = () => ['Banco', 'Destino', 'Ahorro'].map(s.balance);
      const before = balances();
      await s.correct({ ...transfer, accountId: 'bank', targetAccountName });
      expect(s.current().questions.map(question => question.field)).toEqual(asked);
      await s.confirm();
      expect(balances()).toEqual(asked.length ? before : [before[0]! - 2005, before[1], before[2]! + 2005]);
    } finally { await s.close(); }
  });

  test('risk 43, acceptance: a name that was never found and comes back in a correction asks again', async () => {
    const plan = { ...answered({ accountId: undefined, accountName: 'Lulo' }), answeredFields: ['a2.categoryId', 'a2.subcategoryId', 'a2.notes'] } as AiCommandPlan;
    const s = await open(plan);
    try {
      await act(async () => { await s.current().answerQuestion(s.current().questions[0]!, 'bank'); });
      expect(s.current().questions).toEqual([]);
      await s.correct({ ...base, accountName: 'Lulo' });
      expect(s.current().questions.map(question => question.field)).toEqual(['accountId']);
    } finally { await s.close(); }
  });

  test('risk 43, acceptance: a correction from a new account to a saved one by ID uses the saved one', async () => {
    const s = await open(answered({}));
    try {
      const before = s.names('accounts');
      await s.edit('accountId', 'Nequi');
      await act(async () => { await s.current().answerQuestion(s.current().questions[0]!, 'debitAccount'); });
      const created = s.current().draft!.plan.actions[0]!;
      await s.correct({ ...base, accountId: 'target' }, { clientRef: created.clientRef, entity: created.entity, fieldsJson: JSON.stringify(created.fields), id: created.id, operation: 'create' });
      expect(await s.answerRest()).toEqual([]);
      expect(s.links()).toEqual([{ account: 'Destino', category: 'Alimentación', subcategory: null }]);
      expect(s.names('accounts')).toEqual(before);
    } finally { await s.close(); }
  });

  test('risk 43, acceptance: a correction that only renames the new account keeps it', async () => {
    const s = await open(answered({}));
    try {
      await s.edit('accountId', 'Nequi');
      await act(async () => { await s.current().answerQuestion(s.current().questions[0]!, 'debitAccount'); });
      const created = s.current().draft!.plan.actions[0]!;
      await s.correct({ ...base, accountName: 'Nequi Ahorros' }, { clientRef: created.clientRef, entity: created.entity,
        fieldsJson: JSON.stringify({ ...created.fields, name: 'Nequi Ahorros' }), id: created.id, operation: 'create' });
      expect(await s.answerRest()).toEqual(['initialBalance', 'recurringIncomeEnabled']);
      expect(s.links()).toEqual([{ account: 'Nequi Ahorros', category: 'Alimentación', subcategory: null }]);
    } finally { await s.close(); }
  });

  describe('an edit of a saved movement', () => {
    const openEdit = (fields: Record<string, unknown>, saved: Parameters<Setup['save']>[0] = {}) => open(async s => {
      const { transaction } = await s.save({ categoryId: 'food', subcategoryId: 'rest', ...saved });
      return planOf({ entity: 'transaction', fields, id: 'a2', operation: 'update', targetId: transaction.id });
    });

    test.each([
      ['account', 'accountId', { accountId: 'target' }, { accountName: 'Rara' }, 'target', { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }, [1000000, -250000]],
      ['category', 'categoryId', { categoryId: 'home' }, { categoryName: 'Rara' }, 'home', { account: 'Banco', category: 'Hogar', subcategory: null }, [750000, 0]],
    ])('risk 43, acceptance: an unknown %s in a correction is asked for, never ignored', async (_label, field, before, after, answer, saved, balances) => {
      const s = await openEdit(before);
      try {
        const start = s.links();
        await s.correct(after);
        expect(s.current().questions.map(question => question.field)).toEqual([field]);
        await s.confirm();
        expect(s.links()).toEqual(start);
        // The request names one, so leaving it empty is not offered here (it is in the review).
        expect(s.current().questions[0]!.options.map(option => option.value)).not.toContain('__none__');
        expect(await s.answerRest({ [field]: answer })).toEqual([field]);
        expect(s.links()).toEqual([saved]);
        expect([s.balance('Banco'), s.balance('Destino')]).toEqual(balances);
      } finally { await s.close(); }
    });

    test('risk 42, acceptance: an unknown account typed while editing is created, never ignored', async () => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.edit('accountId', 'Nequi');
        expect(await s.answerRest({ name: 'Nequi', pendingAccountKind: 'debitAccount' })).toEqual(['pendingAccountKind', 'name', 'initialBalance', 'recurringIncomeEnabled']);
        expect(s.links()).toEqual([{ account: 'Nequi', category: 'Alimentación', subcategory: 'Restaurante' }]);
        expect([s.balance('Banco'), s.balance('Nequi')]).toEqual([1000000, -150000]);
      } finally { await s.close(); }
    });

    test('risk 43, acceptance: a new category typed for a saved income is an income category', async () => {
      const s = await openEdit({ description: 'Pago' }, { categoryId: undefined, subcategoryId: undefined, transactionType: 'income' });
      try {
        await s.correct({ categoryName: 'Rara', description: 'Pago' });
        expect(s.current().questions[0]!.options.map(option => option.value)).not.toContain('food');
        expect(await s.answerRest({ categoryId: 'Bonos' })).toEqual(['categoryId', 'color']);
        expect(s.links()).toEqual([{ account: 'Banco', category: 'Bonos', subcategory: null }]);
        expect(s.native.prepare("SELECT type FROM categories WHERE name = 'Bonos'").all()).toEqual([{ type: 'income' }]);
        expect(s.balance('Banco')).toBe(1250000);
      } finally { await s.close(); }
    });

    test.each([
      ['an income', 'income', 'Salario', 0, 1250000],
      ['an expense', 'expense', 'Salario', 1, 750000],
    ] as const)('risk 42, acceptance: a category typed while editing %s only matches its own type', async (_label, transactionType, category, created, balance) => {
      const s = await open(async prepared => {
        prepared.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('salary','Salario','income','Ingresos','#ffffff')");
        const { transaction } = await prepared.save({ categoryId: undefined, transactionType });
        return planOf({ entity: 'transaction', fields: { description: 'Pago' }, id: 'a2', operation: 'update', targetId: transaction.id });
      });
      try {
        const before = s.names('categories').length;
        await s.edit('categoryId', category);
        await s.answerRest();
        expect(s.links()).toEqual([{ account: 'Banco', category, subcategory: null }]);
        expect(s.names('categories')).toHaveLength(before + created);
        expect(s.native.prepare('SELECT c.type FROM categories c JOIN transactions t ON t.category_id = c.id').all()).toEqual([{ type: transactionType }]);
        expect(s.balance('Banco')).toBe(balance);
      } finally { await s.close(); }
    });

    test('risk 43, acceptance: a new subcategory typed for a saved movement belongs to its category', async () => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.correct({ description: 'Cena', subcategoryName: 'Rara' });
        expect(await s.answerRest({ color: '__none__', subcategoryId: 'Mercado' })).toEqual(['subcategoryId', 'color']);
        expect(s.links()).toEqual([{ account: 'Banco', category: 'Alimentación', subcategory: 'Mercado' }]);
        expect(s.native.prepare("SELECT category_id AS category FROM subcategories WHERE name = 'Mercado'").all()).toEqual([{ category: 'food' }]);
      } finally { await s.close(); }
    });

    test.each([
      ['another category drops the saved subcategory', { categoryName: 'Hogar' }, 'Hogar', null],
      ['the same category keeps the saved subcategory', { categoryName: 'Alimentación' }, 'Alimentación', 'Restaurante'],
    ])('risk 43, acceptance: %s', async (_label, after, category, subcategory) => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.correct({ description: 'Cena', ...after });
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([{ account: 'Banco', category, subcategory }]);
      } finally { await s.close(); }
    });

    // Seen on the phone with 3.5H: Gemini put the ID of a saved account in the link field.
    test.each([
      ['account', { accountRef: 'target' }, { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }, [1000000, -250000]],
      ['account, with the prefix', { accountRef: '__ref__target' }, { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }, [1000000, -250000]],
      ['account, with the prefix in the ID', { accountId: '__ref__target' }, { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }, [1000000, -250000]],
      ['account, repeated in the ID', { accountId: 'target', accountRef: 'target' }, { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }, [1000000, -250000]],
      ['category', { categoryRef: 'home' }, { account: 'Banco', category: 'Hogar', subcategory: null }, [750000, 0]],
      ['same category', { categoryRef: 'food' }, { account: 'Banco', category: 'Alimentación', subcategory: 'Restaurante' }, [750000, 0]],
    ])('risk 43, acceptance: a link with the ID of a saved %s uses it', async (_label, after, saved, balances) => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.correct({ description: 'Cena', ...after });
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([saved]);
        expect([s.balance('Banco'), s.balance('Destino')]).toEqual(balances);
      } finally { await s.close(); }
    });

    test('risk 43, acceptance: a link with the ID of a saved target account moves the transfer there', async () => {
      const s = await open(async prepared => {
        prepared.native.exec("INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at) VALUES ('third','Tercera','bankAccount','active','COP',0,'2026-10-01','2026-10-01')");
        const { transaction } = await prepared.save({ targetAccountId: 'target', transactionType: 'internalTransfer', accounts: await prepared.accountRepository.getAccounts() });
        return planOf({ entity: 'transaction', fields: { description: 'Paso' }, id: 'a2', operation: 'update', targetId: transaction.id });
      });
      try {
        await s.correct({ description: 'Paso', targetAccountRef: 'third' });
        expect(await s.answerRest()).toEqual([]);
        expect([s.balance('Banco'), s.balance('Destino'), s.balance('Tercera')]).toEqual([750000, 0, 250000]);
      } finally { await s.close(); }
    });

    test.each([
      ['an unknown account', { accountRef: 'x' }, 'accountId', 'target', { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }],
      ['an account that contradicts the ID', { accountId: 'bank', accountRef: 'target' }, 'accountId', 'target', { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }],
      ['a closed account', { accountRef: 'closed' }, 'accountId', 'target', { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }],
      ['an unknown category', { categoryRef: 'x' }, 'categoryId', 'home', { account: 'Banco', category: 'Hogar', subcategory: null }],
      ['a category of the other type', { categoryRef: 'salary' }, 'categoryId', 'home', { account: 'Banco', category: 'Hogar', subcategory: null }],
      ['a subcategory of another category', { categoryName: 'Hogar', subcategoryRef: 'rest' }, 'subcategoryId', 'yard', { account: 'Banco', category: 'Hogar', subcategory: 'Patio' }],
    ])('risk 43, acceptance: a link to %s is asked for, and nothing is written before the answer', async (_label, after, field, answer, saved) => {
      const s = await open(async prepared => {
        prepared.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('salary','Salario','income','Ingresos','#ffffff')");
        prepared.native.exec("INSERT INTO subcategories (id,category_id,name,created_at,updated_at) VALUES ('yard','home','Patio','2026-10-01','2026-10-01')");
        prepared.native.exec("INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at) VALUES ('closed','Vieja','bankAccount','closed','COP',0,'2026-10-01','2026-10-01')");
        const { transaction } = await prepared.save({ categoryId: 'food', subcategoryId: 'rest' });
        return planOf({ entity: 'transaction', fields: { description: 'Cena' }, id: 'a2', operation: 'update', targetId: transaction.id });
      });
      try {
        const start = [s.links(), s.movements(), s.balance('Banco')];
        await s.correct({ description: 'Cena', ...after });
        expect(s.current().questions.map(question => question.field)).toEqual([field]);
        expect(s.current().questions[0]!.prompt).not.toMatch(/__ref__|undefined/);
        await s.confirm();
        expect([s.links(), s.movements(), s.balance('Banco')]).toEqual(start);
        expect(await s.answerRest({ [field]: answer })).toEqual([field]);
        expect(s.links()).toEqual([saved]);
      } finally { await s.close(); }
    });

    test('risk 43, acceptance: a new account typed for an unknown link is created and linked', async () => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.correct({ accountRef: 'x', description: 'Cena' });
        expect(await s.answerRest({ accountId: 'Nequi', name: 'Nequi', pendingAccountKind: 'debitAccount' }))
          .toEqual(['accountId', 'pendingAccountKind', 'name', 'initialBalance', 'recurringIncomeEnabled']);
        expect(s.links()).toEqual([{ account: 'Nequi', category: 'Alimentación', subcategory: 'Restaurante' }]);
        expect([s.balance('Banco'), s.balance('Nequi')]).toEqual([1000000, -150000]);
      } finally { await s.close(); }
    });

    // Risk 51 (stage 4.2B): Gemini gives data that contradict each other, and the edit used one of them without saying so.
    const moved = (account: string, category = 'Alimentación', subcategory: string | null = 'Restaurante') => ({ account, category, subcategory });
    test.each([
      ['the ID of an account and the name of another', { accountId: 'bank', accountName: 'Destino' }, 'accountId', 'target', moved('Destino'), [1000000, -250000]],
      ['the ID of an account and an unknown name', { accountId: 'target', accountName: 'Rara' }, 'accountId', 'bank', moved('Banco'), [750000, 0]],
      ['a typed answer to that contradiction', { accountId: 'bank', accountName: 'Destino' }, 'accountId', 'destino', moved('Destino'), [1000000, -250000]],
      ['an unknown category ID', { categoryId: 'x' }, 'categoryId', 'home', moved('Banco', 'Hogar', null), [750000, 0]],
      ['the ID of a category of the other type', { categoryId: 'food', transactionType: 'income' }, 'categoryId', 'Bonos', moved('Banco', 'Bonos', null), [1250000, 0]],
      ['an unknown category ID next to a saved subcategory', { categoryId: 'x', subcategoryId: 'rest' }, 'categoryId', 'food', moved('Banco'), [750000, 0]],
    ])('risk 51, acceptance: %s is asked for, and nothing is written before the answer', async (_label, fields, field, answer, saved, balances) => {
      const s = await openEdit(fields);
      try {
        const start = [s.links(), s.movements(), s.balance('Banco'), s.balance('Destino')];
        expect(s.current().questions.map(question => question.field)).toEqual([field]);
        expect(s.current().questions[0]!.prompt).toMatch(/^No está claro qué quieres usar en (Cuenta origen|Categoría)\. ¿Cuál es\?$/);
        await s.confirm();
        expect(s.current().errorMessage).toBe('Responde todas las preguntas antes de confirmar.');
        expect([s.links(), s.movements(), s.balance('Banco'), s.balance('Destino')]).toEqual(start);
        expect((await s.answerRest({ [field]: answer }))[0]).toBe(field);
        expect(s.links()).toEqual([saved]);
        expect([s.balance('Banco'), s.balance('Destino')]).toEqual(balances);
      } finally { await s.close(); }
    });

    test('risk 51, acceptance: the target of a transfer is asked for when its ID and its name contradict each other', async () => {
      const s = await open(async prepared => {
        prepared.native.exec("INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at) VALUES ('third','Tercera','bankAccount','active','COP',0,'2026-10-01','2026-10-01')");
        const { transaction } = await prepared.save({ targetAccountId: 'target', transactionType: 'internalTransfer', accounts: await prepared.accountRepository.getAccounts() });
        return planOf({ entity: 'transaction', fields: { targetAccountId: 'target', targetAccountName: 'Tercera' }, id: 'a2', operation: 'update', targetId: transaction.id });
      });
      try {
        expect(await s.answerRest({ targetAccountId: 'third' })).toEqual(['targetAccountId']);
        expect([s.balance('Banco'), s.balance('Destino'), s.balance('Tercera')]).toEqual([750000, 0, 250000]);
      } finally { await s.close(); }
    });

    test.each([
      ['the ID and the name of the same account', { accountId: 'target', accountName: 'DESTINO' }, moved('Destino')],
      ['the ID of an account and its bank', { accountId: 'target', accountName: 'Banco Sintético' }, moved('Destino')],
      ['an unknown category ID with a known name', { categoryId: 'x', categoryName: 'Hogar' }, moved('Banco', 'Hogar', null)],
      ['no account or category at all', { description: 'Cena' }, moved('Banco')],
    ])('risk 51: %s does not ask', async (_label, fields, saved) => {
      const s = await open(async prepared => {
        prepared.native.exec("UPDATE accounts SET institution_name = 'Banco Sintético' WHERE id = 'target'");
        const { transaction } = await prepared.save({ categoryId: 'food', subcategoryId: 'rest' });
        return planOf({ entity: 'transaction', fields, id: 'a2', operation: 'update', targetId: transaction.id });
      });
      try {
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([saved]);
      } finally { await s.close(); }
    });

    // Risk 45 (stage 4.2B): only the user's own «Sin categoría» empties the category; data that Gemini omits or returns
    // empty never does.
    const saved = { account: 'Banco', category: 'Alimentación', subcategory: 'Restaurante' };
    const shown = (s: Awaited<ReturnType<typeof open>>, field: string) => {
      const plan = s.current().draft!.plan;
      const item = buildEditableFields(plan.actions.find(action => action.id === 'a2')!, plan, s.current().context!).find(value => value.field === field)!;
      return item.options.find(option => option.value === item.value)?.label;
    };
    test.each([
      ['«Sin categoría», with its subcategory', 'categoryId', { category: null, subcategory: null }],
      ['«Sin subcategoría», and keeps the category', 'subcategoryId', { category: 'Alimentación', subcategory: null }],
    ])('risk 45, acceptance: an edit saves %s', async (_label, field, expected) => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.edit(field, '__none__');
        expect(shown(s, 'categoryId')).toBe(expected.category ? 'Alimentación · Gasto' : 'Sin categoría');
        expect(shown(s, 'subcategoryId')).toBe('Sin subcategoría');
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([{ account: 'Banco', ...expected }]);
        expect(s.balance('Banco')).toBe(750000);
      } finally { await s.close(); }
    });

    test.each([
      ['omitted', { description: 'Cena' }],
      ['empty', { categoryId: null, categoryName: null, categoryRef: null, description: 'Cena', subcategoryId: null }],
      ['as a blank text', { categoryId: '', categoryName: ' ', categoryRef: '', description: 'Cena', subcategoryId: '' }],
    ])('risk 45, acceptance: a category that Gemini returns %s keeps the saved one, and the review shows it', async (_label, fields) => {
      const s = await openEdit(fields);
      try {
        expect([shown(s, 'categoryId'), shown(s, 'subcategoryId')]).toEqual(['Alimentación · Gasto', 'Restaurante']);
        await s.correct(fields);
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([saved]);
      } finally { await s.close(); }
    });

    test.each([
      ['another category', 'home', { category: 'Hogar', subcategory: null }],
      ['«Sin categoría»', '__none__', { category: null, subcategory: null }],
    ])('risk 45, acceptance: a correction of another field that returns the category empty keeps the chosen %s', async (_label, value, expected) => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.edit('categoryId', value);
        await s.correct({ amount: 2005, categoryId: null, description: 'Cena' });
        await s.correct({ amount: 2005, categoryId: '', description: 'Cena' });
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([{ account: 'Banco', ...expected }]);
      } finally { await s.close(); }
    });

    // Owner's rule (2026-12-24): an answer belongs to its action, on its own movement. A correction that takes the action to another
    // operation or movement, or drops it, is not applied, whatever Gemini repeats or leaves out.
    describe('a correction that points to another movement', () => {
      const MOVED = 'Este cambio apunta a otro movimiento. Cancela el borrador y pídelo de nuevo.';
      const repeated = { accountId: 'target', accountName: 'Destino', categoryId: 'home', description: 'Cena' };
      const same = { entity: 'transaction', id: 'a2', operation: 'update', targetId: 'one' };
      const added = { entity: 'transaction', id: 'a2', operation: 'create' };
      const openTwo = async (start: Record<string, unknown>, names = ['Uno', 'Dos'], ...others: Record<string, unknown>[]) => open(async s => {
        for (const [index, id] of ['one', 'two'].entries()) {
          const { transaction } = await s.save({ categoryId: index ? 'home' : 'food', subcategoryId: index ? undefined : 'rest' });
          s.native.prepare('UPDATE transactions SET id = ?, description = ? WHERE id = ?').run(id, names[index]!, transaction.id);
        }
        return planOf(...others as never[], { fields: start.operation === 'create' ? { ...base, accountId: 'bank', categoryId: 'food' } : { description: 'Cena' }, ...start } as never);
      });
      type Opened = Awaited<ReturnType<typeof open>>;
      const revise = async (s: Opened, ...actions: Record<string, unknown>[]) => {
        const reply = { summary: 'Plan', actions: actions.map(({ fields = repeated, ...action }) => ({ ...action, fieldsJson: JSON.stringify(fields) })) };
        globalThis.fetch = jest.fn(async () => ({ json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), ok: true, status: 200 })) as unknown as typeof fetch;
        await act(async () => { s.current().setInput('no, era el otro'); });
        await act(async () => { await s.current().reviseDraft(); });
      };
      const stored = (s: Opened) => s.native.prepare('SELECT * FROM ai_command_drafts').all();
      const ledger = (s: Opened) => [s.native.prepare('SELECT * FROM transactions ORDER BY id').all(), s.balance('Banco'), s.balance('Destino')];
      const expectRejected = async (s: Opened, ...actions: Record<string, unknown>[]) => {
        const before = [JSON.parse(JSON.stringify(s.current().draft)), stored(s), ledger(s)];
        await revise(s, ...actions);
        expect(s.current().errorMessage).toBe(MOVED);
        expect([s.current().draft, stored(s), ledger(s)]).toEqual(before);
      };

      test.each<[string, Record<string, unknown>, Record<string, unknown>[]]>([
        ['a new movement becomes an edit', added, [same]],
        ['a new movement becomes an edit without the answers', added, [{ ...same, fields: { description: 'Cena' } }]],
        ['a new movement becomes an edit with the account name as its ID', added, [{ ...same, fields: { accountId: 'Destino' } }]],
        ['a new movement becomes a deletion', added, [{ ...same, fields: {}, operation: 'delete' }]],
        ['a new movement comes back with another action ID', added, [{ ...same, id: 'a9' }]],
        ['a new movement becomes another record', added, [{ entity: 'category', fields: { color: '#ffffff', name: 'Viajes', type: 'expense' }, id: 'a2', operation: 'create' }]],
        ['an edit names another movement by its ID', same, [{ ...same, targetId: 'two' }]],
        ['an edit names another movement by its name', same, [{ ...same, targetId: undefined, targetName: 'Dos' }]],
        ['an edit keeps its ID next to the name of another movement', same, [{ ...same, targetName: 'Dos' }]],
        ['an edit names no movement', same, [{ ...same, targetId: undefined }]],
        ['an edit names an unknown movement', same, [{ ...same, targetId: 'three' }]],
        ['an edit names an unknown movement next to its own name', same, [{ ...same, targetId: 'three', targetName: 'Uno' }]],
        ['an edit whose movement was never known', { ...same, targetId: undefined }, [{ ...same, targetId: undefined }]],
        ['an edit becomes a deletion', same, [{ ...same, fields: {}, operation: 'delete' }]],
        ['an edit becomes a new movement', same, [{ ...added, fields: { ...base, ...repeated } }]],
        ['an edit comes back with another action ID', same, [{ ...same, id: 'a9' }]],
      ])('acceptance: %s, so the answered draft stays as it was', async (_label, start, actions) => {
        const s = await openTwo(start);
        try {
          await s.edit('accountId', 'target');
          await expectRejected(s, ...actions);
          await expectRejected(s, ...actions);
        } finally { await s.close(); }
      });

      test('acceptance: «Sin categoría» is an answer too', async () => {
        const s = await openTwo(same);
        try {
          await s.edit('categoryId', '__none__');
          await expectRejected(s, { ...same, fields: { description: 'Cena' }, targetId: 'two' });
        } finally { await s.close(); }
      });

      // The model chooses the action IDs, and the schema allows a dot.
      test('a normal correction keeps the answer of an action whose ID has a dot', async () => {
        const dotted = { ...same, id: 'a.2' };
        const s = await openTwo(dotted);
        try {
          const action = s.current().draft!.plan.actions[0]!;
          const editable = buildEditableFields(action, s.current().draft!.plan, s.current().context!).find(item => item.field === 'categoryId')!;
          await act(async () => { await s.current().editField(editable, 'home'); });
          await revise(s, { ...dotted, fields: { categoryId: null, description: 'Cena' } });
          expect(s.current().errorMessage).toBeUndefined();
          expect(await s.answerRest()).toEqual([]);
          expect(s.native.prepare("SELECT category_id FROM transactions WHERE id = 'one'").all()).toEqual([{ category_id: 'home' }]);
        } finally { await s.close(); }
      });

      test('a blank ID next to the right name does not undo «Sin categoría»', async () => {
        const s = await openTwo(same);
        try {
          await s.edit('categoryId', '__none__');
          await revise(s, { ...same, fields: { categoryId: null, subcategoryId: 'rest' }, targetId: '', targetName: 'Uno' });
          expect(s.current().errorMessage).toBeUndefined();
          expect(await s.answerRest()).toEqual([]);
          expect(s.native.prepare("SELECT category_id, subcategory_id FROM transactions WHERE id = 'one'").all()).toEqual([{ category_id: null, subcategory_id: null }]);
        } finally { await s.close(); }
      });

      test('acceptance: a new account of the plan chosen in the review is an answer too', async () => {
        const account = { entity: 'debitAccount', fields: { initialBalance: 0, institutionName: 'Nueva', name: 'Nueva', recurringIncomeEnabled: false }, id: 'a1', operation: 'create', clientRef: 'newacc' };
        const s = await openTwo(same, ['Uno', 'Dos'], account);
        try {
          await s.edit('accountId', '__ref__newacc');
          await revise(s, account, { ...same, fields: { description: 'Cena' } });
          expect(s.current().errorMessage).toBeUndefined();
          expect(s.current().draft!.plan.actions[1]!.fields).toMatchObject({ accountRef: 'newacc' });
          await expectRejected(s, account, { ...same, fields: { accountRef: 'newacc' }, targetId: 'two' });
        } finally { await s.close(); }
      });

      test.each<[string, string, string, string, string]>([
        ['account', 'debitAccount', 'bank', 'target', 'Destino'],
        ['category', 'category', 'food', 'home', 'Hogar'],
        ['subcategory', 'subcategory', 'rest', 'yard', ''],
      ])('acceptance: the rule also covers the edit of a saved %s', async (_label, entity, id, other, otherName) => {
        const edited = { entity, fields: {}, id: 'a2', operation: 'update', targetId: id };
        const s = await openTwo(edited);
        try {
          await s.edit('name', 'Renombrada');
          await expectRejected(s, { ...edited, targetId: other });
          if (otherName) await expectRejected(s, { ...edited, targetName: otherName });
          await revise(s, { ...edited, fields: { name: 'Otra' } });
          expect(s.current().errorMessage).toBeUndefined();
        } finally { await s.close(); }
      });

      test('acceptance: the movement chosen in a question is an answer too', async () => {
        const s = await openTwo({ ...same, targetId: undefined });
        try {
          const [question] = s.current().questions;
          expect(question!.field).toBe('targetId');
          await act(async () => { await s.current().answerQuestion(question!, 'one'); });
          await expectRejected(s, { ...same, targetId: 'two' });
        } finally { await s.close(); }
      });

      test('acceptance: an answer that a normal correction replaced still counts, because Gemini keeps reading it', async () => {
        const s = await openTwo(same);
        try {
          await revise(s, { ...same, fields: { accountName: 'Rara' } });
          const [question] = s.current().questions;
          await act(async () => { await s.current().answerQuestion(question!, 'target'); });
          await revise(s, { ...same, fields: { accountId: 'bank' } });
          expect(s.current().errorMessage).toBeUndefined();
          expect(s.current().draft!.plan.answeredFields).toEqual([]);
          await expectRejected(s, { ...same, targetId: 'two' });
        } finally { await s.close(); }
      });

      test.each<[string, Record<string, unknown>, Record<string, unknown>, string[]]>([
        ['its ID', same, same, ['Uno', 'Dos']],
        ['its name', same, { ...same, targetId: undefined, targetName: 'uno' }, ['Uno', 'Dos']],
        ['its ID and name', same, { ...same, targetName: 'Uno' }, ['Uno', 'Dos']],
        ['its ID and the same vague name as before', { ...same, targetName: 'el de ayer' }, { ...same, targetName: 'el de ayer' }, ['Uno', 'Dos']],
        ['its ID and a name that another one shares', same, { ...same, targetName: 'Igual' }, ['Igual', 'Igual']],
        ['its action, still to be created', added, { ...added, fields: base }, ['Uno', 'Dos']],
      ])('acceptance: a correction on the same movement, given by %s, keeps the answers and can be confirmed', async (_label, start, action, names) => {
        const s = await openTwo(start, names);
        try {
          await s.edit('accountId', 'target');
          await revise(s, { ...action, fields: { ...(action.fields as object), description: 'Almuerzo' } });
          expect(s.current().errorMessage).toBeUndefined();
          expect(s.current().draft!.plan.actions[0]!.fields).toMatchObject({ accountId: 'target', description: 'Almuerzo' });
          expect(await s.answerRest({ categoryId: 'food' })).not.toContain('accountId');
          expect(s.native.prepare("SELECT account_id FROM transactions WHERE description = 'Almuerzo'").all()).toEqual([{ account_id: 'target' }]);
          expect(s.native.prepare("SELECT account_id FROM transactions WHERE id = 'two'").all()).toEqual([{ account_id: 'bank' }]);
          expect([s.balance('Banco'), s.balance('Destino')]).toEqual(start === added ? [500000, -2005] : [750000, -250000]);
        } finally { await s.close(); }
      });

      // Gemini keeps the ID of the draft next to the name of the movement the user meant.
      test.each<[string, Record<string, unknown>, unknown[], number]>([
        ['an edit', { fields: { description: 'Corregido' } }, [{ id: 'one', description: 'Almuerzo' }, { id: 'two', description: 'Corregido' }], 500000],
        ['a deletion', { fields: {}, operation: 'delete' }, [{ id: 'one', description: 'Almuerzo' }], 750000],
      ])('acceptance: without answers, %s that keeps its ID next to the name of another movement asks which one', async (_label, change, expected, balance) => {
        const start = { ...same, ...change, targetName: 'Almuerzo' };
        const s = await openTwo(start, ['Almuerzo', 'Cena']);
        try {
          expect(s.current().questions).toEqual([]);
          const before = ledger(s);
          await revise(s, { ...start, targetName: 'Cena' });
          expect(s.current().errorMessage).toBeUndefined();
          expect(s.current().questions.map(question => question.field)).toEqual(['targetId']);
          await act(async () => { await s.current().confirm(); });
          expect(ledger(s)).toEqual(before);
          await act(async () => { await s.current().answerQuestion(s.current().questions[0]!, 'two'); });
          expect(await s.answerRest()).toEqual([]);
          expect(s.native.prepare('SELECT id, description FROM transactions ORDER BY id').all()).toEqual(expected);
          expect(s.balance('Banco')).toBe(balance);
        } finally { await s.close(); }
      });

      const removal = { fields: {}, operation: 'delete' };
      test.each<[string, Record<string, unknown>, string[], string[]]>([
        ['an edit next to its new name does not ask', { fields: { description: 'Desayuno' }, targetName: 'Desayuno' }, ['Almuerzo', 'Cena'], []],
        ['an edit next to a new name that another one already has asks', { fields: { description: 'Cena' }, targetName: 'Cena' }, ['Almuerzo', 'Cena'], ['targetId']],
        ['an edit next to part of the name of another one asks', { targetName: 'cena' }, ['Almuerzo', 'Cena con Ana'], ['targetId']],
        ['an edit next to a new name that is part of another one does not ask', { fields: { description: 'Cena' }, targetName: 'Cena' }, ['Almuerzo', 'Cena con Ana'], []],
        ['an edit next to part of its own name, shared by another one, does not ask', { targetName: 'Almuer' }, ['Almuerzo', 'Almuerzo con Ana'], []],
        ['an edit next to its own name, shared by another one, does not ask', { targetName: 'almuerzo' }, ['Almuerzo', 'Almuerzo'], []],
        ['a deletion next to its own name, shared by another one, does not ask', { ...removal, targetName: 'almuerzo' }, ['Almuerzo', 'Almuerzo'], []],
        ['a deletion next to a blank name does not ask', { ...removal, targetName: ' ' }, ['Almuerzo', 'Cena'], []],
        ['a deletion next to an unknown name asks', { ...removal, targetName: 'Desayuno' }, ['Almuerzo', 'Cena'], ['targetId']],
      ])('acceptance: without answers, the ID of %s', async (_label, change, names, asked) => {
        const start = { ...same, fields: { description: 'Corregido' }, ...change, targetName: 'Almuerzo' };
        const s = await openTwo(start, names);
        try {
          expect(s.current().questions).toEqual([]);
          await revise(s, { ...start, ...change });
          expect(s.current().errorMessage).toBeUndefined();
          expect(s.current().questions.map(question => question.field)).toEqual(asked);
          const before = ledger(s);
          await s.confirm();
          if (asked.length) expect(ledger(s)).toEqual(before);
          const kept = s.native.prepare("SELECT description FROM transactions WHERE id = 'one'").all();
          if (!asked.length) expect(kept).toEqual(change.operation === 'delete' ? [] : [{ description: (start.fields as { description: string }).description }]);
          expect(s.native.prepare("SELECT description FROM transactions WHERE id = 'two'").all()).toEqual([{ description: names[1] }]);
        } finally { await s.close(); }
      });

      // The real Gemini took «no, era Cena» as a new name (2026-12-24): same ID, its own name and the other one's as description.
      const amounts = (s: Opened) => s.native.prepare('SELECT id, description, amount FROM transactions ORDER BY id').all();
      test.each<[string, string, unknown[]]>([
        ['the other movement', 'two', [{ id: 'one', description: 'Almuerzo', amount: 250000 }, { id: 'two', description: 'Cena', amount: 2005 }]],
        ['the same one, to rename it', 'one', [{ id: 'one', description: 'Cena', amount: 2005 }, { id: 'two', description: 'Cena', amount: 250000 }]],
      ])('acceptance: a correction whose new description is the name of another movement asks once; answering %s', async (_label, answer, expected) => {
        const start = { ...same, fields: { amount: 2005 }, targetName: 'Almuerzo' };
        const s = await openTwo(start, ['Almuerzo', 'Cena']);
        try {
          expect(s.current().questions).toEqual([]);
          const before = ledger(s);
          await revise(s, { ...start, fields: { amount: 2005, description: 'Cena' } });
          expect(s.current().errorMessage).toBeUndefined();
          expect(s.current().questions.map(question => question.field)).toEqual(['targetId']);
          await act(async () => { await s.current().confirm(); });
          expect(ledger(s)).toEqual(before);
          await act(async () => { await s.current().answerQuestion(s.current().questions[0]!, answer); });
          expect(s.current().questions).toEqual([]);
          await s.confirm();
          expect(amounts(s)).toEqual(expected);
          expect(s.balance('Banco')).toBe(747995);
        } finally { await s.close(); }
      });

      test.each<[string, Record<string, unknown>, Record<string, unknown>, string[]]>([
        ['is part of the name of another one', { amount: 2005 }, { amount: 2005, description: 'Cena' }, ['Almuerzo', 'Cena con Ana']],
        ['is its own, shared by another one', { amount: 2005 }, { amount: 2005, description: 'almuerzo' }, ['Almuerzo', 'Almuerzo']],
        ['was already in the draft', { description: 'Cena' }, { amount: 2005, description: 'Cena' }, ['Almuerzo', 'Cena']],
      ])('a correction whose description %s does not ask', async (_label, fields, revised, names) => {
        const start = { ...same, targetName: 'Almuerzo' };
        const s = await openTwo({ ...start, fields }, names);
        try {
          await revise(s, { ...start, fields: revised });
          expect(s.current().errorMessage).toBeUndefined();
          expect(s.current().questions).toEqual([]);
        } finally { await s.close(); }
      });

      test('acceptance: a second correction does not remove the pending question about a description taken from another movement', async () => {
        const start = { ...same, fields: { amount: 2005 }, targetName: 'Almuerzo' };
        const s = await openTwo(start, ['Almuerzo', 'Cena']);
        try {
          const before = ledger(s);
          await revise(s, { ...start, fields: { amount: 2005, description: 'Cena' }, targetName: 'Cena' });
          expect(s.current().questions.map(question => question.field)).toEqual(['targetId']);
          await revise(s, { ...start, fields: { amount: 2005, description: 'Cena' } });
          expect(s.current().errorMessage).toBeUndefined();
          expect(s.current().questions.map(question => question.field)).toEqual(['targetId']);
          await act(async () => { await s.current().confirm(); });
          expect(ledger(s)).toEqual(before);
        } finally { await s.close(); }
      });

      test('acceptance: a correction that moves the edit to another movement but keeps the name of the previous one asks', async () => {
        const start = { ...same, fields: { amount: 2005, description: 'Cena' }, targetId: 'two', targetName: 'Cena' };
        const s = await openTwo(start, ['Almuerzo', 'Cena']);
        try {
          expect(s.current().questions).toEqual([]);
          await revise(s, { ...start, targetId: 'one', targetName: 'Almuerzo' });
          expect(s.current().questions.map(question => question.field)).toEqual(['targetId']);
        } finally { await s.close(); }
      });

      test('acceptance: a correction whose new description is the merchant of another movement asks', async () => {
        const start = { ...same, fields: { amount: 2005 }, targetName: 'Almuerzo' };
        const s = await openStored(start, ['Almuerzo', 'Cena'], "UPDATE transactions SET merchant_name = 'Café' WHERE id = 'two'");
        try {
          expect(s.current().questions).toEqual([]);
          await revise(s, { ...start, fields: { amount: 2005, description: 'Café' } });
          expect(s.current().questions.map(question => question.field)).toEqual(['targetId']);
        } finally { await s.close(); }
      });

      test('acceptance: with answers, a correction whose new description is the name of another movement is rejected', async () => {
        const start = { ...same, fields: { amount: 2005 }, targetName: 'Almuerzo' };
        const s = await openTwo(start, ['Almuerzo', 'Cena']);
        try {
          await s.edit('accountId', 'target');
          await expectRejected(s, { ...start, fields: { accountId: 'target', amount: 2005, description: 'Cena' } });
        } finally { await s.close(); }
      });

      // The draft opens with the contradiction already stored, as one saved before the rule would.
      const openStored = (action: Record<string, unknown>, names: string[], sql: string) => open(async s => {
        for (const [index, id] of ['one', 'two', 'three'].slice(0, names.length).entries()) {
          const { transaction } = await s.save({ categoryId: 'food' });
          s.native.prepare('UPDATE transactions SET id = ?, description = ? WHERE id = ?').run(id, names[index]!, transaction.id);
        }
        s.native.exec(sql);
        return planOf({ ...same, fields: { description: 'Corregido' }, ...action });
      });
      test.each<[string, string, string[], string, string[]]>([
        ['the name of several other movements asks', 'Cena', ['Almuerzo', 'Cena', 'Cena'], '', ['targetId']],
        ['the name of a movement the assistant cannot edit asks', 'Cena', ['Almuerzo', 'Cena'], "UPDATE transactions SET type = 'creditCardPayment' WHERE id = 'two'", ['targetId']],
        ['the merchant of another movement asks', 'Café', ['Almuerzo', 'Cena'], "UPDATE transactions SET merchant_name = 'Café' WHERE id = 'two'", ['targetId']],
        ['part of the merchant of another movement asks', 'Café', ['Almuerzo', 'Cena'], "UPDATE transactions SET merchant_name = 'Café Central' WHERE id = 'two'", ['targetId']],
        ['part of its own merchant, shared by another one, does not ask', 'Café', ['Almuerzo', 'Cena'], "UPDATE transactions SET merchant_name = 'Café Central'", []],
        ['its own merchant does not ask', 'Café', ['Almuerzo', 'Cena'], "UPDATE transactions SET merchant_name = 'Café' WHERE id = 'one'", []],
      ])('acceptance: a stored edit whose ID is next to %s', async (_label, targetName, names, sql, asked) => {
        const s = await openStored({ targetName }, names, sql);
        try {
          const before = ledger(s);
          expect(s.current().questions.map(question => question.field)).toEqual(asked);
          await s.confirm();
          if (asked.length) expect(ledger(s)).toEqual(before);
          else expect(s.native.prepare("SELECT description FROM transactions WHERE id = 'one'").all()).toEqual([{ description: 'Corregido' }]);
        } finally { await s.close(); }
      });

      test('acceptance: while the movement is in doubt, a category name does not take the type of the discarded one', async () => {
        const s = await openStored({ fields: { categoryName: 'Otros' }, targetName: 'Cena' }, ['Almuerzo', 'Cena'],
          `INSERT INTO categories (id,name,type,macro_category,color) VALUES ('other-out','Otros','expense','Otros','#ffffff'), ('other-in','Otros','income','Otros','#ffffff');
           UPDATE transactions SET type = 'income', category_id = NULL WHERE id = 'two';`);
        try {
          expect(s.current().questions.map(question => question.field)).toEqual(['targetId']);
          expect(await s.answerRest({ targetId: 'two' })).toEqual(['targetId']);
          expect(s.native.prepare('SELECT id, category_id FROM transactions ORDER BY id').all()).toEqual([{ id: 'one', category_id: 'food' }, { id: 'two', category_id: 'other-in' }]);
        } finally { await s.close(); }
      });

      test('without answers, a correction may still point to another movement', async () => {
        const s = await openTwo(same);
        try {
          await revise(s, { ...same, fields: { description: 'Cena' }, targetId: 'two' });
          expect(s.current().errorMessage).toBeUndefined();
          expect(await s.answerRest()).toEqual([]);
          expect(s.native.prepare('SELECT id, description FROM transactions ORDER BY id').all()).toEqual([{ id: 'one', description: 'Uno' }, { id: 'two', description: 'Cena' }]);
        } finally { await s.close(); }
      });
    });

    test.each([
      ['its ID', { subcategoryId: 'rest' }],
      ['its name', { subcategoryName: 'restaurante' }],
    ])('risk 45, acceptance: the saved subcategory repeated by %s does not undo «Sin categoría»', async (_label, repeated) => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.edit('categoryId', '__none__');
        await s.correct({ categoryId: null, description: 'Cena', ...repeated });
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([{ account: 'Banco', category: null, subcategory: null }]);
      } finally { await s.close(); }
    });

    test.each([
      ['its ID', { subcategoryId: 'rest' }],
      ['its ID and category', { categoryId: 'food', subcategoryId: 'rest' }],
      ['its name', { subcategoryName: 'Restaurante' }],
    ])('risk 45, acceptance: the saved subcategory repeated by %s does not undo «Sin subcategoría»', async (_label, repeated) => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.edit('subcategoryId', '__none__');
        await s.correct({ amount: 2005, description: 'Cena', ...repeated });
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([{ account: 'Banco', category: 'Alimentación', subcategory: null }]);
      } finally { await s.close(); }
    });

    test('risk 45: saving the shown category without changing it adds nothing to the plan sent to Gemini', async () => {
      const s = await openEdit({ description: 'Cena', transactionType: 'income' });
      try {
        const before = s.current().draft!.plan;
        await s.edit('categoryId', 'food');
        expect(s.current().draft!.plan).toEqual(before);
      } finally { await s.close(); }
    });

    // In a correction, neither the ID nor the name may silently replace the account that the user chose.
    test.each([
      ['the chosen target', { accountId: 'bank', accountName: 'Destino' }, 'target', { accountId: 'bank', accountName: 'Destino' }],
      ['the chosen bank', { accountId: 'bank', accountName: 'Destino' }, 'bank', { accountId: 'bank', accountName: 'Destino' }],
      ['an account that was not asked for', { accountId: 'bank' }, undefined, { accountId: 'target', accountName: 'Banco' }],
    ])('risk 51, acceptance: a correction that contradicts itself over %s asks again and writes nothing', async (_label, fields, answer, after) => {
      const s = await openEdit(fields);
      try {
        if (answer) await s.edit('accountId', answer);
        const start = s.links();
        await s.correct({ amount: 2005, ...after });
        expect(s.current().questions.map(question => question.field)).toEqual(['accountId']);
        await s.confirm();
        expect(s.links()).toEqual(start);
        expect(await s.answerRest({ accountId: 'target' })).toEqual(['accountId']);
        expect(s.links()).toEqual([{ ...saved, account: 'Destino' }]);
      } finally { await s.close(); }
    });

    test('risk 45, acceptance: «Sin categoría» also removes a new subcategory', async () => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.edit('subcategoryId', 'yard');
        await s.edit('categoryId', '__none__');
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([{ account: 'Banco', category: null, subcategory: null }]);
      } finally { await s.close(); }
    });

    test('risk 45, acceptance: the review shows the category that an edit of the type keeps', async () => {
      const s = await openEdit({ transactionType: 'income' });
      try {
        expect(shown(s, 'categoryId')).toBe('Alimentación · Gasto');
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([saved]);
      } finally { await s.close(); }
    });

    test('risk 51: an unknown category ID is never linked to a new category with a similar ID', () => {
      const context = { accounts: [], categories: [], subcategories: [], transactions: [] };
      const once = normalizeAiCommandPlan({ version: 1, summary: 'Plan', answeredFields: [], actions: [
        { entity: 'category', fields: { name: 'Nueva', type: 'expense' }, id: 'action-2', operation: 'create' },
        { entity: 'transaction', fields: { categoryId: 'category-2' }, id: 'a2', operation: 'update', targetId: 't' },
      ] } as never, context);
      expect(normalizeAiCommandPlan(once, context)).toEqual(once);
    });

    test('risk 45, acceptance: choosing a category after «Sin categoría» saves it', async () => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.edit('categoryId', '__none__');
        await s.edit('categoryId', 'home');
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([{ account: 'Banco', category: 'Hogar', subcategory: null }]);
      } finally { await s.close(); }
    });

    test('risk 45, acceptance: Gemini cannot declare that the user emptied the category', async () => {
      const s = await openEdit({ description: 'Cena' });
      try {
        await s.current().cancelDraft();
        const id = (s.native.prepare('SELECT id FROM transactions').all() as { id: string }[])[0]!.id;
        const reply = { actions: [{ entity: 'transaction', fieldsJson: JSON.stringify({ categoryId: null, description: 'Cena' }), id: 'a2', operation: 'update', targetId: id }],
          answeredFields: ['a2.categoryId', 'a2.subcategoryId'], summary: 'Plan' };
        globalThis.fetch = jest.fn(async () => ({ json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), ok: true, status: 200 })) as unknown as typeof fetch;
        await act(async () => { s.current().setInput('cambia la descripción a Cena'); });
        await act(async () => { await s.current().submit(); });
        expect(s.current().draft!.plan.answeredFields).toEqual([]);
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([saved]);
      } finally { await s.close(); }
    });
  });

  test('risk 43, acceptance: a correction whose links repeat the current IDs keeps every answer', async () => {
    const s = await open(answered({ subcategoryId: 'rest' }));
    try {
      await s.correct({ ...base, accountRef: 'bank', categoryRef: 'food' });
      expect(await s.answerRest()).toEqual([]);
      expect(s.links()).toEqual([{ account: 'Banco', category: 'Alimentación', subcategory: 'Restaurante' }]);
    } finally { await s.close(); }
  });

  test('risk 43, acceptance: the name in a correction wins over a link that repeats the current ID', async () => {
    const s = await open(answered({}));
    try {
      await s.correct({ ...base, accountName: 'Destino', accountRef: 'bank' });
      expect(await s.answerRest()).toEqual([]);
      expect(s.links()).toEqual([{ account: 'Destino', category: 'Alimentación', subcategory: null }]);
      expect([s.balance('Banco'), s.balance('Destino')]).toEqual([1000000, -2005]);
    } finally { await s.close(); }
  });

  describe('risk 43: a link never beats a name that contradicts it, nor brings a record of the wrong kind', () => {
    // Expense subcategories «Patio» and «Vieja» (inactive), and an income category with its subcategory «Bono».
    const EXTRA = `INSERT INTO categories (id,name,type,macro_category,color) VALUES ('salary','Salario','income','Ingresos','#ffffff');
      INSERT INTO subcategories (id,category_id,name,is_active,created_at,updated_at) VALUES ('yard','home','Patio',1,'2026-10-01','2026-10-01'),
        ('old','food','Vieja',0,'2026-10-01','2026-10-01'), ('bonus','salary','Bono',1,'2026-10-01','2026-10-01');
      INSERT INTO accounts (id,name,type,status,currency,balance_amount,created_at,updated_at) VALUES ('closed','Cerrada','bankAccount','closed','COP',0,'2026-10-01','2026-10-01');`;
    const openEdit = (saved: Parameters<Setup['save']>[0] = {}) => open(async s => {
      s.native.exec(EXTRA);
      const { transaction } = await s.save({ categoryId: 'food', subcategoryId: 'rest', ...saved });
      return planOf({ entity: 'transaction', fields: { description: 'Cena' }, id: 'a2', operation: 'update', targetId: transaction.id });
    });

    test.each([
      ['an account with its own name', {}, { accountName: 'Destino', accountRef: 'target' }, { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }, 1000000],
      ['a category and its subcategory', {}, { categoryRef: 'home', subcategoryRef: 'yard' }, { account: 'Banco', category: 'Hogar', subcategory: 'Patio' }, 750000],
      ['a subcategory alone', { categoryId: undefined, subcategoryId: undefined }, { subcategoryRef: 'rest' }, { account: 'Banco', category: 'Alimentación', subcategory: 'Restaurante' }, 750000],
      ['a category named without accents or capitals', {}, { categoryName: 'alimentacion', categoryRef: 'food' }, { account: 'Banco', category: 'Alimentación', subcategory: 'Restaurante' }, 750000],
      ['a category of the corrected type', {}, { categoryRef: 'salary', transactionType: 'income' }, { account: 'Banco', category: 'Salario', subcategory: null }, 1250000],
    ])('acceptance: an edit linked to %s uses it', async (_label, saved, after, expected, balance) => {
      const s = await openEdit(saved);
      try {
        await s.correct({ description: 'Cena', ...after });
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([expected]);
        expect(s.balance('Banco')).toBe(balance);
      } finally { await s.close(); }
    });

    test.each([
      ['another account than the one it names', { accountName: 'Destino', accountRef: 'bank' }, ['accountId'], { accountId: 'target' }, ['accountId'], { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }],
      ['a saved account but names an unknown one', { accountName: 'Nequi', accountRef: 'bank' }, ['accountId'], { accountId: 'target' }, ['accountId'], { account: 'Destino', category: 'Alimentación', subcategory: 'Restaurante' }],
      ['another category than the one it names', { categoryName: 'Hogar', categoryRef: 'food' }, ['categoryId'], { categoryId: 'home' }, ['categoryId'], { account: 'Banco', category: 'Hogar', subcategory: null }],
      ['a subcategory of the other type', { subcategoryRef: 'bonus' }, ['subcategoryId'], { subcategoryId: 'rest' }, ['subcategoryId'], { account: 'Banco', category: 'Alimentación', subcategory: 'Restaurante' }],
      ['an inactive subcategory', { subcategoryRef: 'old' }, ['subcategoryId'], { subcategoryId: 'rest' }, ['subcategoryId'], { account: 'Banco', category: 'Alimentación', subcategory: 'Restaurante' }],
      // Once the category is answered, the subcategory link is valid and is not asked for.
      ['a subcategory but names an unknown category', { categoryName: 'Rara', subcategoryRef: 'yard' }, ['categoryId', 'subcategoryId'], { categoryId: 'home' }, ['categoryId'], { account: 'Banco', category: 'Hogar', subcategory: 'Patio' }],
      // Risk 51 (stage 4.2B): the unknown category ID was dropped without saying so; now it is asked for, like an unknown link.
      ['a subcategory next to an unknown category ID', { categoryId: 'x', subcategoryRef: 'yard' }, ['categoryId', 'subcategoryId'], { categoryId: 'home' }, ['categoryId'], { account: 'Banco', category: 'Hogar', subcategory: 'Patio' }],
      ['a subcategory and an unknown category', { categoryRef: 'x', subcategoryRef: 'yard' }, ['categoryId', 'subcategoryId'], { categoryId: 'home' }, ['categoryId'], { account: 'Banco', category: 'Hogar', subcategory: 'Patio' }],
    ])('acceptance: an edit that links %s asks, and writes nothing before the answer', async (_label, after, questions, answers, asked, expected) => {
      const s = await openEdit();
      try {
        const start = [s.links(), s.movements(), s.balance('Banco')];
        await s.correct({ description: 'Cena', ...after });
        expect(s.current().questions.map(question => question.field)).toEqual(questions);
        await s.confirm();
        expect([s.links(), s.movements(), s.balance('Banco')]).toEqual(start);
        expect(await s.answerRest(answers)).toEqual(asked);
        expect(s.links()).toEqual([expected]);
      } finally { await s.close(); }
    });

    test('acceptance: the question for a link that contradicts the name does not say that the named account is missing', async () => {
      const s = await openEdit();
      try {
        await s.correct({ accountName: 'Destino', accountRef: 'bank', description: 'Cena' });
        expect(s.current().questions[0]!.prompt).toBe('No está claro qué quieres usar en Cuenta origen. ¿Cuál es?');
      } finally { await s.close(); }
    });

    test('acceptance: a correction linked to a category that the plan creates wins over the name of a saved one', async () => {
      const s = await open(answered({}));
      try {
        await s.correct({ ...base, categoryName: 'Hogar', categoryRef: 'trips' },
          { clientRef: 'trips', entity: 'category', fieldsJson: JSON.stringify({ color: '#ffffff', name: 'Viajes', type: 'expense' }), id: 'a1', operation: 'create' });
        await s.answerRest();
        expect(s.links()).toEqual([{ account: 'Banco', category: 'Viajes', subcategory: null }]);
      } finally { await s.close(); }
    });

    test('acceptance: an edit that links a closed target account asks for the target of the transfer', async () => {
      const s = await openEdit({ categoryId: undefined, subcategoryId: undefined, targetAccountId: 'target', transactionType: 'internalTransfer' });
      try {
        await s.correct({ description: 'Cena', targetAccountRef: 'closed' });
        expect(s.current().questions.map(question => question.field)).toEqual(['targetAccountId']);
        await s.answerRest();
        expect([s.balance('Banco'), s.balance('Destino'), s.balance('Cerrada')]).toEqual([750000, 250000, 0]);
      } finally { await s.close(); }
    });

    test.each(['target', 'x'])('acceptance: a target account linked to an expense (%s) is rejected, never ignored', async targetAccountRef => {
      const s = await openEdit();
      try {
        const start = [s.links(), s.movements(), s.balance('Banco')];
        await s.correct({ description: 'Otra', targetAccountRef });
        expect(s.current().questions).toEqual([]);
        await s.confirm();
        expect(s.current().errorMessage).toBe(REJECTED);
        expect([s.links(), s.movements(), s.balance('Banco')]).toEqual(start);
      } finally { await s.close(); }
    });

    test('acceptance: a correction to another account by ID wins over a link that repeats the current one', async () => {
      const s = await open(answered({}));
      try {
        await s.correct({ ...base, accountId: 'target', accountRef: 'bank' });
        expect(await s.answerRest()).toEqual([]);
        expect([s.balance('Banco'), s.balance('Destino')]).toEqual([1000000, -2005]);
      } finally { await s.close(); }
    });

    test('acceptance: repeating the category in its ID and its link keeps the answered subcategory', async () => {
      const s = await open(answered({ subcategoryId: 'rest' }));
      try {
        await s.correct({ ...base, categoryId: 'food', categoryRef: 'food' });
        expect(await s.answerRest()).toEqual([]);
        expect(s.links()).toEqual([{ account: 'Banco', category: 'Alimentación', subcategory: 'Restaurante' }]);
      } finally { await s.close(); }
    });

    test('acceptance: a link that repeats an account nobody was asked for keeps it', async () => {
      const s = await open({ ...answered({}), answeredFields: ['a2.categoryId', 'a2.subcategoryId', 'a2.notes'] } as AiCommandPlan);
      try {
        await s.correct({ ...base, accountRef: 'bank' });
        expect(await s.answerRest()).toEqual([]);
        expect(s.balance('Banco')).toBe(997995);
      } finally { await s.close(); }
    });

    test('acceptance: a new record is decided by its name, or asked for, when the link contradicts it', async () => {
      const s = await setup();
      try {
        const context = { ...s.context, categories: [...s.context.categories, { id: 'home', name: 'Hogar', type: 'expense' }, { id: 'salary', name: 'Salario', type: 'income' }],
          subcategories: [{ categoryId: 'food', id: 'rest', isActive: true, name: 'Restaurante' }, { categoryId: 'salary', id: 'bonus', isActive: true, name: 'Bono' }] } as AiPlanningContext;
        const fieldsOf = (action: Record<string, unknown>) => normalizeAiCommandPlan(planOf(action), context).actions[0]!.fields;
        const subscription = (fields: Record<string, unknown>) => ({ entity: 'subscription', fields, id: 's1', operation: 'create' });
        for (const action of [movement, subscription]) {
          expect(fieldsOf(action({ accountName: 'Destino', accountRef: 'bank' }))).toMatchObject({ accountId: 'target', accountRef: undefined });
          expect(fieldsOf(action({ accountName: 'Nequi', accountRef: 'bank' }))).toMatchObject({ accountId: undefined, accountRef: undefined });
          expect(fieldsOf(action({ subcategoryRef: 'rest' }))).toMatchObject({ categoryId: 'food', subcategoryId: 'rest', subcategoryRef: undefined });
          expect(fieldsOf(action({ subcategoryRef: 'bonus' }))).toMatchObject({ categoryId: undefined, subcategoryId: undefined, subcategoryRef: undefined });
          expect(fieldsOf(action({ categoryName: 'Rara', subcategoryRef: 'rest' }))).toMatchObject({ categoryId: undefined, subcategoryId: undefined, subcategoryRef: undefined });
        }
        expect(fieldsOf({ entity: 'subcategory', fields: { categoryName: 'Hogar', categoryRef: 'food', name: 'Rara' }, id: 's2', operation: 'create' }))
          .toMatchObject({ categoryId: 'home', categoryRef: undefined });
      } finally { s.native.close(); }
    });

    test('acceptance: a saved ID that ends in a number is not taken for a new account of the plan', async () => {
      const s = await setup();
      try {
        const context = { ...s.context, accounts: [...s.context.accounts, { ...s.context.accounts.find(item => item.id === 'bank')!, id: 'debit-card-banco-2', name: 'Banco dos' }] };
        const { actions } = normalizeAiCommandPlan(planOf({ entity: 'debitAccount', fields: { name: 'Nueva' }, id: 'action-2', operation: 'create' },
          movement({ accountRef: 'debit-card-banco-2' })), context);
        expect(actions[1]!.fields).toMatchObject({ accountId: 'debit-card-banco-2', accountRef: undefined });
      } finally { s.native.close(); }
    });
  });
});

describe('risk 43: links with the ID of a saved record in new records', () => {
  test('acceptance: a new movement uses them without asking', async () => {
    const s = await setup();
    try {
      const { asked, plan } = s.answerAll(planOf(movement({ accountRef: 'bank', categoryRef: 'food' })));
      expect(asked).toEqual(['subcategoryId', 'notes']);
      await executeAiCommandPlan(s.database, 'draft', plan);
      expect(s.movements()).toEqual([{ amount: 2005, category: 'food', subcategory: null, type: 'expense' }]);
      expect(s.balance('Banco')).toBe(997995);
    } finally { s.native.close(); }
  });

  test('acceptance: a new subscription and a new subcategory use them', async () => {
    const s = await setup();
    try {
      const { actions } = normalizeAiCommandPlan(planOf(
        { entity: 'subscription', fields: { accountRef: 'bank', categoryRef: 'food' }, id: 's1', operation: 'create' },
        { entity: 'subcategory', fields: { categoryRef: 'food', name: 'Rara' }, id: 's2', operation: 'create' },
      ), s.context);
      expect(actions[0]!.fields).toMatchObject({ accountId: 'bank', accountRef: undefined, categoryId: 'food', categoryRef: undefined });
      expect(actions[1]!.fields).toMatchObject({ categoryId: 'food', categoryRef: undefined });
    } finally { s.native.close(); }
  });
});
