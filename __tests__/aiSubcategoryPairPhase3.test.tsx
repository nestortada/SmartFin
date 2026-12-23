// Phase 3, risks 49, 52 and 53 of docs/cierre-fase3.md: the AI review never writes a subcategory of another category, never
// moves one in use, and its editor does not show internal IDs. Synthetic data and real SQLite in Node (never the real Gemini or the Android driver).
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('rn-speech-recognition', () => ({
  RNSpeechRecognitionModule: { abort: jest.fn(), isRecognitionAvailable: jest.fn(() => true), requestPermissionsAsync: jest.fn(), start: jest.fn(), stop: jest.fn() },
  useSpeechRecognitionEvent: jest.fn(),
}));
import React from 'react';
import { Modal, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import {
  applyClarificationAnswer, buildClarificationQuestions, buildEditableFields, normalizeAiCommandPlan, updateAiActionField, type AiCommandPlan, type AiPlanningContext,
} from '../src/modules/transactions';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { createSqliteAiDraftRepository } from '../src/modules/transactions/repositories/sqliteAiDraftRepository';
import { AiAssistantScreen } from '../src/modules/transactions/ui/AiAssistantScreen';
import type { AiCommandDraft } from '../src/modules/transactions/types';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';

const REJECTED = 'La subcategoría no pertenece a la categoría elegida. Cámbiala en la revisión.';
const realFetch = globalThis.fetch;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  globalThis.fetch = jest.fn(async () => { throw new Error('No network in this test.'); }) as unknown as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; jest.useRealTimers(); });

const account = { clientRef: 'acc-new', entity: 'debitAccount', fields: { initialBalance: 100000, institutionName: 'Davivienda', name: 'Cuenta Semilla', recurringIncomeEnabled: false }, id: 'acc', operation: 'create' };
const garden = { clientRef: 'cat-new', entity: 'category', fields: { color: '#ffffff', name: 'Jardin', type: 'expense' }, id: 'cat', operation: 'create' };
const compost = { clientRef: 'sub-new', entity: 'subcategory', fields: { categoryRef: 'cat-new', color: '#ffffff', name: 'Abono' }, id: 'sub', operation: 'create' };
const movement = (fields: Record<string, unknown>, rest: Record<string, unknown> = {}) => ({
  entity: 'transaction', id: 'mov', operation: 'create', ...rest,
  fields: { accountId: 'bank', amount: 2005, date: '2026-10-11', description: 'Semillas', notes: null, transactionType: 'expense', ...fields },
});
const planOf = (...actions: Record<string, unknown>[]) => ({ actions, answeredFields: ['mov.notes', 'mov.subcategoryId'], summary: 'Plan', version: 1 }) as unknown as AiCommandPlan;

async function setup() {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('food','Alimentación','expense','Vida','#ffffff'),('pets','Mascotas','expense','Vida','#ffffff')");
  f.native.exec("INSERT INTO subcategories (id,category_id,name,created_at,updated_at) VALUES ('dogfood','pets','Comida Perro','2026-10-01','2026-10-01'),('rest','food','Restaurante','2026-10-01','2026-10-01')");
  const context = {
    accounts: await f.accountRepository.getAccounts(),
    categories: [{ id: 'food', name: 'Alimentación', type: 'expense' }, { id: 'pets', name: 'Mascotas', type: 'expense' }],
    subcategories: [{ categoryId: 'pets', id: 'dogfood', isActive: true, name: 'Comida Perro' }, { categoryId: 'food', id: 'rest', isActive: true, name: 'Restaurante' }],
    transactions: [],
  } as unknown as AiPlanningContext;
  const field = (plan: AiCommandPlan, id: string, name: string) =>
    buildEditableFields(plan.actions.find(action => action.id === id)!, plan, context).find(item => item.field === name)!;
  const edit = (plan: AiCommandPlan, id: string, name: string, value: string) =>
    normalizeAiCommandPlan(updateAiActionField(plan, field(plan, id, name), value, context), context);
  const rows = () => f.native.prepare(`SELECT t.amount, a.name AS account, c.name AS category, s.name AS subcategory, p.name AS parent FROM transactions t
    LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id LEFT JOIN subcategories s ON s.id = t.subcategory_id
    LEFT JOIN categories p ON p.id = s.category_id ORDER BY t.id`).all();
  const state = () => ['accounts', 'categories', 'recurring_subscriptions', 'subcategories', 'transactions'].map(table => f.native.prepare(`SELECT * FROM ${table} ORDER BY id`).all());
  return { ...f, context, edit, field, rows, state };
}
const labels = (options: { label: string }[]) => options.map(item => item.label);

