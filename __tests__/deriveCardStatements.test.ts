/**
 * D-U12, B1 (docs/fase-4/DISENO_EXTRACTOS.md): statements derived from the movements. The examples of §3 use
 * real SQLite in Node through the product's own save and payment; the properties use synthetic movements in
 * memory. Nothing here verifies Android.
 */
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));

import type { InstallmentPurchase } from '../src/modules/creditCards/types';
import { deriveCardStatements, remainingByDueDate, type DerivedCardStatements } from '../src/modules/creditCards/useCases/deriveCardStatements';
import { isCardDebtPayment, isCardDebtPurchase } from '../src/modules/creditCards/useCases/installmentSettlement';
import { serializeCreditCardVisualMetadata } from '../src/modules/creditCards/useCases/manageCreditCards';
import { creditCardFixture, installFixedClock } from './reproductions/creditCardFixture';

const noon = (day: string) => new Date(`${day}T17:00:00.000Z`);
/** `cycle remaining due state` of every cycle with something left, in pesos. */
const pending = (result: DerivedCardStatements | undefined) => result!.statements.filter(item => item.remainingCents > 0)
  .map(item => `${item.cycleEnd} ${item.remainingCents / 100} ${item.dueDate} ${item.state}`);
const current = (result: DerivedCardStatements | undefined) => pending(result).filter(line => !line.endsWith('future'));

describe('examples of the design, closing on day 20 and paying on day 5', () => {
  installFixedClock();
  type Step = [day: string, amount: number, installments?: number];
  const O = '2026-10-11';

  // Purchases have a number of installments; the steps without it are payments.
  test.each<[string, string, Step[], string[]]>([
    ['1 partial payment before the closing', '2026-10-26', [[O, 300000, 1], ['2026-10-15', 100000]], ['2026-10-20 200000 2026-11-05 due']],
    ['2 full payment before the closing', '2026-10-26', [[O, 300000, 1], ['2026-10-15', 300000]], []],
    ['3 partial payment after the closing', '2026-10-26', [[O, 300000, 1], ['2026-10-25', 100000]], ['2026-10-20 200000 2026-11-05 due']],
    ['4 full payment after the closing, no debt', '2026-10-26', [[O, 300000, 1], ['2026-10-25', 300000]], []],
    ['5 surplus on the open cycle', '2026-11-10', [[O, 300000, 1], ['2026-10-23', 150000, 1], ['2026-10-25', 400000]], ['2026-11-20 50000 2026-12-05 open']],
    ['6 surplus beyond the open cycle', '2026-10-26', [[O, 600000, 6], ['2026-10-25', 250000]], []],
    ['6b the same, next cycle', '2026-11-26', [[O, 600000, 6], ['2026-10-25', 250000]], ['2026-12-20 100000 2027-01-05 open']],
    ['6c the same, last cycle', '2027-03-26', [[O, 600000, 6], ['2026-10-25', 250000]],
      ['2026-12-20 100000 2027-01-05 overdue', '2027-01-20 100000 2027-02-05 overdue', '2027-02-20 100000 2027-03-05 overdue', '2027-03-20 50000 2027-04-05 due']],
    ['7 one installment after each closing', '2026-12-25', [[O, 600000, 6], ['2026-10-25', 100000], ['2026-11-25', 100000], ['2026-12-25', 100000]], ['2027-01-20 100000 2027-02-05 open']],
    ['8 overdue and open', '2026-11-10', [[O, 300000, 1], ['2026-11-10', 50000, 1]], ['2026-10-20 300000 2026-11-05 overdue', '2026-11-20 50000 2026-12-05 open']],
    ['9 payment with something overdue', '2026-11-12', [[O, 300000, 1], ['2026-11-10', 50000, 1], ['2026-11-12', 320000]], ['2026-11-20 30000 2026-12-05 open']],
    ['10 no activity', '2026-12-25', [[O, 600000, 6], ['2026-10-15', 100000]],
      ['2026-11-20 100000 2026-12-05 overdue', '2026-12-20 100000 2027-01-05 due', '2027-01-20 100000 2027-02-05 open']],
    ['11 purchase on the closing day', '2026-11-25', [['2026-10-20', 600000, 6]],
      ['2026-10-20 100000 2026-11-05 overdue', '2026-11-20 100000 2026-12-05 due', '2026-12-20 100000 2027-01-05 open']],
    ['12 empty cycle between', '2026-11-25', [[O, 300000, 1], ['2026-10-25', 300000], ['2026-11-25', 80000, 1]], ['2026-12-20 80000 2027-01-05 open']],
    ['13 C-1: never above the debt', '2026-11-11', [[O, 300000, 6], [O, 300000, 6], [O, 550000]], ['2026-11-20 50000 2026-12-05 open']],
    ['14 advance and a purchase months later', '2027-03-15', [[O, 600000, 6], ['2026-10-15', 300000], ['2027-03-11', 50000, 1]],
      ['2026-11-20 100000 2026-12-05 overdue', '2026-12-20 100000 2027-01-05 overdue', '2027-01-20 100000 2027-02-05 overdue', '2027-03-20 50000 2027-04-05 open']],
  ])('%s', async (_name, today, steps, expected) => {
    const f = await creditCardFixture();
    try {
      for (const [day, amount, installments] of steps) {
        await (installments ? f.purchase(amount, installments, noon(day)) : f.pay(amount, noon(day)));
      }
      f.at(noon(today));
      const card = (await f.card())!;
      const movements = await f.transactionRepository.getTransactions();

      const result = deriveCardStatements({
        card, today, installments: await f.installments(),
        purchases: movements.filter(item => isCardDebtPurchase(item, card.id)),
        payments: movements.filter(item => isCardDebtPayment(item, card.id)),
      });

      expect(current(result)).toEqual(expected);
      expect(result!.debtCents).toBe(card.debtBalance!.amount * 100);
      expect(sumOf(result!)).toBe(result!.debtCents);
    } finally { f.native.close(); }
  });
});

