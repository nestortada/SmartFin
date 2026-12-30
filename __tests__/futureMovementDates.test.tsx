// D-U14 (owner, 2026-12-26): no new movement, and no changed date, may be later than today in America/Bogota. Stored future
// dates stay as they are and their other fields stay editable. A card payment can be registered with today or an earlier day.
// Real SQLite in Node (in memory), synthetic data only.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import React from 'react';
import { TextInput } from 'react-native';
import { act, create } from 'react-test-renderer';
import { CreditCardPaymentModal } from '../src/modules/creditCards/ui/components/CreditCardPayment';
import type { CreditCardSummary } from '../src/modules/creditCards/types';
import { registerCreditCardPayment } from '../src/modules/creditCards/useCases/creditCardTransactionRelations';
import { buildClarificationQuestions } from '../src/modules/transactions/useCases/aiCommandPlanner';
import { executeAiCommandPlan } from '../src/modules/transactions/useCases/executeAiCommandPlan';
import { updateTransactionQuickly } from '../src/modules/transactions/useCases/updateTransactionQuickly';
import type { AiCommandPlan } from '../src/modules/transactions/types/AiCommand';
import { FUTURE_DATE_MESSAGE } from '../src/shared/utils/transactionDate';
import { sharedExpenseFixture } from './helpers/sharedExpenseFixture';

type Row = Record<string, string | number | null>;
type Fixture = Awaited<ReturnType<typeof sharedExpenseFixture>>;
// 19:30 of 20 October in Colombia; the UTC day is already the 21st.
const NOW = new Date('2026-10-21T00:30:00.000Z');
const TODAY = '2026-10-20';
const TOMORROW = '2026-10-21';

let f: Fixture;
beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(NOW);
  f = await sharedExpenseFixture();
});
afterEach(() => { f.native.close(); jest.useRealTimers(); });

const day = (date: string) => ({ kind: 'date' as const, date });
const save = (changes: Parameters<Fixture['save']>[0] = {}) => f.save({ currentDate: NOW, ...changes });
const state = () => ['accounts', 'transactions', 'installment_purchases', 'credit_card_statements', 'shared_receipts', 'shared_returns',
  'shared_expenses', 'transaction_splits', 'shared_loss_events', 'shared_commands', 'financial_data_revision']
  .map(table => f.native.prepare(`SELECT * FROM ${table} ORDER BY 1`).all());
const row = (id: string) => f.native.prepare('SELECT * FROM transactions WHERE id = ?').all(id)[0] as Row;
const rejected = async (run: () => Promise<unknown>) => {
  const before = state();
  await expect(run()).rejects.toThrow(FUTURE_DATE_MESSAGE);
  expect(state()).toEqual(before);
};
/** A row stored before this rule. */
const storedFuture = async (changes: Parameters<Fixture['save']>[0] = {}) => {
  const { transaction } = await save({ occurrence: day(TODAY), ...changes });
  f.native.prepare('UPDATE transactions SET date = ?, civil_date = ? WHERE id = ?').run('2026-11-15', '2026-11-15', transaction.id);
  return (await f.transactionRepository.getTransactions()).find(item => item.id === transaction.id)!;
};
const plan = (operation: 'create' | 'update', date: string, targetId?: string): AiCommandPlan => ({
  version: 1, transcript: 'x', summary: 'x', answeredFields: [], clarificationQuestions: [],
  actions: [{
    id: 'a1', entity: 'transaction', operation, targetId,
    fields: { description: 'Mercado', amount: 5000, transactionType: 'expense', accountId: 'bank', date },
  }],
} as unknown as AiCommandPlan);