describe('risk 52: the subcategory belongs to the category of the movement', () => {
  test('acceptance: with a new category, the question and the editor do not offer subcategories of others', async () => {
    const s = await setup();
    try {
      const plan = normalizeAiCommandPlan(planOf(garden, compost, movement({ categoryRef: 'cat-new' })), s.context);
      const question = buildClarificationQuestions({ ...plan, answeredFields: ['mov.notes'] }, s.context).find(item => item.field === 'subcategoryId')!;
      expect(labels(question.options)).toEqual(['Sin subcategoría']);
      expect(labels(s.field(plan, 'mov', 'subcategoryId').options)).toEqual(['Abono · se creará con este lote', 'Sin subcategoría']);
    } finally { s.native.close(); }
  });

  test('acceptance: with a saved category, the editor offers its subcategories and not the new one of another category', async () => {
    const s = await setup();
    try {
      const ofFood = { ...compost, clientRef: 'sub-food', fields: { categoryId: 'food', color: '#ffffff', name: 'Mercado' }, id: 'sub-2' };
      const plan = normalizeAiCommandPlan(planOf(garden, compost, ofFood, movement({ categoryId: 'food', subcategoryId: null })), s.context);
      expect(labels(s.field(plan, 'mov', 'subcategoryId').options)).toEqual(['Restaurante', 'Mercado · se creará con este lote', 'Sin subcategoría']);
    } finally { s.native.close(); }
  });

  test('acceptance: a typed name that exists in another category creates a new subcategory in the new category', async () => {
    const s = await setup();
    try {
      const start = normalizeAiCommandPlan({ ...planOf(garden, movement({ categoryRef: 'cat-new' })), answeredFields: ['mov.notes'] }, s.context);
      const [question] = buildClarificationQuestions(start, s.context);
      let plan = normalizeAiCommandPlan(applyClarificationAnswer(start, question!, 'Comida Perro', s.context), s.context);
      const [color] = buildClarificationQuestions(plan, s.context);
      expect(color?.field).toBe('color');
      plan = normalizeAiCommandPlan(applyClarificationAnswer(plan, color!, '__none__', s.context), s.context);
      expect(buildClarificationQuestions(plan, s.context)).toEqual([]);
      await executeAiCommandPlan(s.database, 'draft', plan);
      expect(s.rows()).toEqual([{ account: 'Banco', amount: 2005, category: 'Jardin', parent: 'Jardin', subcategory: 'Comida Perro' }]);
    } finally { s.native.close(); }
  });

  const foreign: [string, Record<string, unknown>[]][] = [
    ['a saved subcategory with a new category', [garden, movement({ categoryRef: 'cat-new', subcategoryId: 'dogfood' })]],
    ['a new subcategory of a new category with a saved category', [garden, compost, movement({ categoryId: 'food', subcategoryRef: 'sub-new' })]],
    ['a new subcategory without a category', [garden, compost, movement({ categoryId: null, subcategoryRef: 'sub-new' })]],
  ];
  test.each([...foreign,
    ['a subcategory named by Gemini with a new category', [garden, movement({ categoryRef: 'cat-new', subcategoryName: 'Comida Perro' })]],
  ] as typeof foreign)('acceptance: a new movement with %s asks for the subcategory', async (_label, actions) => {
    const s = await setup();
    try {
      const start = planOf(...actions);
      const plan = normalizeAiCommandPlan({ ...start, answeredFields: [...start.answeredFields, 'mov.categoryId'] }, s.context);
      expect(buildClarificationQuestions(plan, s.context).map(item => item.id)).toEqual(['mov.subcategoryId']);
      const answered = applyClarificationAnswer(plan, buildClarificationQuestions(plan, s.context)[0]!, '__none__', s.context);
      await executeAiCommandPlan(s.database, 'draft', normalizeAiCommandPlan(answered, s.context));
      expect(s.rows()).toMatchObject([{ amount: 2005, subcategory: null }]);
    } finally { s.native.close(); }
  });

  // The last defense: the executor gets the plan without the planner's normalization.
  test.each(foreign)('acceptance: confirming rejects %s and writes nothing', async (_label, actions) => {
    const s = await setup();
    try {
      const before = s.state();
      await expect(executeAiCommandPlan(s.database, 'draft', planOf(...actions))).rejects.toThrow(REJECTED);
      expect(s.state()).toEqual(before);
    } finally { s.native.close(); }
  });

  test('acceptance: a transfer with a linked subcategory is saved without it, never blocked', async () => {
    const s = await setup();
    try {
      const plan = normalizeAiCommandPlan(planOf(garden, compost, movement({
        subcategoryRef: 'sub-new', targetAccountId: 'target', transactionType: 'internalTransfer', transferTaxCharged: false })), s.context);
      expect(buildClarificationQuestions(plan, s.context)).toEqual([]);
      await executeAiCommandPlan(s.database, 'draft', plan);
      expect(s.rows()).toMatchObject([{ amount: 2005, category: null, subcategory: null }, { amount: 2005, category: null, subcategory: null }]);
      expect((await s.snapshot()).balances).toMatchObject({ bank: 997995, target: 2005 });
    } finally { s.native.close(); }
  });

  test('while the category is undecided, the linked new subcategory is kept', async () => {
    const s = await setup();
    try {
      const plan = normalizeAiCommandPlan(planOf(garden, compost, movement({ subcategoryRef: 'sub-new' })), s.context);
      expect(buildClarificationQuestions(plan, s.context).map(item => item.id)).toEqual(['mov.categoryId']);
      expect(plan.actions.at(-1)!.fields).toMatchObject({ subcategoryRef: 'sub-new' });
    } finally { s.native.close(); }
  });

  test('acceptance: an expense with a typed subcategory corrected to a transfer drops that record in one pass', async () => {
    const s = await setup();
    try {
      const typed = { ...compost, clientRef: 'mov-subcategory-ref', fields: { categoryId: 'food', name: 'Mercado' }, id: 'mov-create-subcategory' };
      const plan = normalizeAiCommandPlan(planOf(typed, movement({
        subcategoryRef: 'mov-subcategory-ref', targetAccountId: 'target', transactionType: 'internalTransfer', transferTaxCharged: false })), s.context);
      expect(plan.actions.map(item => item.id)).toEqual(['mov']);
      expect(normalizeAiCommandPlan(plan, s.context)).toEqual(plan);
    } finally { s.native.close(); }
  });

  test('acceptance: a subscription with a new category offers no foreign subcategory and accepts a repeated name', async () => {
    const s = await setup();
    try {
      const start = normalizeAiCommandPlan({ ...planOf(garden, { entity: 'subscription', id: 'sus', operation: 'create', fields: {
        accountId: 'bank', amount: 9000, anchorDate: '2026-10-31', billingDay: 31, categoryRef: 'cat-new', merchantName: 'Vivero', name: 'Vivero', periodicity: 'monthly', remindersEnabled: false,
      } }), answeredFields: [] }, s.context);
      const [question] = buildClarificationQuestions(start, s.context);
      expect([question?.id, labels(question!.options)]).toEqual(['sus.subcategoryId', ['Sin subcategoría']]);
      let plan = normalizeAiCommandPlan(applyClarificationAnswer(start, question!, 'Comida Perro', s.context), s.context);
      expect(plan.actions.find(item => item.id === 'sus')!.fields).toMatchObject({ categoryRef: 'cat-new', subcategoryRef: 'sus-subcategory-ref' });
      const [color] = buildClarificationQuestions(plan, s.context);
      expect(color?.field).toBe('color');
      plan = normalizeAiCommandPlan(applyClarificationAnswer(plan, color!, '__none__', s.context), s.context);
      await executeAiCommandPlan(s.database, 'draft', plan);
      expect(s.native.prepare(`SELECT u.name, c.name AS category, b.name AS subcategory, p.name AS parent FROM recurring_subscriptions u
        JOIN categories c ON c.id = u.category_id JOIN subcategories b ON b.id = u.subcategory_id JOIN categories p ON p.id = b.category_id`).all())
        .toEqual([{ category: 'Jardin', name: 'Vivero', parent: 'Jardin', subcategory: 'Comida Perro' }]);
    } finally { s.native.close(); }
  });

  test('acceptance: moving the linked new subcategory to another category asks for the subcategory again', async () => {
    const s = await setup();
    try {
      const plan = s.edit(planOf(garden, compost, movement({ categoryRef: 'cat-new', subcategoryRef: 'sub-new' })), 'sub', 'categoryId', 'pets');
      expect(buildClarificationQuestions(plan, s.context).map(item => item.id)).toEqual(['mov.subcategoryId']);
      await executeAiCommandPlan(s.database, 'draft', s.edit(plan, 'mov', 'subcategoryId', '__none__'));
      expect(s.rows()).toEqual([{ account: 'Banco', amount: 2005, category: 'Jardin', parent: null, subcategory: null }]);
    } finally { s.native.close(); }
  });

  test('a saved movement: a wrong new pair is rejected; an old wrong pair that the edit does not touch is kept', async () => {
    const s = await setup();
    try {
      const { transaction } = await s.save({ amount: 1000, categoryId: 'food', merchantName: 'Previo', subcategoryId: 'dogfood' });
      s.context.transactions.push(transaction);
      const update = { operation: 'update', targetId: transaction.id };
      const before = s.state();
      const wrong = normalizeAiCommandPlan(planOf(garden, movement({ categoryRef: 'cat-new', subcategoryId: 'dogfood' }, update)), s.context);
      const shown = s.field(wrong, 'mov', 'subcategoryId');
      expect(shown.options.find(item => item.value === shown.value)?.label).toBe('Comida Perro');
      const linked = s.field(normalizeAiCommandPlan(planOf(garden, compost, movement({ categoryId: 'food', subcategoryRef: 'sub-new' }, update)), s.context), 'mov', 'subcategoryId');
      expect(linked.options.find(item => item.value === linked.value)?.label).toBe('Abono · se creará con este lote');
      await expect(executeAiCommandPlan(s.database, 'draft-1', wrong)).rejects.toThrow(REJECTED);
      expect(s.state()).toEqual(before);
      const amountOnly = normalizeAiCommandPlan(planOf({ ...movement({}, update), fields: { amount: 2005 } }), s.context);
      await executeAiCommandPlan(s.database, 'draft-2', amountOnly);
      expect(s.rows()).toEqual([{ account: 'Banco', amount: 2005, category: 'Alimentación', parent: 'Mascotas', subcategory: 'Comida Perro' }]);
    } finally { s.native.close(); }
  });

  test('a saved movement: a new subcategory of its own category is offered and saved', async () => {
    const s = await setup();
    try {
      const { transaction } = await s.save({ amount: 1000, categoryId: 'food', merchantName: 'Previo' });
      s.context.transactions.push(transaction);
      const ofFood = { ...compost, fields: { categoryId: 'food', color: '#ffffff', name: 'Mercado' } };
      const start = planOf(ofFood, { ...movement({}, { operation: 'update', targetId: transaction.id }), fields: { amount: 2005 } });
      expect(labels(s.field(start, 'mov', 'subcategoryId').options)).toEqual(['Restaurante', 'Mercado · se creará con este lote', 'Sin subcategoría']);
      await executeAiCommandPlan(s.database, 'draft', s.edit(start, 'mov', 'subcategoryId', '__ref__sub-new'));
      expect(s.rows()).toEqual([{ account: 'Banco', amount: 2005, category: 'Alimentación', parent: 'Alimentación', subcategory: 'Mercado' }]);
    } finally { s.native.close(); }
  });
});