type Movement = { id: string; amount: number; date: string; installments?: number; localTime?: string };
const buy = (id: string, date: string, amount: number, installments = 1): Movement => ({ id, date, amount, installments });
const pay = (id: string, date: string, amount: number): Movement => ({ id, date, amount });
const sumOf = (result: DerivedCardStatements) =>
  result.statements.reduce((sum, item) => sum + item.remainingCents, result.unscheduledCents);

function derive(movements: Movement[], today: string, billing: { closingDay?: number; paymentDay?: number } = { closingDay: 20, paymentDay: 5 }) {
  const purchases = movements.filter(item => item.installments !== undefined);
  return deriveCardStatements({
    card: { description: serializeCreditCardVisualMetadata(billing) }, today, purchases,
    payments: movements.filter(item => item.installments === undefined),
    installments: purchases.filter(item => item.installments! > 1).map(item => ({
      transactionId: item.id, installmentCount: item.installments!, status: 'active', monthlyAmount: Math.round(item.amount / item.installments!),
    }) as InstallmentPurchase),
  });
}

describe('surplus with several plans', () => {
  const fridge = buy('fridge', '2026-10-11', 300000, 3);
  const tv = buy('tv', '2026-10-12', 600000, 6);

  test('it lowers the last month first, not the next one', () => {
    expect(pending(derive([fridge, tv, pay('p', '2026-10-25', 500000)], '2026-10-26'))).toEqual([
      '2026-12-20 200000 2027-01-05 future', '2027-01-20 100000 2027-02-05 future', '2027-02-20 100000 2027-03-05 future',
    ]);
  });

  test('within a month it lowers the most recent purchase first', () => {
    // Both end in December (100,000 + 50,000) and the surplus is 60,000: the whole 50,000 of `recent` and 10,000 of `old`.
    const old = buy('old', '2026-10-11', 300000, 3);
    const recent = buy('recent', '2026-10-12', 150000, 3);
    const result = derive([old, recent, pay('p', '2026-10-25', 360000)], '2026-10-26')!;
    expect(result.statements.at(-1)).toMatchObject({
      cycleEnd: '2026-12-20', charges: [{ transactionId: 'old', chargedCents: 9000000, remainingCents: 9000000 }],
    });
  });

  test('it does not lower a purchase made after the payment, even in the same open cycle', () => {
    const later = buy('later', '2026-10-28', 80000);
    expect(current(derive([fridge, tv, pay('p', '2026-10-25', 500000), later], '2026-10-29'))).toEqual(['2026-11-20 80000 2026-12-05 open']);
  });
});

describe('same day', () => {
  test('purchases count before payments, whatever their id', () => {
    const result = derive([pay('a', '2026-10-11', 100000), buy('b', '2026-10-11', 300000, 3)], '2026-10-11');
    // The payment covers October; as a credit balance it would have taken December.
    expect(pending(result)).toEqual(['2026-11-20 100000 2026-12-05 future', '2026-12-20 100000 2027-01-05 future']);
  });
});

