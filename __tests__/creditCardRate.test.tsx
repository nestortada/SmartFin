// Fase 4.2A2, §2.1 «Tasa por defecto (aprobado: vacía)»: no rate means no row in credit_card_profiles, and 0 is a rate.
// Real SQLite in Node, in memory, with synthetic data. The real screen is rendered; only native modules and the overview
// hook are mocked, and the hook returns what the real use case computes.
import React from 'react';
import { Alert, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';
import { financialState, requireIntegralRollback } from './helpers/financialState';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { CreditCardCarousel } from '../src/modules/creditCards/ui/components/CreditCardCarousel';
import { MinimumPaymentCard } from '../src/modules/creditCards/ui/components/CreditCardInsightCards';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { saveCreditCardWithAssociations } from '../src/modules/creditCards/useCases/creditCardManagementCommands';
import * as creditCardHooks from '../src/modules/creditCards/hooks';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import {
  applyClarificationAnswer, buildClarificationQuestions, buildEditableFields, normalizeAiCommandPlan, updateAiActionField,
} from '../src/modules/transactions/useCases/aiCommandPlanner';
import type { AiCommandPlan } from '../src/modules/transactions/types';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/modules/creditCards/hooks', () => ({ useCreditCardsOverview: jest.fn() }));

// The first render transforms the whole screen tree; a cold cache (CI) exceeds Jest's 5 s default.
jest.setTimeout(30000);
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

const RATE = 'Tasa E.A.';
const setRate = (rate: number | string) => `INSERT INTO credit_card_profiles (account_id, monthly_interest_rate, created_at, updated_at)
  VALUES ('card', ${rate}, '2026-01-01', '2026-01-01');`;
const CLEAR_RATE = "DELETE FROM credit_card_profiles WHERE account_id = 'card';";

// B2 (D-U12): the simulation needs a statement, so the debt of 500.000 comes from a purchase of the open cycle (October:
// the card has no closing day).
const PURCHASE = `INSERT INTO transactions
  (id, amount, currency, description, date, civil_date, date_precision, account_id, type, direction, status, payment_method, created_at, updated_at)
  VALUES ('purchase', 500000, 'COP', 'Compra sintética', '2026-10-10', '2026-10-10', 'date', 'card', 'expense', 'outflow', 'posted', 'credit',
    '2026-10-10', '2026-10-10');`;

const textOf = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');

async function cardScreen(sql = '') {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.exec(`UPDATE accounts SET credit_limit_amount = 3000000, debt_balance_amount = 500000 WHERE id = 'card'; ${sql}`);
  const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, FINANCIAL_TEST_DATE);
  jest.mocked(creditCardHooks.useCreditCardsOverview).mockReturnValue({ loading: false, overview });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<CreditCardsScreen activeTheme="dark" database={f.database} />);
  });
  const modal = () => view.root.findByType(CreditCardFormModal);
  const field = (label: string) => modal().findAll(node => node.type === TextInput && node.props.accessibilityLabel === label)[0]!;
  const type = async (label: string, text: string) => act(async () => field(label).props.onChangeText(text));
  await act(async () => view.root.findByType(CreditCardCarousel).props.onCardPress(overview.cards[0]!));
  return {
    ...f, view, field, type,
    simulation: () => textOf(view.root.findByType(MinimumPaymentCard)),
    pressSave: async () => act(async () => modal().props.onSave()),
    close: async () => { await act(async () => view.unmount()); f.native.close(); },
    messages: () => alert.mock.calls.map(call => call[1]),
    rates: () => f.native.prepare('SELECT monthly_interest_rate AS rate FROM credit_card_profiles').all() as Array<{ rate: number }>,
    name: () => (f.native.prepare("SELECT name FROM accounts WHERE id = 'card'").all() as Array<{ name: string }>)[0]!.name,
  };
}