describe('new movements', () => {
  test.each([
    ['expense', {}],
    ['income', { transactionType: 'income' as const }],
    ['transfer', { transactionType: 'internalTransfer' as const, targetAccountId: 'target' }],
    ['credit purchase', { accountId: 'card', operationType: 'Crédito' as const }],
  ])('%s: tomorrow is rejected without writes; today and a past day are saved', async (_name, changes) => {
    await rejected(() => save({ ...changes, occurrence: day(TOMORROW) }));
    await rejected(() => save({ ...changes, occurrence: { kind: 'dateTime', date: TOMORROW, time: '00:00', timeZone: 'America/Bogota' } }));
    expect((await save({ ...changes, occurrence: day(TODAY) })).transaction.civilDate).toBe(TODAY);
    expect((await save({ ...changes, occurrence: day('2026-01-31') })).transaction.civilDate).toBe('2026-01-31');
  });

  test('the evening in Colombia is accepted as today although the UTC day is already tomorrow', async () => {
    expect((await save({ occurrence: undefined })).transaction.date).toBe(NOW.toISOString());
    expect((await save({ occurrence: undefined, transactionDate: NOW })).transaction.date).toBe(NOW.toISOString());
    await rejected(() => save({ occurrence: undefined, transactionDate: '2026-10-21T05:00:00.000Z' }));
    // A later clock passed by the caller does not move today.
    await rejected(() => save({ currentDate: new Date('2026-10-22T12:00:00.000Z'), occurrence: day(TOMORROW) }));
  });

  test('shared receipts and returned advances', async () => {
    await rejected(() => f.api.recordReceipt('r-future', { contactId: f.contactId, accountId: 'bank', amount: 1000, occurrence: day(TOMORROW) }));
    const receipt = await f.api.recordReceipt('r-today', { contactId: f.contactId, accountId: 'bank', amount: 1000, occurrence: day(TODAY) });
    await rejected(() => f.api.returnAdvance('d-future', { receiptId: receipt.entityId, accountId: 'bank', amount: 500, occurrence: day(TOMORROW) }));
    expect((await f.api.returnAdvance('d-today', { receiptId: receipt.entityId, accountId: 'bank', amount: 500, occurrence: day(TODAY) }))
      .transaction!.civilDate).toBe(TODAY);
  });

  test('forgiveness, recovery and reversal: tomorrow is rejected, also in the preview; today is saved', async () => {
    const { participationId } = await f.purchase();
    const receipt = await f.api.recordReceipt('r', { contactId: f.contactId, accountId: 'bank', amount: 1000, occurrence: day(TODAY) });
    const forgiveness = { participationId, amount: 1000 };
    await expect(f.api.previewForgiveness({ ...forgiveness, date: TOMORROW })).rejects.toThrow(FUTURE_DATE_MESSAGE);
    await rejected(() => f.api.forgiveParticipation('f-future', { ...forgiveness, date: TOMORROW }));
    const loss = await f.api.forgiveParticipation('f-today', { ...forgiveness, date: TODAY });
    const recovery = { forgivenessId: loss.entityId, receiptId: receipt.entityId, amount: 1000 };
    await expect(f.api.previewRecovery({ ...recovery, date: TOMORROW })).rejects.toThrow(FUTURE_DATE_MESSAGE);
    await rejected(() => f.api.recoverForgiveness('v-future', { ...recovery, date: TOMORROW }));
    const recovered = await f.api.recoverForgiveness('v-today', { ...recovery, date: TODAY });
    await expect(f.api.previewLossReversal({ eventId: recovered.entityId, date: TOMORROW })).rejects.toThrow(FUTURE_DATE_MESSAGE);
    await rejected(() => f.api.reverseLossEvent('u-loss-future', { eventId: recovered.entityId, date: TOMORROW }));
    await f.api.reverseLossEvent('u-loss-today', { eventId: recovered.entityId, date: TODAY });
    expect(f.native.prepare('SELECT DISTINCT date FROM shared_loss_events').all()).toEqual([{ date: TODAY }]);
  });

  test('shared purchases: neither a new one nor the date of a stored one can be in the future', async () => {
    const purchase = (date: string) => ({
      accountId: 'bank', amount: 40000, categoryId: 'food', merchantName: 'Restaurante', operationType: 'Débito' as const, occurrence: day(date),
    });
    const distribution = { ...f.distribution, personalAmount: 25000 };
    await rejected(() => f.api.createPurchase('p-future', { purchase: purchase(TOMORROW), distribution }));
    const stored = await f.purchase();
    // The distribution is written before the movement: the whole command must roll back.
    await rejected(() => f.api.updatePurchase('u-future', stored.entityId, purchase(TOMORROW), distribution));
    await f.api.updatePurchase('u-today', stored.entityId, purchase(TODAY), distribution);
    expect(row(stored.transaction!.id)).toMatchObject({ amount: 40000, civil_date: TODAY });
  });
});

