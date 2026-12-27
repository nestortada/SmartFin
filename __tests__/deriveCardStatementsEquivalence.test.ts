// Option A (owner, 2026-12-26): the faster deriveCardStatements returns exactly what the B1 version returned, for random
// synthetic histories. The reference is a frozen copy; the seed is fixed, so a failure can be repeated.
import { serializeCreditCardVisualMetadata } from '../src/modules/creditCards/useCases/manageCreditCards';
import { deriveCardStatements } from '../src/modules/creditCards/useCases/deriveCardStatements';
import type { InstallmentPurchase } from '../src/modules/creditCards/types';
import { deriveCardStatements as deriveCardStatementsB1 } from './helpers/deriveCardStatementsB1';

jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));

type Input = Parameters<typeof deriveCardStatements>[0];
type Movement = Input['purchases'][number];

function generator(seed: number) {
  let state = seed;
  const below = (limit: number) => (state = (state * 48271) % 2147483647) % limit;
  return { below, chance: (percent: number) => below(100) < percent, pick: <T>(items: readonly T[]) => items[below(items.length)]! };
}

const dayAt = (offset: number) => new Date(Date.UTC(2024, 0, 1 + offset)).toISOString().slice(0, 10);

/** `payPercent` is what each payment covers of the debt so far: above 100 it leaves a credit balance. */
function history(seed: number, { closingDay, payPercent, movements = 60, days = 700 }: {
  closingDay?: number; payPercent: number; movements?: number; days?: number;
}): Input {
  const { below, chance, pick } = generator(seed);
  const purchases: Movement[] = [];
  const payments: Movement[] = [];
  const installments: InstallmentPurchase[] = [];
  let debt = 0;
  for (let index = 0; index < movements; index++) {
    // Few different days, so that same-day ties and closing-day purchases are common.
    const date = dayAt(Math.floor((index * days) / movements / 60) * 60 + below(12) * 5);
    const id = `tx-${below(1000)}-${index}`;
    const base = chance(15) ? { id, date: `${date}T0${below(10)}:30:00.000Z` }
      : { id, date, civilDate: date, localTime: chance(50) ? `${10 + below(4)}:00` : undefined };
    if (chance(30)) {
      const paid = Math.max(0, Math.round((debt * payPercent * (50 + below(100))) / 10000));
      payments.push({ ...base, amount: paid / 100 });
      debt -= paid;
      continue;
    }
    // Down to a few cents: fewer cents than installments is a plan the engine rejects.
    const cents = chance(8) ? below(12) : 100 + below(50000000);
    purchases.push({ ...base, amount: cents / 100 });
    debt += cents;
    if (chance(55)) {
      installments.push({
        transactionId: id, installmentCount: pick([1, 2, 3, 6, 12, 24, 36, 48, 0, 2.5, 361]),
        status: chance(90) ? 'active' : 'cancelled', monthlyAmount: below(3000000) / 100,
      } as InstallmentPurchase);
    }
  }
  const shuffled = <T>(items: T[]) => items.map(item => ({ item, order: below(1e6) })).sort((a, b) => a.order - b.order).map(({ item }) => item);
  return {
    card: { description: serializeCreditCardVisualMetadata({ closingDay, paymentDay: chance(80) ? 1 + below(31) : undefined }) },
    purchases: shuffled(purchases), payments: shuffled(payments), installments: shuffled(installments), today: dayAt(below(days + 60)),
  };
}

/** Same values, same order of cycles and charges, same keys. */
function expectSame(input: Input) {
  const before = JSON.stringify(input);
  const expected = deriveCardStatementsB1(input);
  const actual = deriveCardStatements(input);
  expect(actual).toStrictEqual(expected);
  expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
  expect(JSON.stringify(input)).toBe(before);
  return expected;
}

const paidAhead = ({ purchases, payments }: Input) => {
  const sum = (items: readonly Movement[]) => items.reduce((total, item) => total + Math.round(item.amount * 100), 0);
  return sum(payments) > sum(purchases);
};

/** Days with purchases and payments, where the order inside the day matters. */
const mixedDays = ({ purchases, payments }: Input) => {
  const days = new Set(purchases.map(item => item.civilDate));
  return payments.filter(item => item.civilDate && days.has(item.civilDate)).length;
};