describe('risk 53: a saved subcategory in use stays in its category', () => {
  const change = (fields: Record<string, unknown>) => ({ entity: 'subcategory', fields, id: 'edit', operation: 'update', targetId: 'dogfood' });
  const MOVE_REJECTED = 'No se puede mover «Comida Perro» a otra categoría: ya la usan movimientos o suscripciones.';
  type Setup = Awaited<ReturnType<typeof setup>>;
  const saveMovement = (s: Setup) => s.save({ amount: 1000, categoryId: 'pets', merchantName: 'Previo', subcategoryId: 'dogfood' });
  const parentOf = (s: Setup) => s.native.prepare("SELECT category_id AS parent, name FROM subcategories WHERE id = 'dogfood'").all();
  const subscription = { entity: 'subscription', id: 'sus', operation: 'create', fields: {
    accountId: 'bank', amount: 9000, anchorDate: '2026-10-31', billingDay: 31, categoryId: 'pets', merchantName: 'Tienda', name: 'Tienda', periodicity: 'monthly', remindersEnabled: false, subcategoryId: 'dogfood',
  } };

  test.each<[string, (s: Setup) => Promise<unknown>]>([
    ['a movement', saveMovement],
    ['a subscription', s => executeAiCommandPlan(s.database, 'before', planOf(subscription))],
  ])('acceptance: moving one used by %s is rejected and the whole plan writes nothing', async (_label, occupy) => {
    const s = await setup();
    try {
      await occupy(s);
      const before = s.state();
      const plan = normalizeAiCommandPlan(planOf(garden, change({ categoryId: 'food' })), s.context);
      await expect(executeAiCommandPlan(s.database, 'draft', plan)).rejects.toThrow(MOVE_REJECTED);
      expect(s.state()).toEqual(before);
    } finally { s.native.close(); }
  });

  test('acceptance: a movement created earlier in the same plan counts too', async () => {
    const s = await setup();
    try {
      const before = s.state();
      const plan = normalizeAiCommandPlan(planOf(movement({ categoryId: 'pets', subcategoryId: 'dogfood' }), change({ categoryId: 'food' })), s.context);
      await expect(executeAiCommandPlan(s.database, 'draft', plan)).rejects.toThrow(MOVE_REJECTED);
      expect(s.state()).toEqual(before);
    } finally { s.native.close(); }
  });

  test.each([
    ['a movement', movement({ categoryId: 'pets', subcategoryId: 'dogfood' }), REJECTED],
    ['a subscription', subscription, 'Subcategoría incompatible.'],
  ])('moving it and then using it with its old category in %s is rejected without writes', async (_label, later, message) => {
    const s = await setup();
    try {
      const before = s.state();
      await expect(executeAiCommandPlan(s.database, 'draft', planOf(change({ categoryId: 'food' }), later))).rejects.toThrow(message);
      expect(s.state()).toEqual(before);
    } finally { s.native.close(); }
  });

  test('one in use can still be renamed, also when the plan repeats its category', async () => {
    const s = await setup();
    try {
      await saveMovement(s);
      await executeAiCommandPlan(s.database, 'draft-1', normalizeAiCommandPlan(planOf(change({ name: 'Concentrado' })), s.context));
      await executeAiCommandPlan(s.database, 'draft-2', normalizeAiCommandPlan(planOf(change({ categoryId: 'pets', name: 'Croquetas' })), s.context));
      expect(parentOf(s)).toEqual([{ name: 'Croquetas', parent: 'pets' }]);
      expect(s.rows()).toMatchObject([{ category: 'Mascotas', parent: 'Mascotas', subcategory: 'Croquetas' }]);
    } finally { s.native.close(); }
  });

  test('one that nothing uses can be moved', async () => {
    const s = await setup();
    try {
      await s.save({ amount: 1000, categoryId: 'food', merchantName: 'Otro', subcategoryId: 'rest' });
      await executeAiCommandPlan(s.database, 'draft', normalizeAiCommandPlan(planOf(change({ categoryId: 'food' })), s.context));
      expect(parentOf(s)).toEqual([{ name: 'Comida Perro', parent: 'food' }]);
    } finally { s.native.close(); }
  });
});