describe('edits', () => {
  const edit = (transaction: Awaited<ReturnType<typeof storedFuture>>, changes: Parameters<Fixture['save']>[0]) => save({
    accountId: transaction.accountId, amount: transaction.amount, merchantName: transaction.description,
    editingTransaction: transaction, occurrence: undefined, ...changes,
  });

  test('a past movement cannot move to the future', async () => {
    const { transaction } = await save({ occurrence: day('2026-10-05') });
    await rejected(() => edit(transaction, { occurrence: day(TOMORROW) }));
  });

  test('a stored future movement keeps its date while other fields change', async () => {
    const stored = await storedFuture();
    await edit(stored, { amount: 45000, merchantName: 'Otro nombre' });
    expect(row(stored.id)).toMatchObject({ amount: 45000, description: 'Otro nombre', date: '2026-11-15', civil_date: '2026-11-15' });
    // The form sends the date again if the user typed it back.
    const current = (await f.transactionRepository.getTransactions()).find(item => item.id === stored.id)!;
    await edit(current, { occurrence: day('2026-11-15') });
    expect(row(stored.id).civil_date).toBe('2026-11-15');
  });

  test('its date can move to today or earlier, not to another future day', async () => {
    const stored = await storedFuture();
    await rejected(() => edit(stored, { occurrence: day('2026-11-14') }));
    await edit(stored, { occurrence: day(TODAY) });
    expect(row(stored.id).civil_date).toBe(TODAY);
  });

  test('a row without a civil day, stored in the evening, stays editable and can be dated today', async () => {
    const { transaction } = await save({ occurrence: undefined });
    expect(row(transaction.id)).toMatchObject({ date: NOW.toISOString(), civil_date: null });
    await edit(transaction, { merchantName: 'Otro nombre' });
    expect(row(transaction.id)).toMatchObject({ description: 'Otro nombre', date: NOW.toISOString(), civil_date: null });
    const current = (await f.transactionRepository.getTransactions()).find(item => item.id === transaction.id)!;
    await edit(current, { occurrence: day(TODAY) });
    expect(row(transaction.id).civil_date).toBe(TODAY);
  });

  test('quick actions work on a stored future purchase', async () => {
    const stored = await storedFuture({ accountId: 'card', operationType: 'Crédito' });
    await updateTransactionQuickly(f, stored.id, { kind: 'installments', installmentCount: 3, interestFreeCount: 0 });
    expect(await f.creditCardRepository.getInstallmentPurchases(['card'])).toMatchObject([{ transactionId: stored.id, installmentCount: 3 }]);
    expect(row(stored.id).civil_date).toBe('2026-11-15');
    await updateTransactionQuickly(f, stored.id, { kind: 'paymentMethod', operationType: 'Débito' });
    expect(row(stored.id)).toMatchObject({ civil_date: '2026-11-15', payment_method: 'debit' });
  });
});

