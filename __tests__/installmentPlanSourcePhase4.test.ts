// Stage 4.2B, risk 31: the installments of a purchase come from its saved plan (installment_purchases), never from the text of
// its note. Without a plan, the note only fills the form, where the user sees and edits it. Synthetic data, real SQLite in Node.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn() }));
import { registerExtraordinaryInstallmentPayment } from '../src/modules/creditCards/useCases/extraordinaryInstallmentPayment';
import { getManualTransactionFormOptions, updateTransactionQuickly } from '../src/modules/transactions/useCases';
import { financialIntegrityFixture, FINANCIAL_TEST_DATE } from './helpers/financialIntegrityFixture';

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate', 'setTimeout'] });
  jest.setSystemTime(FINANCIAL_TEST_DATE);
});
afterEach(() => jest.useRealTimers());

type Fixture = Awaited<ReturnType<typeof financialIntegrityFixture>>;
async function purchase(installmentCountInput: string, notes?: string) {
  const f = await financialIntegrityFixture({ managed: true });
  const { transaction } = await f.save({ accountId: 'card', installmentCountInput, operationType: 'Crédito' });
  if (notes) f.native.prepare('UPDATE transactions SET notes = ? WHERE id = ?').run(notes, transaction.id);
  return { f, id: transaction.id };
}
const read = async (f: Fixture, id: string) => (await f.transactionRepository.getTransactions()).find(item => item.id === id)!;
const plans = (f: Fixture) => f.native.prepare('SELECT installment_count AS count, paid_installments AS paid FROM installment_purchases').all();
const quick = (f: Fixture, id: string, operationType: 'Crédito' | 'Débito') =>
  updateTransactionQuickly(f, id, { kind: 'paymentMethod', operationType });

describe('the form reads the saved plan', () => {
  test.each([
    ['several installments', '6', undefined, '6', ''],
    ['several installments and an old note', '6', 'Crédito • Mercado | Cuotas: 3', '6', ''],
    ['several installments and a note repeated by earlier edits', '6', 'Crédito • Mercado | Cuotas: 3 | Sin intereses: 3 | Cuotas: 6 | Sin intereses: 2', '6', '2'],
    ['a plan with fewer installments than the interest-free ones of the note', '3', 'Crédito • Mercado | Cuotas: 6 | Sin intereses: 6', '3', ''],
    ['one installment, without a plan', '1', undefined, '1', ''],
    ['no plan and an old note', '1', 'Crédito • Mercado | Cuotas: 12 | Sin intereses: 3', '12', '3'],
    ['no plan and a repeated note', '1', 'Crédito • Mercado | Cuotas: 3 | Cuotas: 12', '12', ''],
  ])('acceptance: %s', async (_label, count, notes, installmentCount, interestFreeInstallmentCount) => {
    const { f, id } = await purchase(count, notes);
    try {
      expect(await getManualTransactionFormOptions(f, await read(f, id)))
        .toEqual({ installmentCount, interestFreeInstallmentCount, transferTaxCharged: false });
    } finally { f.native.close(); }
  });
});

describe('the quick change of payment method reads the saved plan', () => {
  test.each([
    ['an old note', 'Crédito • Mercado | Cuotas: 12 | Sin intereses: 3'],
    ['a repeated note', 'Crédito • Mercado | Cuotas: 3 | Cuotas: 12'],
  ])('acceptance: without a plan, %s never creates one and keeps its text', async (_label, notes) => {
    const { f, id } = await purchase('1', notes);
    try {
      const before = await f.snapshot();
      await quick(f, id, 'Crédito');
      expect(plans(f)).toEqual([]);
      expect(await f.snapshot()).toEqual(before);
      expect((await read(f, id)).notes).toBe(notes);
    } finally { f.native.close(); }
  });

  test('acceptance: a debit with an old note does not become a purchase in installments', async () => {
    const f = await financialIntegrityFixture({ managed: true });
    try {
      const { transaction } = await f.save();
      f.native.prepare('UPDATE transactions SET notes = ? WHERE id = ?').run('Débito • Mercado | Cuotas: 12', transaction.id);
      await quick(f, transaction.id, 'Crédito');
      expect(plans(f)).toEqual([]);
      expect((await f.snapshot()).balances).toMatchObject({ bank: 1000000 });
    } finally { f.native.close(); }
  });

  test('acceptance: a plan keeps its count and its paid installments, and the repeated text of the note is written once', async () => {
    const { f, id } = await purchase('6', 'Crédito • Mercado | Cuotas: 3 | Cuotas: 3 | Sin intereses: 2');
    try {
      f.native.exec('UPDATE installment_purchases SET paid_installments = 1');
      await quick(f, id, 'Crédito');
      expect(plans(f)).toEqual([{ count: 6, paid: 1 }]);
      expect((await read(f, id)).notes).toBe('Crédito • Mercado | Cuotas: 6 | Sin intereses: 2');
    } finally { f.native.close(); }
  });

  test('acceptance: saving one installment removes every repeated text, so the form does not offer them again', async () => {
    const { f, id } = await purchase('6', 'Crédito • Mercado | Cuotas: 3 | Cuotas: 6');
    try {
      await updateTransactionQuickly(f, id, { installmentCount: 1, interestFreeCount: 0, kind: 'installments' });
      expect(plans(f)).toEqual([]);
      expect(await getManualTransactionFormOptions(f, await read(f, id))).toMatchObject({ installmentCount: '1' });
    } finally { f.native.close(); }
  });

  test('installments with an assigned payment: the plan is kept, and a change to debit is rejected without writing', async () => {
    const { f, id } = await purchase('6', 'Crédito • Mercado | Cuotas: 3');
    try {
      const { accountRepository, creditCardRepository, transactionRepository } = f;
      await registerExtraordinaryInstallmentPayment({
        accountRepository, creditCardRepository, transactionRepository, allocatedAmount: 50000, cardAccountId: 'card', commandId: 'command-1',
        currentDate: FINANCIAL_TEST_DATE, installmentPurchaseId: `installment-${id}`, mode: 'unspecified', paymentAmount: 50000, sourceAccountId: 'bank',
      });
      const state = async () => [plans(f), await f.snapshot(), f.native.prepare('SELECT * FROM installment_allocations').all()];
      const before = await state();
      expect(before[2]).toHaveLength(1);
      expect(await getManualTransactionFormOptions(f, await read(f, id))).toMatchObject({ installmentCount: '6' });
      await quick(f, id, 'Crédito');
      expect(await state()).toEqual(before);
      await expect(quick(f, id, 'Débito')).rejects.toThrow(/abonos extraordinarios imputados/);
      expect(await state()).toEqual(before);
    } finally { f.native.close(); }
  });
});