describe('credit balance', () => {
  test('the first later purchase takes it, from its last installment', () => {
    const movements = [pay('p', '2026-10-15', 300000), buy('a', '2026-11-01', 400000, 4), buy('b', '2026-11-02', 70000)];
    const result = derive(movements, '2026-11-02')!;
    expect(result.debtCents).toBe(17000000);
    expect(pending(result)).toEqual(['2026-11-20 170000 2026-12-05 open']);
  });

  test('what the first purchase does not take goes to the next one', () => {
    const movements = [pay('p', '2026-10-15', 300000), buy('a', '2026-11-01', 200000), buy('b', '2026-11-25', 150000, 3)];
    expect(pending(derive(movements, '2026-11-26'))).toEqual(['2026-12-20 50000 2027-01-05 open']);
  });

  test('on the same day the first purchase is the earliest one, not the first registered', () => {
    const movements = [pay('p', '2026-10-15', 100000),
      { ...buy('a', '2026-11-01', 600000, 6), localTime: '18:00' }, { ...buy('b', '2026-11-01', 100000), localTime: '08:00' }];
    expect(current(derive(movements, '2026-11-02'))).toEqual(['2026-11-20 100000 2026-12-05 open']);
  });

  test('a purchase it covers completely leaves no debt and no amount', () => {
    const result = derive([pay('p', '2026-10-15', 300000), buy('a', '2026-11-01', 200000)], '2026-12-26')!;
    expect(result).toEqual({ debtCents: 0, unscheduledCents: 0, statements: [
      { cycleEnd: '2026-11-20', dueDate: '2026-12-05', charges: [{ transactionId: 'a', chargedCents: 20000000, remainingCents: 0 }],
        chargedCents: 20000000, remainingCents: 0, state: 'paid' }] });
  });
});

test('a settled plan bills nothing more, not even after a new purchase (D4 → B)', () => {
  const movements = [buy('a', '2026-10-11', 600000, 6), pay('p', '2026-10-25', 600000), buy('b', '2026-12-11', 50000)];
  expect(pending(derive(movements, '2026-12-12'))).toEqual(['2026-12-20 50000 2027-01-05 open']);
});

test('an installment a surplus removed is not a charge of its cycle; a paid one still is', () => {
  const result = derive([buy('a', '2026-10-11', 600000, 6), pay('p', '2026-10-25', 250000)], '2027-04-26')!;
  expect(result.statements.map(item => [item.cycleEnd, item.chargedCents / 100, item.state])).toEqual([
    ['2026-10-20', 100000, 'paid'], ['2026-11-20', 100000, 'paid'], ['2026-12-20', 100000, 'overdue'],
    ['2027-01-20', 100000, 'overdue'], ['2027-02-20', 100000, 'overdue'], ['2027-03-20', 50000, 'overdue'],
  ]);
});

test('two cycles with the same due date are added', () => {
  // The second installment of `b` falls in a future cycle: it is not due yet.
  const movements = [buy('a', '2027-02-10', 100000), buy('b', '2027-03-10', 80000, 2)];
  const result = derive(movements, '2027-03-15', { closingDay: 30, paymentDay: 31 })!;
  expect(pending(result)).toEqual(['2027-02-28 100000 2027-03-31 due', '2027-03-30 40000 2027-03-31 open', '2027-04-30 40000 2027-05-31 future']);
  expect(remainingByDueDate(result.statements)).toEqual([{ dueDate: '2027-03-31', remainingCents: 14000000 }]);
});

test('a cycle is open on its closing day, due on its due date and overdue the day after', () => {
  const state = (today: string) => derive([buy('a', '2026-10-11', 100000)], today)!.statements[0]!.state;
  expect(['2026-10-20', '2026-10-21', '2026-11-05', '2026-11-06'].map(state)).toEqual(['open', 'due', 'due', 'overdue']);
});

test('without a closing day a plan keeps its stored installment and the rest belongs to no cycle', () => {
  const unpaid = derive([buy('a', '2026-10-11', 600000, 6)], '2026-10-26', {})!;
  expect(unpaid.unscheduledCents).toBe(50000000);
  expect(pending(unpaid)).toEqual(['2026-10-31 100000 2026-11-25 open']);
  const result = derive([buy('a', '2026-10-11', 600000, 6), pay('p', '2026-10-25', 250000)], '2026-10-26', {})!;
  expect(result).toMatchObject({ debtCents: 35000000, unscheduledCents: 35000000 });
  expect(pending(result)).toEqual([]);
});

