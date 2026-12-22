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
        // Leaving it empty would not change the saved record, so it is not offered.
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
  });
});
