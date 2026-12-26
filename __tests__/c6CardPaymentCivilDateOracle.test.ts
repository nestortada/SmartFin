// Contract of helpers/c6CardPaymentCivilDate.ts, the approved C6 difference used by the historical suites: exact values,
// nothing else changes, and it fails instead of hiding anything it does not expect. Pure functions, no database.
import { cardPaymentWithC6, referenceWithC6 } from './helpers/c6CardPaymentCivilDate';

const row = (changes: Record<string, unknown> = {}) => ({
  id: 'p', type: 'creditCardPayment', amount: 1, account_id: 'bank', date: '2026-10-13T17:00:00.000Z',
  civil_date: null, local_time: null, time_zone: null, date_precision: null, ...changes,
});

test.each([
  ['2026-10-13T23:59:00.000Z', '2026-10-13', '18:59'],
  ['2026-10-14T00:00:00.000Z', '2026-10-13', '19:00'],
  ['2026-11-01T04:59:00.000Z', '2026-10-31', '23:59'],
  ['2027-01-01T00:00:00.000Z', '2026-12-31', '19:00'],
])('%s is %s %s in Bogota, in SQL rows and domain objects', (date, day, time) => {
  expect(cardPaymentWithC6(row({ date }))).toEqual(row({ date, civil_date: day, local_time: time, time_zone: 'America/Bogota', date_precision: 'dateTime' }));
  const payment = { type: 'creditCardPayment', accountId: 'bank', date };
  expect(cardPaymentWithC6(payment)).toEqual({ ...payment, civilDate: day, localTime: time, timeZone: 'America/Bogota', datePrecision: 'dateTime' });
});

test('only new card payments change, in a copy: other movements and payments the app did not create stay as recorded', () => {
  const others = [row({ type: 'expense' }), row({ type: 'income' }), row({ date: '2026-10-13' }),
    row({ date: '2026-10-09', civil_date: '2026-10-09', date_precision: 'date' }), row({ id: 'raw-payment' })];
  const reference = { steps: [{ transactions: [...others, row()] }], debt: 1 };
  const before = JSON.stringify(reference);
  expect(referenceWithC6(reference)).toEqual({ steps: [{ transactions: [...others, cardPaymentWithC6(row())] }], debt: 1 });
  expect(JSON.stringify(reference)).toBe(before);
});

test('it fails when the reference is not what C6 replaces', () => {
  for (const field of ['civil_date', 'local_time', 'time_zone', 'date_precision'])
    expect(() => referenceWithC6([row({ [field]: 'x' })])).toThrow('already records');
  expect(() => referenceWithC6([row({ date: '2026-10-13T17:00:15.123Z' })])).toThrow('to the minute');
  expect(() => referenceWithC6([row({ type: 'expense' })])).toThrow('no card payment');
  expect(() => cardPaymentWithC6(row({ type: 'expense' }))).toThrow('only applies');
});
