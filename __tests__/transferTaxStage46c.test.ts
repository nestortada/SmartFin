// Stage 4.6C (docs/fase-4/PLAN.md): the 4x1000 follows its transfer. Real SQLite in Node, synthetic data.
import { deleteManualTransactionSafely, updateTransactionQuickly } from '../src/modules/transactions/useCases';
import { reconcileCreditCardTransactions } from '../src/modules/creditCards/useCases';
import { registerExtraordinaryInstallmentPayment } from '../src/modules/creditCards/useCases/extraordinaryInstallmentPayment';
import { ActiveInstallmentAllocationError } from '../src/modules/creditCards/useCases/installmentAllocationReversal';
import { CLOSED_CARD_EDIT_MESSAGE } from '../src/modules/transactions/useCases/saveManualTransaction';
import { UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID } from '../src/modules/accounts/useCases/systemAccounts';
import type { SaveManualTransactionParams } from '../src/modules/transactions/useCases';
import { FINANCIAL_TEST_DATE, financialIntegrityFixture } from './helpers/financialIntegrityFixture';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));

const FOLLOWS = 'El 4x1000 sale de la misma cuenta que su transferencia: no se puede cambiar su cuenta, tipo ni forma de pago por separado. Para moverlo, edita la transferencia.';

/** 15.000 from «Banco» to «Destino» with its 4x1000 of 60, and a purchase of 9.000 so that the card has a debt of its own. */
async function setup() {
  const f = await financialIntegrityFixture({ managed: true });
  await f.save({ accountId: 'card', amount: 9000, merchantName: 'Compra', operationType: 'Crédito' });
  const { transaction: transfer } = await f.save({ amount: 15000, merchantName: 'Traslado', targetAccountId: 'target', transactionType: 'internalTransfer', transferTaxCharged: true });
  const all = (sql: string) => f.native.prepare(sql).all();
  const read = async (id: string) => (await f.transactionRepository.getTransactions()).find(tx => tx.id === id)!;
  const taxId = `${transfer.id}-4x1000`;
  const editTax = async (changes: Partial<SaveManualTransactionParams> = {}) => {
    const tax = await read(taxId);
    return f.save({ accountId: tax.accountId, amount: tax.amount, merchantName: 'Impuesto 4x1000', editingTransaction: tax, ...changes });
  };
  const editTransfer = async (changes: Partial<SaveManualTransactionParams> = {}) => f.save({ amount: 15000, merchantName: 'Traslado', targetAccountId: 'target',
    transactionType: 'internalTransfer', editingTransaction: await read(transfer.id), ...changes });
  const remove = async () => deleteManualTransactionSafely({ ...f, accounts: await f.accountRepository.getAccounts(), transaction: await read(transfer.id) });
  /** As earlier versions left it: the tax on the card, in installments or not, and the card reconciled. */
  const taxOnCard = async (installments = 1) => {
    f.native.exec(`UPDATE transactions SET account_id = 'card', payment_method = 'credit' WHERE id = '${taxId}';
      UPDATE accounts SET balance_amount = balance_amount + 60 WHERE id = 'bank'`);
    if (installments > 1) await updateTransactionQuickly(f, taxId, { kind: 'installments', installmentCount: installments, interestFreeCount: 0 });
    await reconcileCreditCardTransactions(f);
  };
  const everything = () => ['accounts', 'transactions', 'installment_purchases', 'installment_plan_revisions', 'installment_allocations'].map(table => all(`SELECT * FROM ${table} ORDER BY id`));
  return { ...f, taxId, transferId: transfer.id, all, editTax, editTransfer, remove, taxOnCard, everything };
}
const plans = (f: Awaited<ReturnType<typeof setup>>) => f.all(`SELECT id FROM installment_purchases WHERE transaction_id = '${f.taxId}'`);

