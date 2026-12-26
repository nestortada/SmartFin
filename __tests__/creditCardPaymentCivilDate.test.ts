// C6 (owner, 2026-12-26): every new card payment stores its civil date in America/Bogota. Before, it stored only the UTC
// instant, so from 19:00 it counted on the next day, and possibly in the next billing cycle, month or year.
// Real SQLite in Node (in memory), synthetic data only.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { creditCardFixture, installFixedClock } from './reproductions/creditCardFixture';
import { allocateCreditCardPaymentToPurchase, registerExtraordinaryInstallmentPayment } from '../src/modules/creditCards/useCases/extraordinaryInstallmentPayment';
import { serializeCreditCardVisualMetadata } from '../src/modules/creditCards/useCases/manageCreditCards';

installFixedClock();
type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;
type Row = Record<string, string | number | null>;

let f: Fixture;
beforeEach(async () => { f = await creditCardFixture(); });
afterEach(() => f.native.close());

const paymentRows = () => f.native.prepare(
  "SELECT id, date, civil_date, local_time, time_zone, date_precision FROM transactions WHERE type = 'creditCardPayment' ORDER BY created_at, id",
).all() as Row[];

const notesOf = (id: string) => (f.native.prepare('SELECT notes FROM transactions WHERE id = ?').all(id) as Row[])[0]!.notes;

const manual = (now: Date, changes: Parameters<Fixture['save']>[0] = {}) => f.save({
  transactionType: 'creditCardPayment', accountId: 'bank', targetAccountId: 'card', amount: 100000,
  merchantName: 'Pago', currentDate: now, now, ...changes,
});

/** Every route that creates a card payment. With `occurrence` (the form of Movimientos) the civil date was already stored. */
const ROUTES: Array<[string, (now: Date) => Promise<unknown>]> = [
  ['card payment', now => f.pay(100000, now)],
  ['full debt', now => f.pay(600000, now, 'fullDebt')],
  ['extraordinary payment', async now => registerExtraordinaryInstallmentPayment({
    accountRepository: f.accountRepository, creditCardRepository: f.creditCardRepository, transactionRepository: f.transactionRepository,
    cardAccountId: 'card', sourceAccountId: 'bank', paymentAmount: 100000, allocatedAmount: 100000, mode: 'unspecified',
    commandId: 'civil-date', installmentPurchaseId: (await f.installments())[0]!.id, currentDate: now,
  })],
  ['manual movement without a date', now => manual(now)],
  ['manual movement with an instant', now => manual(new Date('2026-10-11T17:00:00.000Z'), { transactionDate: now })],
];

/** UTC instant, civil day and local time around the change of the UTC day. */
const INSTANTS: Array<[string, string, string]> = [
  ['2026-10-20T23:59:00.000Z', '2026-10-20', '18:59'],
  ['2026-10-21T00:00:00.000Z', '2026-10-20', '19:00'],
  ['2026-11-01T00:00:00.000Z', '2026-10-31', '19:00'],
  ['2026-12-31T23:59:00.000Z', '2026-12-31', '18:59'],
  ['2027-01-01T00:00:00.000Z', '2026-12-31', '19:00'],
  ['2027-01-01T04:59:00.000Z', '2026-12-31', '23:59'],
  ['2027-01-01T05:00:00.000Z', '2027-01-01', '00:00'],
];

describe.each(ROUTES)('%s', (_route, pay) => {
  test.each(INSTANTS)('%s is stored on %s at %s', async (instant, day, time) => {
    await f.purchase(600000, 6, new Date('2026-10-11T17:00:00.000Z'));
    f.at(new Date(instant));
    await pay(new Date(instant));
    expect(paymentRows()).toEqual([{
      id: expect.any(String), date: instant, civil_date: day, local_time: time, time_zone: 'America/Bogota', date_precision: 'dateTime',
    }]);
  });
});

test.each(['2026-10-20T23:59:00.000Z', '2026-10-21T00:00:00.000Z'])('a payment on the closing day at %s lowers the statement of that day', async instant => {
  await f.purchase(300000, 1, new Date('2026-10-11T17:00:00.000Z'));
  await f.purchase(600000, 6, new Date('2026-10-11T17:00:00.000Z'), 'Televisor');
  await f.pay(100000, new Date(instant));
  expect(await f.statements()).toEqual([
    { statementStartDate: '2026-09-21', statementEndDate: '2026-10-20', totalAmount: 300000, status: 'pending' },
  ]);
  expect((await f.card())?.debtBalance?.amount).toBe(800000);
});

