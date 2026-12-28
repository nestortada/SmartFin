// Accounting change approved by the owner (2026-12-27, D-U17 in docs/fase-4/PLAN.md): saving a card takes only the pending
// purchases with its exact written name; the similar ones move when the person confirms them. Real use cases and screens on
// real SQLite in Node, synthetic data.
import React from 'react';
import { Alert, Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID as PENDING } from '../src/modules/creditCards';
import { createSqliteCreditCardAlertRepository } from '../src/modules/creditCards/repositories';
import type { CreditCardFormInput } from '../src/modules/creditCards/types';
import { CreditCardsScreen } from '../src/modules/creditCards/ui/CreditCardsScreen';
import { CreditCardFormModal } from '../src/modules/creditCards/ui/components/CreditCardFormModal';
import { PendingPurchasesSheet } from '../src/modules/creditCards/ui/components/PendingPurchasesSheet';
import { assignPendingPurchases, saveCreditCardWithAssociations } from '../src/modules/creditCards/useCases';
import { AddTransactionModal } from '../src/modules/transactions/ui/components/AddTransactionModal';
import { TransactionsScreen } from '../src/modules/transactions/ui/TransactionsScreen';
import { Button } from '../src/shared/components';
import { financialIntegrityFixture } from './helpers/financialIntegrityFixture';
import { financialState, requireIntegralRollback } from './helpers/financialState';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
jest.mock('react-native-toast-message', () => ({ show: jest.fn() }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

jest.setTimeout(30_000);
let alert: jest.SpyInstance;
beforeEach(() => { alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined); });
afterEach(() => jest.restoreAllMocks());

async function setup() {
  const f = await financialIntegrityFixture({ managed: true });
  const wait = async (merchantName: string, creditCardHint?: string, changes: Parameters<typeof f.save>[0] = {}) => {
    const { transaction, creditCardTarget } = await f.save({
      accountId: undefined, amount: 3000, merchantName, creditCardHint, operationType: 'Crédito', ...changes });
    expect(transaction.accountId).toBe(PENDING);
    await createSqliteCreditCardAlertRepository(f.database).saveMissingCreditCardAlert({ creditCardHint: creditCardTarget.creditCardHint });
    return transaction.id;
  };
  const saveCard = (name: string, changes: Partial<CreditCardFormInput> = {}) => saveCreditCardWithAssociations({
    repository: f.creditCardRepository, input: { name, creditLimit: 1000000, ...changes } });
  const accountOf = (id: string) => (f.native.prepare('SELECT account_id AS account FROM transactions WHERE id = ?').all(id)[0] as { account: string }).account;
  const debtOf = (id: string) => (f.native.prepare('SELECT debt_balance_amount AS debt FROM accounts WHERE id = ?').all(id)[0] as { debt: number }).debt;
  const notices = () => (f.native.prepare("SELECT related_entity_id AS name FROM smart_alerts WHERE status = 'open' ORDER BY 1").all() as Array<{ name: string }>).map(row => row.name);
  const assign = (accountId: string, transactionIds: string[]) =>
    assignPendingPurchases({ repository: f.creditCardRepository, accountId, transactionIds });
  return { ...f, wait, saveCard, accountOf, debtOf, notices, assign };
}

test('a new card takes the purchase with its exact written name and closes its notice', async () => {
  const f = await setup();
  try {
    const id = await f.wait('Café', 'nequi  ÓRO');
    const { account, associatedCount, similarPurchases } = await f.saveCard('Nequi Oro');
    expect([associatedCount, similarPurchases]).toEqual([1, []]);
    expect([f.accountOf(id), f.debtOf(account.id), f.notices()]).toEqual([account.id, 3000, []]);
  } finally { f.native.close(); }
});

test.each([
  ['a name that contains it', 'Café', 'Nequi Oro Plus', {}],
  ['the bank of the card', 'Café', 'Bancosol', {}],
  ['the last digits', 'Café', 'Oro 551234', {}],
  ['the name in the note', 'Café', 'Otra', { notes: 'pagué con nequi oro' }],
  ['the merchant, because no name was written', 'Nequi Oro', undefined, {}],
])('%s is only offered: it stays pending, without debt and with its notice', async (_name, merchant, hint, changes) => {
  const f = await setup();
  try {
    const id = await f.wait(merchant, hint, changes);
    const notices = f.notices();
    const { account, associatedCount, similarPurchases } = await f.saveCard('Nequi Oro', { bankName: 'Bancosol', lastFourDigits: '1234' });
    expect([associatedCount, similarPurchases.map(purchase => purchase.id)]).toEqual([0, [id]]);
    expect([f.accountOf(id), f.debtOf(account.id), f.notices()]).toEqual([PENDING, 0, notices]);
  } finally { f.native.close(); }
});

test('editing only the limit of a card moves no similar purchase; an unrelated one is not even offered', async () => {
  const f = await setup();
  try {
    const similar = await f.wait('Café', 'Visa Nueva');
    const other = await f.wait('Café', 'Nequi');
    const card = (await f.accountRepository.getAccounts()).find(account => account.id === 'card')!;
    const { similarPurchases } = await saveCreditCardWithAssociations({ repository: f.creditCardRepository,
      input: { accountId: 'card', name: 'Visa', creditLimit: 9000000 }, existingAccount: card });
    expect(similarPurchases.map(purchase => purchase.id)).toEqual([similar]);
    expect([f.accountOf(similar), f.accountOf(other), f.debtOf('card')]).toEqual([PENDING, PENDING, 0]);
  } finally { f.native.close(); }
});

test('a second card with the same name takes nothing by itself', async () => {
  const f = await setup();
  try {
    const first = await f.saveCard('Nequi Oro');
    f.native.exec(`UPDATE accounts SET status = 'closed' WHERE id = '${first.account.id}'`);
    const id = await f.wait('Café', 'Nequi Oro');
    f.native.exec(`UPDATE accounts SET status = 'active' WHERE id = '${first.account.id}'`);
    const second = await f.saveCard('NEQUI ORO', { accountId: 'twin' });
    expect([second.associatedCount, second.similarPurchases.map(purchase => purchase.id), f.accountOf(id)]).toEqual([0, [id], PENDING]);
  } finally { f.native.close(); }
});

test('confirming moves only the marked purchases, with their installments, and closes only their notice', async () => {
  const f = await setup();
  try {
    const marked = await f.wait('Café', 'Visa Nueva', { installmentCountInput: '3' });
    const left = await f.wait('Libros', 'Visa Vieja');
    const before = await f.snapshot();
    expect(await f.assign('card', [marked])).toBe(1);
    expect([f.accountOf(marked), f.accountOf(left), f.debtOf('card'), f.notices()]).toEqual(['card', PENDING, 3000, ['Visa Vieja']]);
    expect(f.native.prepare('SELECT account_id, installment_count FROM installment_purchases').all()).toEqual([{ account_id: 'card', installment_count: 3 }]);
    const after = await f.snapshot();
    expect([after.expense, after.available, after.balances.bank]).toEqual([before.expense, before.available, before.balances.bank]);
  } finally { f.native.close(); }
});

test('the confirmation is all or none: a purchase no longer pending, a closed card or a failed write change nothing', async () => {
  const f = await setup();
  try {
    const first = await f.wait('Café', 'Visa Nueva');
    const second = await f.wait('Libros', 'Visa Nueva');
    await f.assign('card', [first]);
    let before = await financialState(f);
    await expect(f.assign('card', [first, second])).rejects.toThrow('ya no está pendiente');
    requireIntegralRollback(before, await financialState(f));
    f.injectFault({ sql: 'UPDATE smart_alerts', phase: 'after' });
    await expect(f.assign('card', [second])).rejects.toThrow();
    requireIntegralRollback(before, await financialState(f));
    f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'card'");
    before = await financialState(f);
    await expect(f.assign('card', [second])).rejects.toThrow('activa');
    requireIntegralRollback(before, await financialState(f));
  } finally { f.native.close(); }
});

test('renaming the merchant of a purchase without a written card does not turn the old merchant into a written name', async () => {
  const f = await setup();
  try {
    const id = await f.wait('Nequi Oro');
    const stored = (await f.transactionRepository.getTransactions()).find(transaction => transaction.id === id)!;
    await f.save({ accountId: PENDING, amount: 3000, creditCardHint: stored.creditCardHint, merchantName: 'Nequi Oro recarga',
      operationType: 'Crédito', editingTransaction: stored });
    const { account, associatedCount, similarPurchases } = await f.saveCard('Nequi Oro');
    expect([associatedCount, similarPurchases.map(purchase => purchase.id), f.debtOf(account.id)]).toEqual([0, [id], 0]);
  } finally { f.native.close(); }
});

test('renaming the merchant to the name of an active card leaves the purchase pending and only offered', async () => {
  const f = await setup();
  try {
    const id = await f.wait('Café');
    const stored = (await f.transactionRepository.getTransactions()).find(transaction => transaction.id === id)!;
    await f.save({ accountId: PENDING, amount: 3000, creditCardHint: stored.creditCardHint, merchantName: 'Visa',
      operationType: 'Crédito', editingTransaction: stored });
    expect([f.accountOf(id), f.debtOf('card')]).toEqual([PENDING, 0]);
    const card = (await f.accountRepository.getAccounts()).find(account => account.id === 'card')!;
    const { associatedCount, similarPurchases } = await saveCreditCardWithAssociations({ repository: f.creditCardRepository,
      input: { accountId: 'card', name: 'Visa', creditLimit: 9000000 }, existingAccount: card });
    expect([associatedCount, similarPurchases.map(purchase => purchase.id), f.debtOf('card')]).toEqual([0, [id], 0]);
  } finally { f.native.close(); }
});

test('the notice that opened the form stays while a purchase with its name waits to be confirmed', async () => {
  const f = await setup();
  try {
    const id = await f.wait('Café', 'Nequi Oro Plus');
    const { similarPurchases } = await saveCreditCardWithAssociations({ repository: f.creditCardRepository,
      input: { name: 'Nequi Oro', creditLimit: 1000000 }, pendingAlertName: 'Nequi Oro Plus' });
    expect([similarPurchases.map(purchase => purchase.id), f.accountOf(id), f.notices()]).toEqual([[id], PENDING, ['Nequi Oro Plus']]);
  } finally { f.native.close(); }
});

test('a cancelled purchase is not offered and does not keep a notice open', async () => {
  const f = await setup();
  try {
    const cancelled = await f.wait('Café', 'Visa Nueva');
    f.native.exec(`UPDATE transactions SET status = 'cancelled' WHERE id = '${cancelled}'`);
    const other = await f.wait('Libros', 'Visa Vieja');
    const { similarPurchases } = await f.saveCard('Visa Nue', { accountId: 'other' });
    expect(similarPurchases).toEqual([]);
    await f.assign('card', [other]);
    expect(f.notices()).toEqual([]);
  } finally { f.native.close(); }
});

const boxes = (view: ReactTestRenderer) => view.root.findByType(PendingPurchasesSheet)
  .findAll((node: ReactTestInstance) => node.props.accessibilityRole === 'checkbox' && typeof node.props.onPress === 'function' && Array.isArray(node.props.style));
const confirmButton = (view: ReactTestRenderer) => view.root.findByType(PendingPurchasesSheet).findByType(Button);

test('Tarjetas: after saving, nothing is marked; marking one and confirming moves only that one', async () => {
  const f = await setup();
  const one = await f.wait('Café', 'Nequi Oro Plus');
  const two = await f.wait('Libros', 'Nequi Oro Viejo');
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<CreditCardsScreen activeTheme="dark" database={f.database} />); });
  try {
    expect(view.root.findAllByType(PendingPurchasesSheet)).toHaveLength(0);
    const form = () => view.root.findByType(CreditCardFormModal).props;
    await act(async () => form().onChange({ ...form().form, name: 'Nequi Oro', creditLimit: '1000000' }));
    await act(async () => form().onSave());
    expect(boxes(view).map(box => box.props.accessibilityState.checked)).toEqual([false, false]);
    expect(confirmButton(view).props.disabled).toBe(true);
    const cafe = boxes(view).find(box => String(box.props.accessibilityLabel).startsWith('Café'))!;
    expect(cafe.props.accessibilityLabel).toContain('Tarjeta escrita: Nequi Oro Plus');
    await act(async () => cafe.props.onPress());
    expect(confirmButton(view).props.label).toBe('Asociar 1 compra');
    await act(async () => confirmButton(view).props.onPress());
    expect(view.root.findAllByType(PendingPurchasesSheet)).toHaveLength(0);
    expect(f.accountOf(two)).toBe(PENDING);
    expect(f.debtOf(f.accountOf(one))).toBe(3000);
  } finally { await act(async () => view.unmount()); f.native.close(); }
});