describe('assistant', () => {
  const questions = async (value: AiCommandPlan) => buildClarificationQuestions(value, {
    accounts: await f.accountRepository.getAccounts(), categories: [], subcategories: [],
    transactions: await f.transactionRepository.getTransactions(),
  }).filter(question => question.field === 'date').map(question => question.prompt);

  test('asks for the date and, if it is executed anyway, writes nothing', async () => {
    expect(await questions(plan('create', TOMORROW))).toEqual([`${FUTURE_DATE_MESSAGE} ¿Qué fecha registro?`]);
    expect(await questions(plan('create', TODAY))).toEqual([]);
    await rejected(() => executeAiCommandPlan(f.database, 'draft-1', plan('create', TOMORROW)));
  });

  test('keeps the stored date of a future movement', async () => {
    const stored = await storedFuture();
    expect(await questions(plan('update', '2026-11-15', stored.id))).toEqual([]);
    expect(await questions(plan('update', '2026-11-16', stored.id))).toHaveLength(1);
  });
});

describe('card payment', () => {
  const pay = async (paymentDate?: string, settlement: 'partial' | 'fullDebt' = 'partial', amount = 30000) => {
    const { transaction } = await registerCreditCardPayment({
      ...f, accountId: 'card', sourceAccountId: 'bank', amount, paymentDate, settlement,
    });
    return row(transaction.id);
  };
  beforeEach(async () => { await save({ accountId: 'card', operationType: 'Crédito', occurrence: day('2026-10-05') }); });

  test.each([undefined, TODAY])('today (%s) keeps the instant and the Colombian day (C6)', async paymentDate => {
    expect(await pay(paymentDate)).toMatchObject({
      date: NOW.toISOString(), civil_date: TODAY, local_time: '19:30', time_zone: 'America/Bogota', date_precision: 'dateTime',
    });
  });

  test.each([['partial', 10000], ['fullDebt', 30000]] as const)('an earlier day is stored without a time and moves the same money (%s)', async (settlement, amount) => {
    expect(await pay('2026-10-07', settlement, amount)).toMatchObject({
      date: '2026-10-07', civil_date: '2026-10-07', local_time: null, time_zone: null, date_precision: 'date',
      created_at: NOW.toISOString(), amount,
    });
    const accounts = await f.accountRepository.getAccounts();
    expect(accounts.find(account => account.id === 'bank')!.balance.amount).toBe(1000000 - amount);
    expect(accounts.find(account => account.id === 'card')!.debtBalance!.amount).toBe(30000 - amount);
  });

  test('a future or invalid day writes nothing', async () => {
    await rejected(() => pay(TOMORROW));
    const before = state();
    for (const value of ['', '2026-02-30', '20/10/2026']) await expect(pay(value)).rejects.toThrow(/fecha/i);
    expect(state()).toEqual(before);
  });

  test('the form shows the date and reports its changes', async () => {
    const onDateChange = jest.fn();
    const account = (await f.accountRepository.getAccounts()).find(item => item.id === 'card')!;
    let view!: ReturnType<typeof create>;
    await act(async () => {
      view = create(<CreditCardPaymentModal accounts={[]} amount="" card={{ account, usedCredit: 30000 } as CreditCardSummary}
        date={TODAY} fullDebtSelected={false} onAmountChange={jest.fn()} onClose={jest.fn()} onDateChange={onDateChange}
        onSave={jest.fn()} onSelectAccount={jest.fn()} onSelectFullDebt={jest.fn()} colorScheme="dark" saving={false} visible />);
    });
    const days = () => view.root.findAll(node => node.props.accessibilityState?.selected && typeof node.type === 'string'
      && ['Hoy', 'Ayer', 'Otra fecha'].includes(node.props.accessibilityLabel)).map(node => node.props.accessibilityLabel);
    const pressDay = (label: string) => act(async () =>
      view.root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0]!.props.onPress());
    expect(days()).toEqual(['Hoy']);
    await pressDay('Ayer');
    expect(onDateChange).toHaveBeenCalledWith('2026-10-19');
    await pressDay('Otra fecha');
    const input = view.root.findAllByType(TextInput).find(item => item.props.accessibilityLabel === 'Fecha del pago')!;
    expect(input.props.value).toBe(TODAY);
    act(() => input.props.onChangeText('2026-10-07'));
    expect(onDateChange).toHaveBeenCalledWith('2026-10-07');
    act(() => view.unmount());
  });
});
