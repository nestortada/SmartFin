// Phase 3, D-G7 items 7(a), 7(c) and 7(d), plus leaving «Hablar con IA» while dictating (owner, 2026-12-22).
// Acceptance tests promoted from __tests__/reproductions/aiPlannerDG7.repro.tsx; the others pin what already held.
// Risks 31 (notes and installments of an AI edit) and 36 (record named by the review) of docs/cierre-fase3.md are pinned here too.
// Real SQLite in Node with synthetic data; mocked native recognizer (never a device) and no network.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('rn-speech-recognition', () => ({
  RNSpeechRecognitionModule: {
    abort: jest.fn(),
    isRecognitionAvailable: jest.fn(() => true),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    start: jest.fn(),
    stop: jest.fn(),
  },
  useSpeechRecognitionEvent: jest.fn(),
}));
import React from 'react';
import { AppState, ScrollView, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { installFakeSecretsModule } from './helpers/fakeSecretsModule';
import { manageSQLiteDatabase } from '../src/database/managedSQLite';
import type { Account } from '../src/modules/accounts';
import {
  SYSTEM_ACCOUNT_BALANCE_MESSAGE, UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID as UNCLASSIFIED,
} from '../src/modules/accounts/useCases/systemAccounts';
import { AI_DISCLOSURE_VERSION, createSqliteAiConsentRepository } from '../src/modules/settings';
import { createSqliteAiDraftRepository } from '../src/modules/transactions/repositories/sqliteAiDraftRepository';
import type { Category, Subcategory } from '../src/modules/categories';
import type { AiCommandDraft, AiCommandPlan, Transaction } from '../src/modules/transactions/types';
import { AiAssistantScreen } from '../src/modules/transactions/ui/AiAssistantScreen';
import {
  applyClarificationAnswer, buildClarificationQuestions, describeAiAction, normalizeAiCommandPlan,
} from '../src/modules/transactions/useCases/aiCommandPlanner';
import { buildGeminiRevisionPrompt, GEMINI_QUOTA_MESSAGE } from '../src/services/geminiCommandService';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';

jest.setTimeout(30000);

const { RNSpeechRecognitionModule: speech } = jest.requireMock('rn-speech-recognition') as {
  RNSpeechRecognitionModule: Record<'abort' | 'requestPermissionsAsync' | 'start', jest.Mock> };
const realFetch = globalThis.fetch;
let fetchSpy: jest.Mock;
let secrets: ReturnType<typeof installFakeSecretsModule>;
beforeEach(() => {
  secrets = installFakeSecretsModule('test-key');
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
  speech.abort.mockClear();
  speech.start.mockClear();
  fetchSpy = jest.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; secrets.uninstall(); jest.useRealTimers(); });

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
type Row = Record<string, unknown>;
const planOf = (action: Row): AiCommandPlan =>
  ({ version: 1, answeredFields: [], summary: 'IA sintética', actions: [{ id: 'action', ...action }] }) as unknown as AiCommandPlan;
function tables(f: Fixture): Record<string, Row[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all() as Row[]]));
}