test('without a rate the field is empty, the simulation has no figures and a rename stores no rate', async () => {
  const s = await cardScreen();
  try {
    expect(s.field(RATE).props.value).toBe('');
    expect(s.simulation()).toContain('Agrega la tasa de tu tarjeta para simular');
    expect(s.simulation()).not.toMatch(/\d/);
    await s.type('Nombre de la Tarjeta', 'Oro');
    await s.pressSave();
    expect(s.messages()).toEqual([]);
    expect(s.name()).toBe('Oro');
    expect(s.rates()).toEqual([]);
  } finally { await s.close(); }
});

test('with a stored rate the field shows it and the simulation keeps its figures', async () => {
  const s = await cardScreen(setRate(0.028) + PURCHASE);
  try {
    expect(s.field(RATE).props.value).toBe('39,29');
    // Independent figures: 500.000 at 2,8 % monthly with a fixed payment of 50.000, month by month, in whole pesos.
    let balance = 500000; let months = 0; let interest = 0;
    while (balance > 0) { const charge = balance * 0.028; interest += charge; balance = balance + charge - 50000; months++; }
    expect(months).toBe(12);
    expect(s.simulation()).toMatch(/minimo \(\$\s50\.000\).*12 meses/);
    expect(s.simulation()).toContain(new Intl.NumberFormat('es-CO').format(Math.round(interest)));
    await s.type('Nombre de la Tarjeta', 'Oro');
    await s.pressSave();
    expect(s.messages()).toEqual([]);
    expect(s.rates()).toHaveLength(1);
    // Characterization of a known defect (docs/fase-4/PLAN.md §7.C): the rate is rewritten from its two-decimal text.
    expect(s.rates()[0]!.rate).toBeCloseTo(0.028, 5);
  } finally { await s.close(); }
});

test('a stored rate of 0 is shown as 0, simulated without interest and kept by a rename', async () => {
  const s = await cardScreen(setRate(0) + PURCHASE);
  try {
    expect(s.field(RATE).props.value).toBe('0');
    expect(s.simulation()).toMatch(/10 meses.*\$\s0 adicionales/);
    await s.type('Nombre de la Tarjeta', 'Oro');
    await s.pressSave();
    expect(s.messages()).toEqual([]);
    expect(s.rates()).toEqual([{ rate: 0 }]);
  } finally { await s.close(); }
});

test.each([['a rate', 0.028], ['a rate of 0', 0]])('emptying the field of a card with %s deletes its row', async (_, rate) => {
  const s = await cardScreen(setRate(rate));
  try {
    await s.type(RATE, '');
    await s.pressSave();
    expect(s.messages()).toEqual([]);
    expect(s.rates()).toEqual([]);
  } finally { await s.close(); }
});

test('typing 0 on a card without a rate stores 0', async () => {
  const s = await cardScreen();
  try {
    await s.type(RATE, '0');
    await s.pressSave();
    expect(s.rates()).toEqual([{ rate: 0 }]);
  } finally { await s.close(); }
});

// Another edit changes the rate between opening the form and saving it. 0.028 is the former default rate, which used to
// be taken for «no rate».
test.each([
  ['no rate, and another edit adds one', '', setRate(0.028), 'Oro', undefined],
  ['no rate, and another edit adds a 0', '', setRate(0), 'Oro', undefined],
  ['a rate, and another edit deletes it', setRate(0.028), CLEAR_RATE, 'Oro', undefined],
  ['a rate, and another edit changes it', setRate(0.028), 'UPDATE credit_card_profiles SET monthly_interest_rate = 0.02;', 'Oro', undefined],
  ['a rate of 0, and another edit deletes it', setRate(0), CLEAR_RATE, 'Oro', undefined],
  ['a rate of 0, and another edit changes it', setRate(0), 'UPDATE credit_card_profiles SET monthly_interest_rate = 0.02;', 'Oro', undefined],
  ['a rate, and another edit changes it to 0', setRate(0.028), 'UPDATE credit_card_profiles SET monthly_interest_rate = 0;', 'Oro', undefined],
  ['a rate of 0 being emptied, and another edit changes it', setRate(0), 'UPDATE credit_card_profiles SET monthly_interest_rate = 0.02;', 'Visa', ''],
  ['no rate and one being typed, and another edit adds one', '', setRate(0.028), 'Visa', '20'],
  ['a rate being emptied, and another edit changes it', setRate(0.028), 'UPDATE credit_card_profiles SET monthly_interest_rate = 0.02;', 'Visa', ''],
  ['a rate being emptied, and another edit deletes it', setRate(0.028), CLEAR_RATE, 'Visa', ''],
])('concurrency: opened with %s: the save is rejected with zero writes', async (_, initial, other, name, rateText) => {
  const s = await cardScreen(initial);
  try {
    await s.type('Nombre de la Tarjeta', name);
    if (rateText !== undefined) await s.type(RATE, rateText);
    s.native.exec(other);
    const before = await financialState(s);
    await s.pressSave();
    expect(s.messages()).toEqual(['La tasa de la tarjeta cambió. Actualiza las tarjetas antes de volver a editarla.']);
    requireIntegralRollback(before, await financialState(s));
  } finally { await s.close(); }
});

