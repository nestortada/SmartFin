// Phase 3, D-G7 items 7(a), 7(c) and 7(d), plus leaving «Hablar con IA» while dictating (owner, 2026-12-22).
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
import { Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from '../helpers/financialIntegrityFixture';
import { installFakeSecretsModule } from '../helpers/fakeSecretsModule';
import { manageSQLiteDatabase } from '../../src/database/managedSQLite';
import type { Account } from '../../src/modules/accounts';
import {
  SYSTEM_ACCOUNT_BALANCE_MESSAGE, UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID as UNCLASSIFIED,
} from '../../src/modules/accounts/useCases/systemAccounts';
import { createSqliteAiDraftRepository } from '../../src/modules/transactions/repositories/sqliteAiDraftRepository';
import type { AiCommandDraft, AiCommandPlan } from '../../src/modules/transactions/types';
import { AiAssistantScreen } from '../../src/modules/transactions/ui/AiAssistantScreen';
import {
  applyClarificationAnswer, buildClarificationQuestions, normalizeAiCommandPlan,
} from '../../src/modules/transactions/useCases/aiCommandPlanner';
import { executeAiCommandPlan } from '../../src/modules/transactions/useCases/executeAiCommandPlan';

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

  test.failing.each([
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

  test.failing.each(['update', 'delete'])('acceptance: %s asks, offers only the active debit account, and the answer resolves it', operation => {
    const context = contextWith(account('loan', 'banco', 'loan'));
    const plan = normalizeAiCommandPlan(planOf({ entity: 'debitAccount', operation, targetName: 'Banco', fields: {} }), context);
    expect(plan.actions[0]!.targetId).toBeUndefined();
    const question = questionOf(plan, context)!;
    expect(question.options.map(option => option.value)).toEqual(['bank']);
    const answered = normalizeAiCommandPlan(applyClarificationAnswer(plan, question, 'bank', context), context);
    expect(answered.actions[0]!.targetId).toBe('bank');
    expect(questionOf(answered, context)).toBeUndefined();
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

const draftWithQuestions: AiCommandDraft = {
  id: 'local', rawInput: 'Netflix', phase: 'clarifying', messages: [], clarificationHistory: [],
  createdAt: FINANCIAL_TEST_DATE.toISOString(), updatedAt: FINANCIAL_TEST_DATE.toISOString(),
  plan: planOf({ entity: 'subscription', operation: 'create', fields: { name: 'Netflix' } }),
};
async function openScreen(aiEnabled: boolean, draft?: AiCommandDraft) {
  const f = await financialIntegrityFixture({ managed: true });
  if (draft) await createSqliteAiDraftRepository(f.database).saveActiveDraft(draft);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<AiAssistantScreen activeTheme="dark" aiEnabled={aiEnabled} database={f.database}
      onAiConsentChange={jest.fn(async () => undefined)} onBack={jest.fn()} onCommitted={jest.fn()} />);
  });
  return { f, view };
}
const textNodes = (view: ReactTestRenderer, label: string) =>
  view.root.findAll(item => item.type === Text && [item.props.children].flat().join('') === label);
const microphone = (view: ReactTestRenderer) => view.root.findByProps({ accessibilityLabel: 'Iniciar dictado' });

describe('7(c) a draft can be cancelled while it still has questions', () => {
  test.failing.each([true, false])('acceptance: with the assistant enabled = %s, one button discards it with no network', async aiEnabled => {
    const { f, view } = await openScreen(aiEnabled, draftWithQuestions);
    try {
      expect(textNodes(view, 'Confirmar todo')).toHaveLength(0);
      const [label, ...others] = textNodes(view, 'Cancelar borrador');
      expect(others).toHaveLength(0);
      let node: ReactTestInstance | null = label!;
      while (node && !node.props.onPress) node = node.parent;
      await act(async () => { await node!.props.onPress(); });
      expect(await createSqliteAiDraftRepository(f.database).loadActiveDraft()).toBeUndefined();
      expect(textNodes(view, 'Cancelar borrador')).toHaveLength(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });
});

describe('leaving «Hablar con IA» ends the dictation', () => {
  test.failing('acceptance: leaving while dictating aborts the recognizer', async () => {
    const { f, view } = await openScreen(true);
    try {
      await act(async () => { await microphone(view).props.onPress(); });
      expect(speech.start).toHaveBeenCalledTimes(1);
      expect(speech.abort).not.toHaveBeenCalled();
      await act(async () => view.unmount());
      expect(speech.abort).toHaveBeenCalledTimes(1);
    } finally { f.native.close(); }
  });

  test.failing('acceptance: leaving while the permission dialog is open keeps dictation from starting', async () => {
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