test.each<[string, Partial<SaveManualTransactionParams>]>([
  ['to another account', { accountId: 'target' }],
  ['to a card', { accountId: 'card', operationType: 'Crédito' }],
  ['to a card that does not exist', { accountId: undefined, operationType: 'Crédito', creditCardHint: 'Otra' }],
  ['to an income', { transactionType: 'income' }],
  ['to a transfer', { transactionType: 'internalTransfer', targetAccountId: 'target', transferTaxCharged: true }],
])('the tax of a transfer does not move on its own %s, and nothing is written', async (_name, changes) => {
  const f = await setup();
  try {
    const before = f.everything();
    await expect(f.editTax(changes)).rejects.toThrow(FOLLOWS);
    expect(f.everything()).toEqual(before);
  } finally { f.native.close(); }
});

test('nor with the quick change of the list', async () => {
  const f = await setup();
  try {
    const before = f.everything();
    await expect(updateTransactionQuickly(f, f.taxId, { kind: 'paymentMethod', operationType: 'Crédito' })).rejects.toThrow(FOLLOWS);
    expect(f.everything()).toEqual(before);
  } finally { f.native.close(); }
});

test('what does not move it is still saved: its amount, name, category and date', async () => {
  const f = await setup();
  try {
    f.native.exec("INSERT INTO categories (id,name,type,macro_category,color) VALUES ('fees','Comisiones','expense','other','#ffffff')");
    await f.editTax({ amount: 61, merchantName: 'Gravamen', categoryId: 'fees', occurrence: { kind: 'date', date: '2026-10-05' } });
    expect(f.all(`SELECT amount, civil_date AS day, merchant_name AS name, category_id AS category, account_id AS account FROM transactions WHERE id = '${f.taxId}'`))
      .toEqual([{ amount: 61, day: '2026-10-05', name: 'Gravamen', category: 'fees', account: 'bank' }]);
    expect((await f.snapshot()).balances).toMatchObject({ bank: 984939, target: 15000 });
  } finally { f.native.close(); }
});

test('without its transfer it is an expense like any other', async () => {
  const f = await setup();
  try {
    f.native.exec(`DELETE FROM transactions WHERE id IN ('${f.transferId}', '${f.transferId}-in')`);
    await f.editTax({ accountId: 'target' });
    expect((await f.snapshot()).balances).toMatchObject({ bank: 985000, target: 14940 });
  } finally { f.native.close(); }
});