describe('risk 49: the review editor on the real screen', () => {
  async function open() {
    const s = await setup();
    const at = FINANCIAL_TEST_DATE.toISOString();
    const repository = createSqliteAiDraftRepository(s.database);
    const plan = planOf(account, garden, compost, movement({ accountId: undefined, accountRef: 'acc-new', categoryRef: 'cat-new', subcategoryRef: 'sub-new' }));
    const draft: AiCommandDraft = { clarificationHistory: [], createdAt: at, id: 'draft', messages: [], phase: 'review', plan, rawInput: 'gasto de 2.005 en cuenta nueva con saldo 100.000', updatedAt: at };
    await repository.saveActiveDraft(draft);
    let view!: ReactTestRenderer;
    await act(async () => {
      view = create(<AiAssistantScreen accessLocked={false} activeTheme="dark" aiEnabled={false} database={s.database}
        onAiConsentChange={jest.fn(async () => undefined)} onBack={jest.fn()} onCommitted={jest.fn()} />);
    });
    // The movement is the last action, so its fields are the last ones with each label.
    const press = async (label: string) => {
      let node: ReactTestInstance | null = view.root.findAll(item => item.type === Text && [item.props.children].flat().join('') === label).at(-1)!;
      while (node && !node.props.onPress) node = node.parent;
      await act(async () => { await node!.props.onPress(); });
    };
    const input = () => view.root.findAllByType(Modal).flatMap(modal => modal.findAllByType(TextInput)).at(-1)!;
    const stored = async () => (await repository.loadActiveDraft())!.plan;
    return { ...s, close: async () => { await act(async () => view.unmount()); s.native.close(); }, input, press, stored, view };
  }

  test.each(['Cuenta origen', 'Categoría', 'Subcategoría'])('acceptance: «%s» shows no internal ID, and saving it unchanged keeps the link', async label => {
    const s = await open();
    try {
      const before = await s.stored();
      await s.press(label);
      expect(s.input().props.value).toBe('');
      expect(s.view.root.findAllByType(Text).filter(item => [item.props.children].flat().join('').includes('__ref__'))).toEqual([]);
      await s.press('Guardar');
      expect(await s.stored()).toEqual(before);
      await s.press('Confirmar todo');
      expect(s.rows()).toEqual([{ account: 'Cuenta Semilla', amount: 2005, category: 'Jardin', parent: 'Jardin', subcategory: 'Abono' }]);
    } finally { await s.close(); }
  });

  test('a typed name still replaces the link', async () => {
    const s = await open();
    try {
      await s.press('Categoría');
      await act(async () => { s.input().props.onChangeText('Mascotas'); });
      expect(s.input().props.value).toBe('Mascotas');
      await s.press('Guardar');
      const { fields } = (await s.stored()).actions.at(-1)! as unknown as { fields: Record<string, unknown> };
      expect([fields.categoryId, fields.categoryRef, fields.subcategoryRef]).toEqual(['pets', undefined, undefined]);
    } finally { await s.close(); }
  });
});