test('a failure while deleting the rate also reverts the card', async () => {
  const s = await cardScreen(setRate(0.028));
  try {
    s.native.exec("CREATE TRIGGER fail_rate BEFORE DELETE ON credit_card_profiles BEGIN SELECT RAISE(ABORT, 'synthetic'); END;");
    const before = await financialState(s);
    await s.type('Nombre de la Tarjeta', 'Oro');
    await s.type(RATE, '');
    await s.pressSave();
    expect(s.messages()).toHaveLength(1);
    requireIntegralRollback(before, await financialState(s));
  } finally { await s.close(); }
});

test('the use case checks the rate only when it receives an expected one', async () => {
  const s = await cardScreen(setRate(0.028));
  try {
    const existingAccount = (await s.accountRepository.getAccounts()).find(account => account.id === 'card')!;
    const input = { accountId: 'card', name: 'Oro', creditLimit: 3000000 };
    await expect(saveCreditCardWithAssociations({ repository: s.creditCardRepository, input, existingAccount,
      expectedMonthlyInterestRate: null })).rejects.toThrow('tasa');
    // Not checked, and an absent rate keeps the stored one.
    await saveCreditCardWithAssociations({ repository: s.creditCardRepository, input, existingAccount });
    expect(s.name()).toBe('Oro');
    expect(s.rates()).toEqual([{ rate: 0.028 }]);
  } finally { await s.close(); }
});

test.each([['omits it', {}], ['answers «No aplica»', { annualEffectiveInterestRate: null }]])(
  'the assistant never deletes the rate when it %s', async (_, extra) => {
    const s = await cardScreen(setRate(0.028));
    try {
      await executeAiCommandPlan(s.database, 'rename', { version: 1, answeredFields: [], summary: 'IA sintética', actions: [
        { id: 'action', entity: 'creditCard', operation: 'update', targetId: 'card', fields: { name: 'Oro', ...extra } },
      ] } as unknown as AiCommandPlan);
      expect(s.name()).toBe('Oro');
      expect(s.rates()).toEqual([{ rate: 0.028 }]);
    } finally { await s.close(); }
  });