describe.each([
  ['closing day 20', () => 20],
  ['closing days 28 to 31', (seed: number) => 28 + (seed % 4)],
  ['any closing day', (seed: number) => 1 + (seed % 31)],
  ['no closing day', () => undefined],
])('%s', (_name, closingDay) => {
  test.each([['part of the debt', 60], ['the whole debt', 100], ['more than the debt: credit balance', 180]])('payments of %s', (_label, payPercent) => {
    let compared = 0;
    let withCredit = 0;
    let withMixedDays = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const input = history(seed * 7919, { closingDay: closingDay(seed), payPercent });
      const result = expectSame(input);
      if (result && result.statements.length > 5) compared++;
      if (paidAhead(input)) withCredit++;
      if (mixedDays(input) > 0) withMixedDays++;
    }
    // The histories really have statements, same-day ties and, when asked for, a credit balance left at the end.
    expect(compared).toBeGreaterThan(90);
    expect(withMixedDays).toBeGreaterThan(90);
    if (payPercent > 100) expect(withCredit).toBeGreaterThan(20);
  });
});

test.each([20, undefined])('a long history of 3.000 movements over 20 years (closing day %s)', closingDay => {
  expect(expectSame(history(20261226, { closingDay, payPercent: 110, movements: 3000, days: 7300 }))!.statements.length).toBeGreaterThan(200);
});

describe('inputs outside the usual', () => {
  const plan = (changes: Partial<InstallmentPurchase>) =>
    [{ transactionId: 'a', installmentCount: 3, status: 'active', monthlyAmount: 1000, ...changes } as InstallmentPurchase];
  const movement = (changes: Partial<Movement> = {}) => [{ id: 'a', date: '2026-01-20', civilDate: '2026-01-20', amount: 3000, ...changes } as Movement];
  /** One purchase and no payments, so that nothing hides how it is split. */
  const input = (changes: Partial<Input>): Input => ({
    card: { description: serializeCreditCardVisualMetadata({ closingDay: 20, paymentDay: 5 }) },
    purchases: movement(), payments: [], installments: [], today: '2026-02-10', ...changes,
  });

  test.each<[string, Partial<Input>, 'empty' | 'undefined' | 'charges']>([
    ['nothing', { purchases: [] }, 'empty'],
    ['only a payment', { purchases: [], payments: movement() }, 'empty'],
    ['inexact amount', { purchases: movement({ amount: 10.005 }) }, 'undefined'],
    ['negative amount', { purchases: movement({ amount: -1 }) }, 'undefined'],
    ['invalid date', { purchases: movement({ date: '2026-02-30', civilDate: '2026-02-30' }) }, 'undefined'],
    ['invalid payment date', { payments: movement({ date: 'x', civilDate: undefined }) }, 'undefined'],
    ['invalid today', { today: '2026-13-01' }, 'undefined'],
    ['inexact stored installment of a rejected plan', { installments: plan({ installmentCount: 500, monthlyAmount: 0.001 }) }, 'undefined'],
    ['blank id', { purchases: movement({ id: ' ' }), installments: plan({ transactionId: ' ' }) }, 'charges'],
    ['stored installment of a rejected plan', { installments: plan({ installmentCount: 500 }) }, 'charges'],
    ['negative stored installment of a rejected plan', { installments: plan({ installmentCount: 500, monthlyAmount: -5 }) }, 'charges'],
    ['installment count that is not a number', { installments: plan({ installmentCount: Number.NaN }) }, 'charges'],
    ['as many cents as installments', { purchases: movement({ amount: 0.03 }), installments: plan({}) }, 'charges'],
    ['one cent less than installments', { purchases: movement({ amount: 0.02 }), installments: plan({}) }, 'charges'],
    ['the longest plan', { installments: plan({ installmentCount: 360 }) }, 'charges'],
    ['one more than the longest plan', { installments: plan({ installmentCount: 361 }) }, 'charges'],
    ['installments past year 9999', { purchases: movement({ date: '9999-11-05', civilDate: '9999-11-05' }), installments: plan({ installmentCount: 6 }) }, 'charges'],
  ])('%s', (_name, changes, kind) => {
    const result = expectSame(input(changes));
    const charged = result && (result.statements.length > 0 || result.unscheduledCents > 0);
    expect(result === undefined ? 'undefined' : charged ? 'charges' : 'empty').toBe(kind);
  });
});
