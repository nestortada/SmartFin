// Accounting change approved by the owner (2026-12-27, D-U16 in docs/fase-4/PLAN.md): a credit purchase without a chosen
// card goes only to the active card with exactly the written name. Real use cases and screen on real SQLite in Node,
// synthetic data.
import React from 'react';
import { Alert } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID as PENDING, serializeCreditCardVisualMetadata } from '../src/modules/creditCards';
import { reconcileCreditCardTransactions } from '../src/modules/creditCards/useCases/creditCardTransactionRelations';
import { updateTransactionQuickly } from '../src/modules/transactions/useCases';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { CategorizationModal } from '../src/modules/transactions/ui/components/CategorizationModal';
import { TransactionCard } from '../src/modules/transactions/ui/components/TransactionCard';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30_000);
afterEach(() => jest.restoreAllMocks());

/** «Visa» of Bancosol, ending in 1234, with a debt of 1,000. */
async function setup() {
  const f = await financialIntegrityFixture({ managed: true });
  f.native.prepare("UPDATE accounts SET institution_name = 'Bancosol', description = ? WHERE id = 'card'")
    .run(serializeCreditCardVisualMetadata({ lastFourDigits: '1234' }));
  await f.save({ accountId: 'card', amount: 1000, merchantName: 'Tienda', operationType: 'Crédito' });
  const buy = (changes: Parameters<typeof f.save>[0] = {}) =>
    f.save({ accountId: undefined, amount: 3000, merchantName: 'Café', operationType: 'Crédito', ...changes });
  const addCard = (id: string, name: string, status = 'active') => f.native.prepare(`INSERT INTO accounts
    (id,name,type,status,currency,balance_amount,debt_balance_amount,created_at,updated_at)
    VALUES (?,?,'creditCard',?,'COP',0,0,'2026-01-01','2026-01-01')`).run(id, name, status);
  const debts = () => Object.fromEntries((f.native.prepare(
    "SELECT id, debt_balance_amount AS debt FROM accounts WHERE type = 'creditCard'").all() as Array<{ id: string; debt: number }>).map(row => [row.id, row.debt]));
  return { ...f, buy, addCard, debts };
}

test.each([
  ['a name that contains the one of a card', { creditCardHint: 'Visa Nueva' }],
  ['a name with the bank of a card', { creditCardHint: 'Bancosol Black' }],
  ['only the bank of a card', { creditCardHint: 'Bancosol' }],
  ['a name with the last digits of a card', { creditCardHint: 'Nequi 551234' }],
  ['a merchant with the name of a card', { creditCardHint: 'Nequi Oro', merchantName: 'Pago Visa' }],
  ['a merchant that hides it between two words', { creditCardHint: 'Nequi Oro', merchantName: 'Servi Sandwich' }],
  ['a merchant with the last digits', { creditCardHint: 'Nequi Oro', merchantName: 'Factura 20261234' }],
  ['a note that hides the name', { creditCardHint: 'Nequi Oro', notes: 'revisar luego' }],
  ['a note with the last digits', { creditCardHint: 'Nequi Oro', notes: 'ref 1234' }],
  ['no name, with the merchant named as a card', { merchantName: 'Visa' }],
  ['a name of only spaces, with the merchant named as a card', { creditCardHint: '   ', merchantName: 'Visa' }],
])('%s waits to be classified and changes no debt', async (_name, changes) => {
  const f = await setup();
  try {
    const before = await f.snapshot();
    const { transaction, creditCardTarget } = await f.buy(changes);
    expect([transaction.accountId, creditCardTarget.missingCreditCard]).toEqual([PENDING, true]);
    await reconcileCreditCardTransactions(f);
    expect(f.debts()).toEqual({ card: 1000 });
    const after = await f.snapshot();
    expect([after.available, after.wealth, after.balances.bank]).toEqual([before.available, before.wealth, before.balances.bank]);
  } finally { f.native.close(); }
});

test.each(['Visa Clásica', 'VISA CLASICA', '  visa   clasica '])('the written name «%s» is the one of the card', async name => {
  const f = await setup();
  try {
    f.addCard('classic', 'Visa  Clásica');
    expect((await f.buy({ creditCardHint: name })).transaction.accountId).toBe('classic');
    expect(f.debts()).toEqual({ card: 1000, classic: 3000 });
  } finally { f.native.close(); }
});

test('«ñ» is another letter, not an accent', async () => {
  const f = await setup();
  try {
    f.addCard('pena', 'Peña');
    expect((await f.buy({ creditCardHint: 'Pena' })).transaction.accountId).toBe(PENDING);
    expect((await f.buy({ creditCardHint: 'PEÑA' })).transaction.accountId).toBe('pena');
  } finally { f.native.close(); }
});