test('a toast that fails after the confirmation does not say that nothing was saved', async () => {
  const f = await setup();
  const id = await f.wait('Café', 'Visa Nueva');
  const purchases = (await f.transactionRepository.getTransactions()).filter(transaction => transaction.id === id);
  const card = (await f.accountRepository.getAccounts()).find(account => account.id === 'card')!;
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<PendingPurchasesSheet colorScheme="dark" database={f.database}
    onAssigned={() => { throw new Error('Toast unavailable'); }} onClose={() => undefined} request={{ card, purchases }} />); });
  try {
    await act(async () => boxes(view)[0]!.props.onPress());
    await act(async () => confirmButton(view).props.onPress());
    expect(alert).toHaveBeenLastCalledWith('SmartFin', expect.stringContaining('quedaron asociadas'));
    expect(f.accountOf(id)).toBe('card');
  } finally { await act(async () => view.unmount()); f.native.close(); }
});

describe('the pending notice in Movimientos', () => {
  async function openNotice(f: Awaited<ReturnType<typeof setup>>, name: string) {
    let view!: ReactTestRenderer;
    await act(async () => { view = create(<TransactionsScreen activeTheme="dark" database={f.database} onForceRefresh={() => undefined} />); });
    const withText = (text: string) => view.root.findAll(node => typeof node.props.onPress === 'function'
      && node.findAll(child => child.props.children === text).length > 0).at(-1)!;
    await act(async () => withText('🔔').props.onPress());
    await act(async () => withText(name).props.onPress());
    return view;
  }

  test('with a card of that name it asks to confirm instead of creating another; confirming closes the notice', async () => {
    const f = await setup();
    const id = await f.wait('Visa');
    const view = await openNotice(f, 'Visa');
    try {
      expect(view.root.findByType(CreditCardFormModal).props.visible).toBe(false);
      expect(view.root.findAllByType(Text).map(text => [text.props.children].flat().join('')).join('\n')).toContain('toca de nuevo el aviso');
      await act(async () => boxes(view)[0]!.props.onPress());
      await act(async () => confirmButton(view).props.onPress());
      expect([f.accountOf(id), f.debtOf('card'), f.notices()]).toEqual(['card', 3000, []]);
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });

  test('without it, it still opens the form with the name', async () => {
    const f = await setup();
    await f.wait('Café', 'Nequi Oro');
    const view = await openNotice(f, 'Nequi Oro');
    try {
      expect(view.root.findByType(CreditCardFormModal).props).toMatchObject({ visible: true, form: { name: 'Nequi Oro' } });
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });

  test('a purchase that was cancelled is not offered: the notice closes', async () => {
    const f = await setup();
    const { account } = await f.saveCard('Nequi Oro');
    f.native.exec(`UPDATE accounts SET status = 'closed' WHERE id = '${account.id}'`);
    const id = await f.wait('Café', 'Nequi Oro');
    f.native.exec(`UPDATE accounts SET status = 'active' WHERE id = '${account.id}'`);
    f.native.exec(`UPDATE transactions SET status = 'cancelled' WHERE id = '${id}'`);
    const view = await openNotice(f, 'Nequi Oro');
    try {
      expect(view.root.findAllByType(PendingPurchasesSheet)).toHaveLength(0);
      expect(f.notices()).toEqual([]);
    } finally { await act(async () => view.unmount()); f.native.close(); }
  });

  test('with two cards of that name it asks to choose in the movement; without purchases it closes the notice', async () => {
    const f = await setup();
    const id = await f.wait('Visa');
    const twin = await f.saveCard('VISA');
    let view = await openNotice(f, 'Visa');
    expect(alert).toHaveBeenLastCalledWith('Hay varias tarjetas con ese nombre', expect.any(String));
    expect(view.root.findAllByType(PendingPurchasesSheet)).toHaveLength(0);
    await act(async () => view.unmount());
    const stored = (await f.transactionRepository.getTransactions()).find(transaction => transaction.id === id)!;
    await f.save({ accountId: twin.account.id, amount: 3000, merchantName: 'Visa', operationType: 'Crédito', editingTransaction: stored });
    expect(f.notices()).toEqual(['Visa']);
    view = await openNotice(f, 'Visa');
    try { expect(f.notices()).toEqual([]); } finally { await act(async () => view.unmount()); f.native.close(); }
  });
});

test('creating a card from a movement being written confirms first and then returns to that movement', async () => {
  const f = await setup();
  await f.wait('Café', 'Nequi Oro Plus');
  let view!: ReactTestRenderer;
  // Each call is another tap on «new movement», the first one opens the form.
  const screen = () => <TransactionsScreen activeTheme="dark" database={f.database} initialDraft={{ action: 'create', accountId: '' }} onForceRefresh={() => undefined} />;
  await act(async () => { view = create(screen()); });
  try {
    const form = () => view.root.findByType(AddTransactionModal).props;
    const card = () => view.root.findByType(CreditCardFormModal).props;
    await act(async () => { form().setNewMerchant('Almuerzo'); form().setNewDate('2026-01-05'); });
    await act(async () => form().onCreateCreditCard());
    await act(async () => card().onChange({ ...card().form, name: 'Nequi Oro', creditLimit: '1000000' }));
    await act(async () => card().onSave());
    expect(form().visible).toBe(false);
    await act(async () => view.update(screen()));
    expect(form().visible).toBe(false);
    await act(async () => view.root.findByType(PendingPurchasesSheet).props.onClose());
    expect([form().visible, form().newMerchant, form().newDate]).toEqual([true, 'Almuerzo', '2026-01-05']);
    expect(f.debtOf(form().newAccount)).toBe(0);
  } finally { await act(async () => view.unmount()); f.native.close(); }
});