test.each<[string, Movement[], string]>([
  ['inexact purchase', [buy('a', '2026-10-11', 100.001)], '2026-10-26'],
  ['inexact payment', [buy('a', '2026-10-11', 100), pay('p', '2026-10-12', 0.001)], '2026-10-26'],
  ['negative purchase', [buy('a', '2026-10-11', -100)], '2026-10-26'],
  ['impossible date', [buy('a', '2026-02-30', 100)], '2026-10-26'],
  ['today with a time', [buy('a', '2026-10-11', 100)], '2026-10-26T17:00:00.000Z'],
])('%s gives no result, so the caller keeps the previous calculation', (_name, movements, today) => {
  expect(derive(movements, today)).toBeUndefined();
});

test('an inexact stored installment of a plan that cannot be scheduled gives no result', () => {
  expect(deriveCardStatements({
    card: { description: '' }, today: '2026-10-26', payments: [], purchases: [buy('a', '2026-10-11', 100000)],
    installments: [{ transactionId: 'a', installmentCount: 3, status: 'active', monthlyAmount: 33333.333 } as InstallmentPurchase],
  })).toBeUndefined();
});

describe('200 random histories, closing days 1 to 31', () => {
  let seed: number;
  beforeEach(() => { seed = 20261226; });
  const random = (limit: number) => (seed = (seed * 48271) % 2147483647) % limit;
  const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

  /** 40 movements over about 16 months. Without `overpay` no payment exceeds the debt of its day. */
  const history = (overpay: boolean) => {
    const movements: Movement[] = [];
    let [debt, date] = [0, '2024-01-05'];
    for (let index = 0; index < 40; index++) {
      date = addDays(date, random(25));
      if (random(3) === 0 && (overpay || debt > 0)) {
        const cents = 1 + random(overpay ? 90000000 : debt);
        debt -= cents;
        movements.push(pay(`m${index}`, date, cents / 100));
      } else {
        const cents = 100000 + random(90000000);
        debt += cents;
        movements.push(buy(`m${index}`, date, cents / 100, 1 + random(12)));
      }
    }
    return { movements, end: date, billing: { closingDay: 1 + random(31), paymentDay: 1 + random(31) } };
  };

  test('overdue + pending + future is the debt on any date', () => {
    for (let run = 0; run < 200; run++) {
      const { movements, end, billing } = history(run % 2 === 0);
      for (const today of ['2024-01-05', addDays('2024-01-05', random(480)), end, addDays(end, 400)]) {
        const known = movements.filter(item => item.date <= today);
        const debt = Math.max(0, known.reduce((sum, item) => sum + (item.installments ? 1 : -1) * Math.round(item.amount * 100), 0));
        const result = derive(known, today, billing)!;
        for (const { cycleEnd, dueDate, remainingCents, state } of result.statements) {
          expect(state === 'future' || state === 'open').toBe(cycleEnd >= today);
          expect(state === 'overdue').toBe(dueDate < today && remainingCents > 0);
        }
        expect([result.debtCents, sumOf(result)]).toEqual([debt, debt]);
        expect(result.statements.every(item => item.remainingCents >= 0 && item.remainingCents <= item.chargedCents)).toBe(true);
      }
    }
  });

  test('a purchase after the last payment is owed in full and changes no other amount', () => {
    for (let run = 0; run < 200; run++) {
      const { movements, end, billing } = history(false);
      const later = buy('later', addDays(end, 1 + random(40)), 1234.56, 1 + random(12));
      const byCycle = (items: Movement[]) => new Map(derive(items, later.date, billing)!.statements.map(item => [item.cycleEnd, item.remainingCents]));
      const [before, alone, both] = [byCycle(movements), byCycle([later]), byCycle([...movements, later])];
      for (const [cycle, cents] of both) expect(cents).toBe((before.get(cycle) ?? 0) + (alone.get(cycle) ?? 0));
    }
  });

  test('the input order does not change the result', () => {
    for (let run = 0; run < 200; run++) {
      const { movements, end, billing } = history(run % 2 === 0);
      const shuffled = movements.map(item => ({ item, key: random(1000000) })).sort((a, b) => a.key - b.key).map(({ item }) => item);
      expect(derive(shuffled, end, billing)).toEqual(derive(movements, end, billing));
    }
  });
});