// Stage 4.2B (§7.C): the assistant rejects a negative rate; 0 is a rate and an omitted one changes nothing.
describe('a negative rate in the assistant', () => {
  const MESSAGE = /tasa E\.A\. no puede ser negativa/;
  const planOf = (operation: 'create' | 'update', rate?: number) => ({ version: 1, summary: 'IA sintética',
    answeredFields: ['card', 'lastFourDigits', 'closingDay', 'paymentDay', 'managementFee'].map(field => `action.${field}`),
    actions: [{ id: 'action', entity: 'creditCard', operation, targetId: operation === 'update' ? 'card' : undefined, fields: { name: 'Oro', bankName: 'Banco',
      closingDay: null, creditLimit: 3000000, lastFourDigits: null, managementFee: null, paymentDay: null, annualEffectiveInterestRate: rate } }],
  }) as unknown as AiCommandPlan;
  const open = async (operation: 'create' | 'update', rate?: number) => {
    const s = await cardScreen(setRate(0.028));
    const context = { accounts: await s.accountRepository.getAccounts(), categories: [], subcategories: [], transactions: [] };
    const plan = normalizeAiCommandPlan(planOf(operation, rate), context);
    return { ...s, context, plan, questions: (current: AiCommandPlan) => buildClarificationQuestions(normalizeAiCommandPlan(current, context), context, 'cupo 3000000') };
  };

  test.each(['create', 'update'] as const)('acceptance: in a card to %s it is asked for, and only a valid answer is accepted', async operation => {
    const s = await open(operation, -0.24);
    try {
      const [question, ...others] = s.questions(s.plan);
      expect([question?.field, others]).toEqual(['annualEffectiveInterestRate', []]);
      expect(question!.prompt).toMatch(MESSAGE);
      expect(() => applyClarificationAnswer(s.plan, question!, '-0,1', s.context)).toThrow(MESSAGE);
      const answered = applyClarificationAnswer(s.plan, question!, '0', s.context);
      expect(s.questions(answered)).toEqual([]);
      await executeAiCommandPlan(s.database, 'rate', answered);
      expect(s.rates()).toContainEqual({ rate: 0 });
    } finally { await s.close(); }
  });

  // The thousands rule of the amounts read «0.125» as 125, which is 12,500 % a year.
  test.each([['0.125', 0.125], ['0,125', 0.125], ['0.24', 0.24]])('acceptance: a rate typed as %s is a decimal, in the question and in the review', async (typed, expected) => {
    const s = await open('update', -0.24);
    try {
      const [question] = s.questions(s.plan);
      const field = buildEditableFields(s.plan.actions[0]!, s.plan, s.context).find(item => item.field === 'annualEffectiveInterestRate')!;
      const answered = applyClarificationAnswer(s.plan, question!, typed, s.context);
      const edited = updateAiActionField(s.plan, field, typed, s.context);
      expect([answered, edited].map(plan => plan.actions[0]!.fields)).toEqual([
        expect.objectContaining({ annualEffectiveInterestRate: expected }), expect.objectContaining({ annualEffectiveInterestRate: expected })]);
      await executeAiCommandPlan(s.database, 'rate', edited);
      expect(s.rates()).toEqual([{ rate: Math.pow(1 + expected, 1 / 12) - 1 }]);
    } finally { await s.close(); }
  });

  test('acceptance: it cannot be written in the review either', async () => {
    const s = await open('update', 0.24);
    try {
      const field = buildEditableFields(s.plan.actions[0]!, s.plan, s.context).find(item => item.field === 'annualEffectiveInterestRate')!;
      expect(() => updateAiActionField(s.plan, field, '-0.24', s.context)).toThrow(MESSAGE);
    } finally { await s.close(); }
  });

  test.each(['create', 'update'] as const)('acceptance: a plan to %s a card that still has it is rejected without writing', async operation => {
    const s = await open(operation, -0.24);
    try {
      const before = await financialState(s);
      await expect(executeAiCommandPlan(s.database, 'rate', s.plan)).rejects.toThrow(MESSAGE);
      requireIntegralRollback(before, await financialState(s));
    } finally { await s.close(); }
  });

  test.each([['0 is saved', 0, 0], ['an omitted rate keeps the stored one', undefined, 0.028]])('%s without asking', async (_label, rate, stored) => {
    const s = await open('update', rate);
    try {
      expect(s.questions(s.plan)).toEqual([]);
      await executeAiCommandPlan(s.database, 'rate', s.plan);
      expect(s.rates()).toEqual([{ rate: stored }]);
    } finally { await s.close(); }
  });
});

test('the rate changes no balance, debt, statement or dashboard figure', async () => {
  const s = await cardScreen(setRate(0.028));
  try {
    const before = await s.snapshot();
    const statements = await s.creditCardRepository.getStatements(['card']);
    await s.type(RATE, '');
    await s.pressSave();
    expect(s.rates()).toEqual([]);
    expect(await s.snapshot()).toEqual(before);
    expect(await s.creditCardRepository.getStatements(['card'])).toEqual(statements);
  } finally { await s.close(); }
});