test('at 19:00 on 31 December, closing day 31, the payment lowers the statement of December', async () => {
  f.native.prepare('UPDATE accounts SET description = ? WHERE id = ?').run(serializeCreditCardVisualMetadata({ closingDay: 31, paymentDay: 15 }), 'card');
  await f.purchase(300000, 1, new Date('2026-12-11T17:00:00.000Z'));
  await f.pay(100000, new Date('2027-01-01T00:00:00.000Z'));
  expect(await f.statements()).toEqual([
    { statementStartDate: '2026-12-01', statementEndDate: '2026-12-31', totalAmount: 200000, status: 'pending' },
  ]);
});

test('an edit of the text of a new payment keeps its date columns', async () => {
  await f.purchase(600000, 6, new Date('2026-10-11T17:00:00.000Z'));
  await f.pay(100000, new Date('2026-10-21T00:00:00.000Z'));
  const before = paymentRows();
  const editingTransaction = (await f.transactionRepository.getTransactions()).find(transaction => transaction.type === 'creditCardPayment')!;
  await manual(new Date('2026-10-25T17:00:00.000Z'), { editingTransaction, notes: 'Nota nueva' });
  expect(paymentRows()).toEqual(before);
  expect(notesOf(editingTransaction.id)).toContain('Nota nueva');
});

test('a day without a time stays a day', async () => {
  await manual(new Date('2026-10-11T17:00:00.000Z'), { transactionDate: '2026-10-10' });
  expect(paymentRows()).toMatchObject([{ date: '2026-10-10', civil_date: '2026-10-10', local_time: null, date_precision: 'date' }]);
});

test('the stored instant is precise to the minute, as in every movement with a time; the creation keeps the milliseconds', async () => {
  await f.purchase(600000, 6, new Date('2026-10-11T17:00:00.000Z'));
  await f.pay(100000, new Date('2026-10-21T00:00:45.123Z'));
  expect(f.native.prepare("SELECT date, civil_date, local_time, created_at FROM transactions WHERE type = 'creditCardPayment'").all()).toEqual([
    { date: '2026-10-21T00:00:00.000Z', civil_date: '2026-10-20', local_time: '19:00', created_at: '2026-10-21T00:00:45.123Z' },
  ]);
});

test('a date that is not valid is rejected before any write', async () => {
  const before = await f.snapshot();
  await expect(manual(new Date('2026-10-11T17:00:00.000Z'), { transactionDate: '2026/10/10' })).rejects.toThrow();
  expect(paymentRows()).toEqual([]);
  expect(await f.snapshot()).toEqual(before);
});

test('a payment saved before keeps its date columns and its allocation after another payment and after an edit of its text', async () => {
  await f.purchase(600000, 6, new Date('2026-10-11T17:00:00.000Z'));
  f.native.exec(`INSERT INTO transactions (id,account_id,target_account_id,amount,currency,description,merchant_name,date,type,direction,status,payment_method,created_at,updated_at)
    VALUES ('old','bank','card',50000,'COP','Pago','Pago','2026-10-13T00:30:15.123Z','creditCardPayment','outflow','posted','debit','2026-10-01','2026-10-01')`);
  const old = () => paymentRows().find(row => row.id === 'old');
  const before = old();
  await allocateCreditCardPaymentToPurchase({
    accountRepository: f.accountRepository, creditCardRepository: f.creditCardRepository, transactionRepository: f.transactionRepository,
    paymentTransactionId: 'old', installmentPurchaseId: (await f.installments())[0]!.id, allocatedAmount: 50000, mode: 'unspecified',
    commandId: 'old-payment', currentDate: new Date('2026-10-14T17:00:00.000Z'),
  });
  await f.pay(100000, new Date('2026-10-15T00:00:00.000Z'));
  expect(old()).toEqual(before);
  const editingTransaction = (await f.transactionRepository.getTransactions()).find(transaction => transaction.id === 'old')!;
  await manual(new Date('2026-10-16T17:00:00.000Z'), { editingTransaction, amount: 50000, notes: 'Nota nueva' });
  expect(old()).toEqual(before);
  expect(notesOf('old')).toContain('Nota nueva');
  expect(f.native.prepare('SELECT status FROM installment_allocations').all()).toEqual([{ status: 'active' }]);
});