test('two active cards with that name leave it to classify; a closed one does not count', async () => {
  for (const [status, account, debts] of [
    ['active', PENDING, { card: 1000, twin: 0 }], ['closed', 'card', { card: 4000, twin: 0 }],
  ] as const) {
    const f = await setup();
    try {
      f.addCard('twin', 'VISA', status);
      expect((await f.buy({ creditCardHint: 'Visa' })).transaction.accountId).toBe(account);
      expect(f.debts()).toEqual(debts);
    } finally { f.native.close(); }
  }
});

test('a card chosen from the list pays, whatever the name, the merchant and the twins', async () => {
  const f = await setup();
  try {
    f.addCard('twin', 'VISA');
    await f.buy({ accountId: 'twin', creditCardHint: 'Otra', merchantName: 'Visa' });
    expect(f.debts()).toEqual({ card: 1000, twin: 3000 });
  } finally { f.native.close(); }
});

test('the quick change from Débito to Crédito does not choose a card by the merchant', async () => {
  const f = await setup();
  try {
    const { transaction } = await f.save({ amount: 3000, merchantName: 'Visa' });
    await updateTransactionQuickly(f, transaction.id, { kind: 'paymentMethod', operationType: 'Crédito' });
    expect(f.native.prepare('SELECT account_id AS account, credit_card_hint AS hint FROM transactions WHERE amount = 3000').all())
      .toEqual([{ account: PENDING, hint: 'Visa' }]);
    expect(f.debts()).toEqual({ card: 1000 });
    expect((await f.snapshot()).balances.bank).toBe(1000000);
    // Repeating it changes nothing, and going back debits the account once.
    const pending = await f.snapshot();
    await updateTransactionQuickly(f, transaction.id, { kind: 'paymentMethod', operationType: 'Crédito' });
    expect(await f.snapshot()).toEqual(pending);
    for (let i = 0; i < 2; i++) await updateTransactionQuickly(f, transaction.id, { kind: 'paymentMethod', operationType: 'Débito' });
    expect((await f.snapshot()).balances.bank).toBe(997000);
    expect(f.debts()).toEqual({ card: 1000 });
  } finally { f.native.close(); }
});

// Both pending purchases have the name of the real card as their hint: one without a written name keeps the merchant.
test.each([
  ['changing only the category', false], ['changing the category and tapping «Usar pendiente»', true],
])('%s of a pending purchase neither moves it nor changes a debt', async (_name, tapsPending) => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const f = await setup();
  f.native.exec(`INSERT INTO categories (id,name,type,macro_category,color) VALUES
    ('food','Mercado','expense','Vida','#ffffff'), ('fun','Ocio','expense','Vida','#ffffff')`);
  const { transaction } = await f.buy({ merchantName: 'Visa', categoryId: 'food', installmentCountInput: '3' });
  const before = await f.snapshot();
  const accounts = () => f.native.prepare('SELECT id, balance_amount, debt_balance_amount, status FROM accounts ORDER BY id').all();
  const plans = () => f.native.prepare('SELECT account_id, installment_count, total_amount FROM installment_purchases').all();
  const [accountsBefore, plansBefore] = [accounts(), plans()];
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<TransactionsScreen activeTheme="dark" database={f.database} onForceRefresh={() => undefined} />); });
  try {
    const card = view.root.findAllByType(TransactionCard).find(node => node.props.tx.id === transaction.id)!;
    await act(async () => card.props.onPress(card.props.tx));
    await act(async () => view.root.findByType(CategorizationModal).props.onEditTransaction(card.props.tx));
    const form = () => view.root.findByType(AddTransactionModal).props;
    expect([form().newAccount, form().newCreditCardHint]).toEqual([PENDING, 'Visa']);
    await act(async () => form().setNewCategory('fun'));
    if (tapsPending) await act(async () => form().setNewAccount(''));
    await act(async () => form().onSave());
    expect(f.native.prepare('SELECT account_id AS account, category_id AS category, payment_method AS method FROM transactions WHERE id = ?')
      .all(transaction.id)).toEqual([{ account: PENDING, category: 'fun', method: 'credit' }]);
    expect([accounts(), plans()]).toEqual([accountsBefore, plansBefore]);
    expect(await f.snapshot()).toEqual(before);
    expect(alert.mock.calls.filter(([title]) => title === 'Error')).toEqual([]);
  } finally { await act(async () => view.unmount()); f.native.close(); }
});