describe('7(a) an AI edit of a credit purchase on «Tarjeta por clasificar» keeps it a credit purchase', () => {
  async function withPurchase() {
    const f = await financialIntegrityFixture();
    const { transaction } = await f.save({ accountId: undefined, merchantName: 'Compra sin tarjeta', operationType: 'Crédito',
      amount: 60000, creditCardHint: 'Tarjeta Sintética', installmentCountInput: '3' });
    const edit = (fields: Row) => executeAiCommandPlan(manageSQLiteDatabase(f.database), 'draft-dg7',
      planOf({ entity: 'transaction', operation: 'update', targetId: transaction.id, fields }));
    const stored = () => f.native.prepare('SELECT * FROM transactions WHERE id = ?').all(transaction.id)[0] as Row;
    return { f, edit, stored };
  }

  test.each([
    ['its description', { description: 'Compra renombrada' }, 60000],
    ['its amount', { amount: 90000 }, 90000],
  ])('acceptance: editing %s keeps the account, the credit method, the card hint, the installments and every balance', async (_label, fields, amount) => {
    const { f, edit, stored } = await withPurchase();
    try {
      const before = { accounts: tables(f).accounts, row: stored(), summary: await f.snapshot() };
      expect(before.row).toMatchObject({ account_id: UNCLASSIFIED, payment_method: 'credit', credit_card_hint: 'Tarjeta Sintética' });
      await edit(fields);
      expect(stored()).toMatchObject({ account_id: UNCLASSIFIED, amount, payment_method: 'credit', credit_card_hint: 'Tarjeta Sintética',
        date: before.row.date, type: 'expense' });
      expect(f.native.prepare('SELECT account_id, installment_count, total_amount FROM installment_purchases').all())
        .toEqual([{ account_id: UNCLASSIFIED, installment_count: 3, total_amount: amount }]);
      // Only the month's expense follows a changed amount: no account row, debt or wealth moves.
      expect(tables(f).accounts).toEqual(before.accounts);
      const delta = amount - 60000;
      expect(await f.snapshot()).toEqual({ ...before.summary, expense: before.summary.expense + delta, savings: before.summary.savings - delta });
    } finally { f.native.close(); }
  });

  test('acceptance: an edit that would classify it into a real card is rejected with zero writes, so no debt appears', async () => {
    const { f, edit } = await withPurchase();
    try {
      f.native.exec("UPDATE accounts SET name = 'Tarjeta Sintética' WHERE id = 'card'");
      const before = tables(f);
      await expect(edit({ description: 'Compra renombrada' })).rejects.toThrow('Esta compra coincide con la tarjeta «Tarjeta Sintética»');
      expect(tables(f)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('choosing the real card explicitly still moves the purchase, its debt and its installments', async () => {
    const { f, edit, stored } = await withPurchase();
    try {
      await edit({ accountId: 'card' });
      expect(stored()).toMatchObject({ account_id: 'card', payment_method: 'credit' });
      expect((await f.snapshot()).debt).toBe(60000);
      expect(f.native.prepare('SELECT account_id, installment_count FROM installment_purchases').all()).toEqual([{ account_id: 'card', installment_count: 3 }]);
    } finally { f.native.close(); }
  });

  test('acceptance: a credit purchase on a real card cannot be sent back to the unclassified account', async () => {
    const { f, edit } = await withPurchase();
    try {
      await edit({ accountId: 'card' });
      const id = (f.native.prepare('SELECT id FROM transactions').all()[0] as Row).id;
      const before = tables(f);
      await expect(executeAiCommandPlan(manageSQLiteDatabase(f.database), 'draft-back', planOf({ entity: 'transaction', operation: 'update',
        targetId: id, fields: { accountId: UNCLASSIFIED } }))).rejects.toThrow(SYSTEM_ACCOUNT_BALANCE_MESSAGE);
      expect(tables(f)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('turning it into an income is still rejected with zero writes', async () => {
    const { f, edit } = await withPurchase();
    try {
      const before = tables(f);
      await expect(edit({ transactionType: 'income' })).rejects.toThrow(SYSTEM_ACCOUNT_BALANCE_MESSAGE);
      expect(tables(f)).toEqual(before);
    } finally { f.native.close(); }
  });

  test('a legacy debit expense on that account stays debit', async () => {
    const { f, edit, stored } = await withPurchase();
    try {
      // Possible before 2.2 only, so it is seeded with SQL.
      f.native.exec("DELETE FROM installment_purchases; UPDATE transactions SET payment_method = 'debit', credit_card_hint = NULL");
      const accounts = tables(f).accounts;
      await edit({ description: 'Gasto renombrado' });
      expect(stored()).toMatchObject({ account_id: UNCLASSIFIED, merchant_name: 'Gasto renombrado', payment_method: 'debit' });
      expect(tables(f).accounts).toEqual(accounts);
    } finally { f.native.close(); }
  });
});

describe('7(d) a debit account that shares its name with an active loan is asked about', () => {
  const account = (id: string, name: string, type: Account['type'], status: Account['status'] = 'active') => ({
    id, name, type, status, currency: 'COP', balance: { amount: 0, currency: 'COP' }, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  }) as Account;
  const contextWith = (loan: Account) => ({ categories: [], subcategories: [], transactions: [],
    accounts: [account('bank', 'Banco', 'bankAccount'), account('old', 'Banco viejo', 'bankAccount', 'closed'), loan] });
  const questionOf = (plan: AiCommandPlan, context: ReturnType<typeof contextWith>) =>
    buildClarificationQuestions(plan, context).find(item => item.field === 'targetId');

  test.each(['update', 'delete'])('acceptance: %s asks, offers only the active debit account, and the answer resolves it', operation => {
    const context = contextWith(account('loan', 'banco', 'loan'));
    const plan = normalizeAiCommandPlan(planOf({ entity: 'debitAccount', operation, targetName: 'Banco', fields: {} }), context);
    expect(plan.actions[0]!.targetId).toBeUndefined();
    const question = questionOf(plan, context)!;
    expect(question.options.map(option => option.value)).toEqual(['bank']);
    const answered = normalizeAiCommandPlan(applyClarificationAnswer(plan, question, 'bank', context), context);
    expect(answered.actions[0]!.targetId).toBe('bank');
    expect(questionOf(answered, context)).toBeUndefined();
  });

  test('acceptance: an ID proposed by the model asks too', () => {
    const context = contextWith(account('loan', 'Banco', 'loan'));
    const plan = normalizeAiCommandPlan(planOf({ entity: 'debitAccount', operation: 'delete', targetId: 'bank', targetName: 'Banco', fields: {} }), context);
    expect(questionOf(plan, context)).toBeDefined();
  });

  test.each([['Banco', 'bank'], ['Ahorros', 'savings']])('acceptance: the written answer «%s» resolves to that account', (written, expected) => {
    const context = contextWith(account('loan', 'Banco', 'loan'));
    context.accounts.push(account('savings', 'Ahorros', 'savingsAccount'));
    const plan = normalizeAiCommandPlan(planOf({ entity: 'debitAccount', operation: 'delete', targetName: 'Banco', fields: {} }), context);
    const answered = normalizeAiCommandPlan(applyClarificationAnswer(plan, questionOf(plan, context)!, written, context), context);
    expect(answered.actions[0]!.targetId).toBe(expected);
    expect(questionOf(answered, context)).toBeUndefined();
  });

  test.each([
    ['delete', {}], ['delete', { name: 'Nómina' }], ['update', { name: 'Nómina' }],
  ])('acceptance: the review of a %s with fields %j names the account that was tapped, not the one the model proposed', (operation, fields) => {
    const context = contextWith(account('loan', 'Banco', 'loan'));
    context.accounts.push(account('savings', 'Ahorros', 'savingsAccount'));
    const plan = normalizeAiCommandPlan(planOf({ entity: 'debitAccount', operation, targetName: 'Banco', fields }), context);
    const answered = normalizeAiCommandPlan(applyClarificationAnswer(plan, questionOf(plan, context)!, 'savings', context), context);
    expect(answered.actions[0]!.targetId).toBe('savings');
    expect(describeAiAction(answered.actions[0]!, context)).toContain('Ahorros');
    expect(describeAiAction(answered.actions[0]!, context)).not.toContain('Banco');
  });

  test.each([
    ['a closed loan with that name', account('loan', 'Banco', 'loan', 'closed')],
    ['a loan with another name', account('loan', 'Libranza', 'loan')],
  ])('%s does not add a question', (_label, loan) => {
    const context = contextWith(loan);
    const plan = normalizeAiCommandPlan(planOf({ entity: 'debitAccount', operation: 'delete', targetName: 'Banco', fields: {} }), context);
    expect(plan.actions[0]!.targetId).toBe('bank');
    expect(questionOf(plan, context)).toBeUndefined();
  });
});

describe('risk 36: the review names the record that will change, and the plan never carries it', () => {
  const account = (id: string, name: string) => ({ id, name, type: 'savingsAccount', status: 'active', currency: 'COP',
    balance: { amount: 0, currency: 'COP' }, createdAt: '2026-01-01', updatedAt: '2026-01-01' }) as Account;
  const movement = { id: 'tx', accountId: 'a', amount: 87654, currency: 'COP', type: 'expense', direction: 'outflow', status: 'posted',
    description: 'Farmacia sintética', date: '2026-10-05', createdAt: '2026-10-05', updatedAt: '2026-10-05' } as unknown as Transaction;
  // The target comes after the 20 movements a question offers.
  const older = Array.from({ length: 25 }, (_, index) => ({ ...movement, id: `other-${index}`, description: `Otro ${index}` }));
  const context = { accounts: [account('a', 'Ahorros'), account('n', 'Nómina'), { ...account('c', 'Visa sintética'), type: 'creditCard' } as Account],
    transactions: [...older, movement],
    categories: [{ id: 'cat', name: 'Comida', type: 'expense' }] as Category[],
    subcategories: [{ id: 'sub', name: 'Mercado', categoryId: 'cat', isActive: true }] as Subcategory[] };

  test.each([
    ['debitAccount', 'a', 'Ahorros'], ['creditCard', 'c', 'Visa sintética'], ['transaction', 'tx', 'Farmacia sintética'], ['category', 'cat', 'Comida'], ['subcategory', 'sub', 'Mercado'],
  ])('acceptance: %s with the ID of one record and the name of another shows the one of the ID', (entity, targetId, expected) => {
    for (const operation of ['update', 'delete']) {
      const plan = normalizeAiCommandPlan(planOf({ entity, operation, targetId, targetName: 'Nómina', fields: {} }), context);
      expect(plan.actions[0]!.targetId).toBe(targetId);
      expect(describeAiAction(plan.actions[0]!, context)).toContain(expected);
      expect(describeAiAction(plan.actions[0]!, context)).not.toContain('Nómina');
    }
  });

  test('acceptance: tapping a movement leaves its text, amount and date out of what a correction sends to Gemini', () => {
    const only = { ...context, transactions: [movement] };
    const plan = normalizeAiCommandPlan(planOf({ entity: 'transaction', operation: 'delete', fields: {} }), only);
    const question = buildClarificationQuestions(plan, only).find(item => item.field === 'targetId')!;
    const answered = normalizeAiCommandPlan(applyClarificationAnswer(plan, question, 'tx', only), only);
    const answerLabel = question.options.find(item => item.value === 'tx')!.label;
    expect(answerLabel).toMatch(/Farmacia.*87.?654.*2026-10-05/);
    expect(answered.actions[0]!.targetId).toBe('tx');
    const prompt = buildGeminiRevisionPrompt({ catalog: only, correction: 'mejor otra cosa', currentPlan: answered, now: FINANCIAL_TEST_DATE,
      text: 'mejor otra cosa', timeZone: 'America/Bogota', clarificationHistory: [{ actionId: question.actionId, answerLabel, answerValue: 'tx',
        answeredAt: '2026-10-05', contextLabel: question.contextLabel, field: question.field, id: 'answer', prompt: question.prompt }] });
    expect(prompt).toContain('"targetId":"tx"');
    expect(prompt).not.toMatch(/Farmacia|87.?654/);
    expect(JSON.stringify(answered)).not.toContain('2026-10-05');
    expect(describeAiAction(answered.actions[0]!, only)).toContain('Farmacia sintética');
  });

  test('acceptance: a tapped account that disappears is asked about again, never replaced by its namesake', () => {
    const twins = { ...context, accounts: [account('x', 'Ahorros'), account('y', 'Ahorros')] };
    const plan = normalizeAiCommandPlan(planOf({ entity: 'debitAccount', operation: 'delete', targetName: 'Ahorros', fields: {} }), twins);
    const question = buildClarificationQuestions(plan, twins).find(item => item.field === 'targetId')!;
    const answered = applyClarificationAnswer(plan, question, 'x', twins);
    const later = { ...twins, accounts: [account('y', 'Ahorros')] };
    const reopened = normalizeAiCommandPlan(answered, later);
    expect(reopened.actions[0]!.targetId).not.toBe('y');
    expect(buildClarificationQuestions(reopened, later).some(item => item.field === 'targetId')).toBe(true);
  });
});

describe('risk 31: an AI edit neither repeats the notes nor brings installments back', () => {
  async function withPurchase(input: Row = {}) {
    const f = await financialIntegrityFixture();
    const { transaction } = await f.save({ accountId: 'card', merchantName: 'Compra', operationType: 'Crédito', amount: 60000,
      installmentCountInput: '3', notes: 'Regalo', ...input });
    let draft = 0;
    const edit = (fields: Row) => executeAiCommandPlan(manageSQLiteDatabase(f.database), `draft-notes-${draft++}`,
      planOf({ entity: 'transaction', operation: 'update', targetId: transaction.id, fields }));
    const notes = () => (f.native.prepare('SELECT notes FROM transactions WHERE id = ?').all(transaction.id)[0] as Row).notes;
    const plans = () => f.native.prepare('SELECT installment_count, total_amount FROM installment_purchases').all();
    return { f, edit, notes, plans };
  }

  test('acceptance: repeated edits keep the notes, the plan and every balance', async () => {
    const { f, edit, notes, plans } = await withPurchase();
    try {
      const before = { plans: plans(), summary: await f.snapshot() };
      expect(notes()).toBe('Crédito • Regalo | Cuotas: 3');
      await edit({ description: 'Uno' });
      await edit({ description: 'Dos' });
      expect(notes()).toBe('Crédito • Regalo | Cuotas: 3');
      expect(plans()).toEqual(before.plans);
      expect(await f.snapshot()).toEqual(before.summary);
    } finally { f.native.close(); }
  });

  test('acceptance: from 3 installments to 1, a later edit does not recreate the plan', async () => {
    const { f, edit, notes, plans } = await withPurchase();
    try {
      const debt = (await f.snapshot()).debt;
      await edit({ installmentCount: 1 });
      expect(plans()).toEqual([]);
      expect(notes()).toBe('Crédito • Regalo');
      await edit({ description: 'Compra renombrada' });
      expect(plans()).toEqual([]);
      expect(notes()).toBe('Crédito • Regalo');
      expect((await f.snapshot()).debt).toBe(debt);
    } finally { f.native.close(); }
  });

  test('acceptance: notes that earlier versions repeated do not recreate a plan, and are cleaned', async () => {
    const { f, edit, notes, plans } = await withPurchase({ installmentCountInput: '1' });
    try {
      f.native.exec("UPDATE transactions SET notes = 'Crédito • Crédito • Regalo | Cuotas: 3 | Sin intereses: 2'");
      await edit({ description: 'Compra renombrada' });
      expect(plans()).toEqual([]);
      expect(notes()).toBe('Crédito • Regalo');
    } finally { f.native.close(); }
  });

  test.each([[' | Sin intereses: 1', 1], ['', 0]])('acceptance: repeated notes with a live plan keep the last terms («Cuotas: 4%s»)', async (last, interestFree) => {
    const { f, edit, notes, plans } = await withPurchase({ installmentCountInput: '4' });
    try {
      const before = plans();
      f.native.exec(`UPDATE transactions SET notes = 'Crédito • Crédito • Regalo | Cuotas: 6 | Sin intereses: 2 | Cuotas: 4${last}'`);
      await edit({ description: 'Compra renombrada' });
      expect(plans()).toEqual(before);
      expect(notes()).toBe(`Crédito • Regalo | Cuotas: 4${interestFree ? ' | Sin intereses: 1' : ''}`);
    } finally { f.native.close(); }
  });

  test('acceptance: an old purchase with no stored payment method keeps its plan and statement', async () => {
    const { f, edit, plans } = await withPurchase();
    try {
      f.native.exec('UPDATE transactions SET payment_method = NULL');
      const statements = () => f.native.prepare('SELECT total_amount FROM credit_card_statements ORDER BY id').all();
      const before = { plans: plans(), statements: statements(), summary: await f.snapshot() };
      expect(before.statements).not.toEqual([]);
      await edit({ description: 'Compra renombrada' });
      expect({ plans: plans(), statements: statements(), summary: await f.snapshot() }).toEqual(before);
    } finally { f.native.close(); }
  });

  test('acceptance: changing the installments replaces their note and keeps the interest-free ones', async () => {
    const { f, edit, notes, plans } = await withPurchase({ installmentCountInput: '6', hasInterestFreeInstallments: true, interestFreeInstallmentCountInput: '2' });
    try {
      expect(notes()).toBe('Crédito • Regalo | Cuotas: 6 | Sin intereses: 2');
      await edit({ installmentCount: 4 });
      expect(notes()).toBe('Crédito • Regalo | Cuotas: 4 | Sin intereses: 2');
      expect(plans()).toEqual([{ installment_count: 4, total_amount: 60000 }]);
      await edit({ notes: 'Cumpleaños' });
      expect(notes()).toBe('Crédito • Cumpleaños | Cuotas: 4 | Sin intereses: 2');
    } finally { f.native.close(); }
  });

  test('acceptance: repeated edits of a transfer keep its notes and both balances', async () => {
    const { f, edit, notes } = await withPurchase({ accountId: 'bank', targetAccountId: 'target', operationType: 'Débito',
      transactionType: 'internalTransfer', installmentCountInput: '1' });
    try {
      const before = await f.snapshot();
      await edit({ description: 'Uno' });
      await edit({ description: 'Dos' });
      expect(notes()).toBe('Transferencia • Regalo');
      expect(await f.snapshot()).toEqual(before);
    } finally { f.native.close(); }
  });

  test('acceptance: a debit expense does not repeat its prefix', async () => {
    const { f, edit, notes } = await withPurchase({ accountId: 'bank', operationType: 'Débito', installmentCountInput: '1' });
    try {
      await edit({ description: 'Otro' });
      expect(notes()).toBe('Débito • Regalo');
    } finally { f.native.close(); }
  });
});

const draftWithQuestions: AiCommandDraft = {
  id: 'local', rawInput: 'Netflix', phase: 'clarifying', messages: [], clarificationHistory: [],
  createdAt: FINANCIAL_TEST_DATE.toISOString(), updatedAt: FINANCIAL_TEST_DATE.toISOString(),
  plan: planOf({ entity: 'subscription', operation: 'create', fields: { name: 'Netflix' } }),
};
async function openScreen(aiEnabled: boolean, draft?: AiCommandDraft, existing?: Fixture) {
  const f = existing ?? await financialIntegrityFixture({ managed: true });
  if (draft) await createSqliteAiDraftRepository(f.database).saveActiveDraft(draft);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<AiAssistantScreen accessLocked={false} activeTheme="dark" aiEnabled={aiEnabled} database={f.database}
      onAiConsentChange={jest.fn(async () => undefined)} onBack={jest.fn()} onCommitted={jest.fn()} />);
  });
  return { f, view };
}
const textNodes = (view: ReactTestRenderer, label: string) =>
  view.root.findAll(item => item.type === Text && [item.props.children].flat().join('') === label);
const microphone = (view: ReactTestRenderer) => view.root.findByProps({ accessibilityLabel: 'Iniciar dictado' });

async function press(view: ReactTestRenderer, label: string) {
  let node: ReactTestInstance | null = textNodes(view, label)[0]!;
  while (node && !node.props.onPress) node = node.parent;
  await act(async () => { await node!.props.onPress(); });
}

describe('7(c) a draft can be cancelled while it still has questions', () => {
  test.each([true, false])('acceptance: with the assistant enabled = %s, one button discards it with no network', async aiEnabled => {
    const { f, view } = await openScreen(aiEnabled, draftWithQuestions);
    try {
      expect(textNodes(view, 'Confirmar todo')).toHaveLength(0);
      const [label, ...others] = textNodes(view, 'Cancelar borrador');
      expect(others).toHaveLength(0);
      expect(label).toBeDefined();
      await press(view, 'Cancelar borrador');
      expect(await createSqliteAiDraftRepository(f.database).loadActiveDraft()).toBeUndefined();
      expect(textNodes(view, 'Cancelar borrador')).toHaveLength(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });
});

describe('7(c) a cancelled draft stays cancelled', () => {
  const reviewPlan = { ...draftWithQuestions.plan, answeredFields: ['action.subcategoryId'], actions: [{ id: 'action', entity: 'subscription',
    operation: 'create', fields: { name: 'Netflix', merchantName: 'Netflix', amount: 44900, accountId: 'bank', categoryId: 'fun',
      subcategoryId: null, anchorDate: '2026-10-31', billingDay: 31, periodicity: 'monthly', remindersEnabled: false } }] } as unknown as AiCommandPlan;
  const openReview = async () => {
    const f = await financialIntegrityFixture({ managed: true });
    f.native.exec("INSERT INTO categories VALUES ('fun','Entretenimiento','expense','fun','#000')");
    await createSqliteAiDraftRepository(f.database).saveActiveDraft({ ...draftWithQuestions, phase: 'review', plan: reviewPlan });
    await createSqliteAiConsentRepository(f.database).saveAiConsentVersion(AI_DISCLOSURE_VERSION);
    return openScreen(true, undefined, f);
  };

  test('acceptance (risk 36): the screen names the account that will be closed, not the name the model gave', async () => {
    const f = await financialIntegrityFixture({ managed: true });
    f.native.exec("UPDATE accounts SET name = 'Ahorros sintéticos' WHERE id = 'bank'");
    await createSqliteAiDraftRepository(f.database).saveActiveDraft({ ...draftWithQuestions, phase: 'review',
      plan: planOf({ entity: 'debitAccount', operation: 'delete', targetId: 'bank', targetName: 'Nómina', fields: {} }) });
    const { view } = await openScreen(false, undefined, f);
    try {
      const shown = view.root.findAllByType(Text).map(item => [item.props.children].flat().join(''));
      expect(shown.find(text => text.startsWith('Eliminar cuenta débito'))).toMatch(/^Eliminar cuenta débito: Ahorros sintéticos/);
      expect(shown.join('\n')).not.toContain('Nómina');
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });

  test('acceptance: cancelling while Gemini revises the draft does not bring it back', async () => {
    let respond!: (value: unknown) => void;
    fetchSpy.mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }));
    const { f, view } = await openReview();
    try {
      await press(view, 'Responder/Corregir');
      await act(async () => { view.root.findByType(TextInput).props.onChangeText('cambia el nombre'); });
      await press(view, 'Enviar corrección');
      await act(async () => { await new Promise<void>(resolve => { setTimeout(resolve, 20); }); });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      await press(view, 'Cancelar borrador');
      await act(async () => {
        respond({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(reviewPlan) }] } }] }) });
        await new Promise<void>(resolve => { setTimeout(resolve, 20); });
      });
      expect(textNodes(view, 'Gemini está revisando el borrador con el contexto anterior...')).toHaveLength(0);
      expect(textNodes(view, 'Cancelar borrador')).toHaveLength(0);
      expect(f.native.prepare('SELECT id FROM ai_command_drafts').all()).toEqual([]);
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });

  test('acceptance: a failed correction scrolls to its message, which is below the review, every time', async () => {
    const { f, view } = await openReview();
    try {
      await press(view, 'Responder/Corregir');
      await act(async () => { view.root.findByType(TextInput).props.onChangeText('cambia el nombre'); });
      const scrollToEnd = jest.fn();
      view.root.findAllByType(ScrollView)[0]!.instance.scrollToEnd = scrollToEnd;
      for (const times of [1, 2]) {
        await press(view, 'Enviar corrección');
        await act(async () => { await new Promise<void>(resolve => { setTimeout(resolve, 400); }); });
        expect(textNodes(view, GEMINI_QUOTA_MESSAGE)).toHaveLength(1);
        expect(scrollToEnd).toHaveBeenCalledTimes(times);
      }
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });

  test('acceptance: a failed cancellation says so and keeps the draft', async () => {
    const { f, view } = await openReview();
    try {
      f.native.exec("CREATE TRIGGER block_delete BEFORE DELETE ON ai_command_drafts BEGIN SELECT RAISE(ABORT, 'disk'); END");
      await press(view, 'Cancelar borrador');
      expect(textNodes(view, 'No se pudo cancelar el borrador. Intenta de nuevo.')).toHaveLength(1);
      f.native.exec('DROP TRIGGER block_delete');
      await press(view, 'Cancelar borrador');
      expect(f.native.prepare('SELECT id FROM ai_command_drafts').all()).toEqual([]);
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });
});

describe('leaving «Hablar con IA» ends the dictation', () => {
  test('acceptance: leaving while dictating aborts the recognizer', async () => {
    const { f, view } = await openScreen(true);
    try {
      await act(async () => { await microphone(view).props.onPress(); });
      expect(speech.start).toHaveBeenCalledTimes(1);
      expect(speech.abort).not.toHaveBeenCalled();
      await act(async () => view.unmount());
      expect(speech.abort).toHaveBeenCalledTimes(1);
    } finally { f.native.close(); }
  });

  test('acceptance: sending the app to the background aborts the recognizer', async () => {
    // React Native's Jest setup already replaces addEventListener with a mock.
    const { calls } = (AppState.addEventListener as jest.Mock).mock;
    const previous = calls.length;
    const { f, view } = await openScreen(true);
    try {
      await act(async () => { await microphone(view).props.onPress(); });
      await act(async () => { calls.slice(previous).forEach(([, listener]) => listener('background')); });
      expect(speech.abort).toHaveBeenCalledTimes(1);
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });

  test('acceptance: leaving while the permission dialog is open keeps dictation from starting', async () => {
    let grant!: (value: { granted: boolean }) => void;
    speech.requestPermissionsAsync.mockImplementationOnce(() => new Promise(resolve => { grant = resolve; }));
    const { f, view } = await openScreen(true);
    try {
      await act(async () => { microphone(view).props.onPress(); });
      await act(async () => view.unmount());
      await act(async () => { grant({ granted: true }); });
      expect(speech.start).not.toHaveBeenCalled();
    } finally { f.native.close(); }
  });
});