describe('a tax that was already on a card', () => {
  test('can go back to the account of its transfer', async () => {
    const f = await setup();
    try {
      await f.taxOnCard();
      expect((await f.snapshot()).debt).toBe(9060);
      await f.editTax({ accountId: 'bank', operationType: 'Débito' });
      expect(await f.snapshot()).toMatchObject({ debt: 9000, balances: { bank: 984940, target: 15000 } });
    } finally { f.native.close(); }
  });

  test.each([1, 3])('editing the transfer takes its debt off the card and leaves no plan (%i installments)', async installments => {
    const f = await setup();
    try {
      const { wealth } = await f.snapshot();
      await f.taxOnCard(installments);
      expect([(await f.snapshot()).debt, plans(f).length]).toEqual([9060, installments > 1 ? 1 : 0]);
      await f.editTransfer({ merchantName: 'Ahorro' });
      expect(await f.snapshot()).toMatchObject({ debt: 9000, wealth, balances: { bank: 984940, target: 15000 } });
      expect(plans(f)).toEqual([]);
    } finally { f.native.close(); }
  });

  test('so does taking the tax off the transfer', async () => {
    const f = await setup();
    try {
      await f.taxOnCard(3);
      await f.editTransfer({ transferTaxCharged: false });
      expect(await f.snapshot()).toMatchObject({ debt: 9000, balances: { bank: 985000, target: 15000 } });
      expect([plans(f), f.all(`SELECT id FROM transactions WHERE id = '${f.taxId}'`)]).toEqual([[], []]);
    } finally { f.native.close(); }
  });

  test.each([1, 3])('and deleting the transfer (%i installments)', async installments => {
    const f = await setup();
    try {
      await f.taxOnCard(installments);
      await f.remove();
      expect(await f.snapshot()).toMatchObject({ debt: 9000, wealth: 991000, balances: { bank: 1000000, target: 0 } });
      expect([plans(f), f.all('SELECT COUNT(*) AS rows FROM transactions')]).toEqual([[], [{ rows: 1 }]]);
    } finally { f.native.close(); }
  });

  test.each(['edit', 'delete'])('with a payment applied to its plan, to %s the transfer is rejected and nothing changes', async action => {
    const f = await setup();
    try {
      await f.taxOnCard(3);
      await registerExtraordinaryInstallmentPayment({ ...f, cardAccountId: 'card', installmentPurchaseId: (plans(f)[0] as { id: string }).id, sourceAccountId: 'bank',
        paymentAmount: 30, allocatedAmount: 30, mode: 'unspecified', commandId: 'cmd-1', currentDate: FINANCIAL_TEST_DATE });
      const before = f.everything();
      await expect(action === 'edit' ? f.editTransfer({ merchantName: 'Ahorro' }) : f.remove()).rejects.toBeInstanceOf(ActiveInstallmentAllocationError);
      expect(f.everything()).toEqual(before);
    } finally { f.native.close(); }
  });

  test.each([['edit', 984940], ['delete', 1000000]])('its debt also goes when the row says debit (%s)', async (action, bank) => {
    const f = await setup();
    try {
      await f.taxOnCard();
      f.native.exec(`UPDATE transactions SET payment_method = 'debit' WHERE id = '${f.taxId}'`);
      await reconcileCreditCardTransactions(f);
      expect((await f.snapshot()).debt).toBe(9060);
      await (action === 'edit' ? f.editTransfer({ merchantName: 'Ahorro' }) : f.remove());
      expect(await f.snapshot()).toMatchObject({ debt: 9000, balances: { bank } });
    } finally { f.native.close(); }
  });

  test('when taking its plan away fails, the edit of the transfer leaves nothing half done', async () => {
    const f = await setup();
    try {
      await f.taxOnCard(3);
      const before = f.everything();
      f.failOn('DELETE FROM installment_purchases');
      await expect(f.editTransfer({ merchantName: 'Ahorro' })).rejects.toThrow('Injected SQLite failure');
      expect(f.everything()).toEqual(before);
    } finally { f.native.close(); }
  });

  test('is still edited there while it does not move', async () => {
    const f = await setup();
    try {
      await f.taxOnCard();
      await f.editTax({ operationType: 'Crédito', amount: 61, merchantName: 'Gravamen' });
      expect(await f.snapshot()).toMatchObject({ debt: 9061, balances: { bank: 985000 } });
    } finally { f.native.close(); }
  });

  test('on a closed card keeps the message of the closed card', async () => {
    const f = await setup();
    try {
      await f.taxOnCard();
      f.native.exec("UPDATE accounts SET status = 'closed' WHERE id = 'card'");
      await expect(f.editTax({ operationType: 'Crédito', merchantName: 'Gravamen' })).rejects.toThrow(CLOSED_CARD_EDIT_MESSAGE);
    } finally { f.native.close(); }
  });

  test('waiting for its card, does not reach a real one through a written name', async () => {
    const f = await setup();
    try {
      await f.save({ accountId: undefined, amount: 100, merchantName: 'Otra compra', operationType: 'Crédito', creditCardHint: 'Otra' });
      f.native.exec(`UPDATE transactions SET account_id = '${UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID}', payment_method = 'credit', credit_card_hint = 'Otra' WHERE id = '${f.taxId}'`);
      const before = f.everything();
      await expect(f.editTax({ operationType: 'Crédito', creditCardHint: 'Visa' })).rejects.toThrow(FOLLOWS);
      expect(f.everything()).toEqual(before);
    } finally { f.native.close(); }
  });
});
