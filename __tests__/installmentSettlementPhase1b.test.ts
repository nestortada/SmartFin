// Fase 1b.1B, decisión D4 → B (liquidación anticipada): a plan is settled from the first civil date t ≥ its purchase
// date on which the card's reconciled debt (Σ purchases − Σ payments up to t, exact cents) is ≤ 0. It then shows as
// complete and bills no installment in cycles that start after t. Derived, never stored: no `status` or
// `paid_installments` write and no migration. Pure helper tests plus real SQLite in Node (in memory), synthetic data.
// Accepts the 1b.1B reproductions of `creditCardInstallmentProgress.repro.ts` (early settlement and old `:82`).
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './reproductions/creditCardFixture';
import { installmentSettlementDates } from '../src/modules/creditCards/useCases/installmentSettlement';
import { reconcileCreditCardTransactions } from '../src/modules/creditCards/useCases/creditCardTransactionRelations';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { deleteCreditCard } from '../src/modules/creditCards/useCases/manageCreditCards';
import { deleteManualTransactionSafely } from '../src/modules/transactions/useCases/saveManualTransaction';

installFixedClock();
type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;
const day = (date: Date) => date.toISOString().slice(0, 10);

describe('installmentSettlementDates (pure)', () => {
  const purchase = (id: string, amount: number, date: string) => ({ id, amount, date });
  const payment = (amount: number, date: string) => ({ amount, date });

  test('the first end-of-day debt ≤ 0 on or after the purchase settles it; a later purchase keeps that date', () => {
    const settled = installmentSettlementDates(
      [purchase('tv', 600000, '2026-10-11'), purchase('fridge', 90000, '2026-12-11')],
      [payment(600000, '2026-10-15')],
    );
    expect([...settled]).toEqual([['tv', '2026-10-15']]);
  });

  test('payments that never bring the debt to 0 settle nothing; reaching 0 later settles every open purchase that day', () => {
    const purchases = [purchase('tv', 600000, '2026-10-11'), purchase('fridge', 90000.5, '2026-11-11')];
    expect(installmentSettlementDates(purchases, [payment(500000, '2026-10-20'), payment(190000, '2026-11-20')]).size).toBe(0);
    expect([...installmentSettlementDates(purchases, [payment(500000, '2026-10-20'), payment(190000.5, '2026-11-20')])])
      .toEqual([['tv', '2026-11-20'], ['fridge', '2026-11-20']]);
  });

  test('a payment on the purchase day counts (end of day); one cent short does not', () => {
    expect([...installmentSettlementDates([purchase('tv', 600000.01, '2026-10-11')], [payment(600000.01, '2026-10-11')])])
      .toEqual([['tv', '2026-10-11']]);
    expect(installmentSettlementDates([purchase('tv', 600000.01, '2026-10-11')], [payment(600000, '2026-10-11')]).size).toBe(0);
  });

  test('civil-day granularity: a full payment and a new purchase on the same day do not settle the earlier purchase that day', () => {
    // End of 2026-11-11: 600.000 + 90.000 − 600.000 = 90.000 > 0, although the debt touched 0 for some hours.
    expect(installmentSettlementDates([purchase('tv', 600000, '2026-10-11'), purchase('fridge', 90000, '2026-11-11')],
      [payment(600000, '2026-11-11')]).size).toBe(0);
  });

  test('editing the settling payment down recomputes: the purchase is no longer settled', () => {
    expect(installmentSettlementDates([purchase('tv', 600000, '2026-10-11')], [payment(599999.99, '2026-10-15')]).size).toBe(0);
  });

  test('a credit balance (earlier overpayment) that covers a new purchase settles it on its own date (rule of §2, literal)', () => {
    // Σ purchases − Σ payments is not clamped at 0: −100.000 before the purchase, −40.000 at the end of its day.
    expect([...installmentSettlementDates([purchase('old', 100000, '2026-09-01'), purchase('tv', 60000, '2026-10-11')],
      [payment(200000, '2026-09-15')])]).toEqual([['old', '2026-09-15'], ['tv', '2026-10-11']]);
  });

  test('an amount that is not exact to the cent settles nothing (previous behaviour kept)', () => {
    expect(installmentSettlementDates([purchase('tv', 600000.004, '2026-10-11')], [payment(700000, '2026-10-15')]).size).toBe(0);
    expect(installmentSettlementDates([purchase('tv', 600000, '2026-10-11')], [payment(600000.004, '2026-10-15')]).size).toBe(0);
  });
});

/** Charges each reconciled cycle bills, read from the reconciliation report (the statement source). */
async function billedCharges(f: Fixture, date: Date) {
  f.at(date);
  const report = await reconcileCreditCardTransactions({ ...f, currentDate: date });
  return report.statements.find(entry => entry.accountId === 'card')!.charges;
}

async function progress(f: Fixture, date: Date) {
  const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, date);
  return overview.cards.find(card => card.account.id === 'card')!.installments
    .map(({ merchantName, paidInstallments, pendingInstallments, progressRatio, settlement }) =>
      ({ merchantName, paidInstallments, pendingInstallments, progressRatio, settlement }));
}

/** 600.000 in 6 installments («Pagar deuda total» in cycle 1). */
async function settledInCycleOne(): Promise<Fixture> {
  const f = await creditCardFixture();
  await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
  await f.reconcile(CYCLE_DATES[0]!);
  await f.pay(600000, CYCLE_DATES[0]!, 'fullDebt');
  return f;
}

test('early full payment: cycles 2–6 bill nothing of the plan, debt stays 0, progress is complete and the stored plan is untouched', async () => {
  const f = await settledInCycleOne();
  try {
    const plansBefore = f.native.prepare('SELECT * FROM installment_purchases ORDER BY rowid').all();
    const billed: number[] = [];
    for (const [index, date] of CYCLE_DATES.slice(0, 6).entries()) {
      const charges = await billedCharges(f, date);
      if (index > 0) expect(charges).toEqual([]);
      billed.push(...charges.map(charge => charge.amount));
      expect((await f.card())?.debtBalance?.amount).toBe(0);
    }
    const statements = await f.statements();
    expect(statements.map(s => [s.statementStartDate, s.totalAmount, s.status])).toEqual([
      ['2026-09-21', 0, 'paid'], ['2026-10-21', 0, 'open'], ['2026-11-21', 0, 'open'],
      ['2026-12-21', 0, 'open'], ['2027-01-21', 0, 'open'], ['2027-02-21', 0, 'open']]);
    // Σ billed installments ≤ purchase total: only the cycle-1 installment was ever billed.
    expect(billed).toEqual([100000]);
    expect(await progress(f, CYCLE_DATES[5]!)).toEqual([{ merchantName: 'Televisor', paidInstallments: 6,
      pendingInstallments: 0, progressRatio: 1, settlement: { settledOn: day(CYCLE_DATES[0]!), early: true } }]);
    // D7: progress is derived; the stored plan row is never written.
    expect(f.native.prepare('SELECT * FROM installment_purchases ORDER BY rowid').all()).toEqual(plansBefore);
  } finally { f.native.close(); }
});

test('early full payment in cycle 1: the card can be closed in cycle 2 (promoted 1b.1B acceptance)', async () => {
  const f = await settledInCycleOne();
  try {
    await f.reconcile(CYCLE_DATES[1]!);
    await deleteCreditCard(f.creditCardRepository, 'card');
    expect((await f.card())?.status).toBe('closed');
  } finally { f.native.close(); }
});

test('installment by installment: debt and statements equal the pre-1b.1B values; progress completes only with the last payment', async () => {
  const f = await creditCardFixture();
  try {
    await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
    const debts: Array<number | undefined> = [];
    for (const [index, date] of CYCLE_DATES.slice(0, 6).entries()) {
      await f.reconcile(date);
      await f.pay(100000, date);
      debts.push((await f.card())?.debtBalance?.amount);
      if (index === 4) {
        // Before the last payment nothing is settled. 1b.1C (C-2): the progress counts the 4 installments whose cycle
        // closed before 2027-02-11 (it used to show the stored column, 0).
        expect(await progress(f, date)).toEqual([{ merchantName: 'Televisor', paidInstallments: 4,
          pendingInstallments: 2, progressRatio: 4 / 6, settlement: undefined }]);
      }
    }
    await f.reconcile(CYCLE_DATES[6]!);
    // Values captured from the code before 1b.1B (commit 1b84ae18) with this same scenario.
    expect(debts).toEqual([500000, 400000, 300000, 200000, 100000, 0]);
    expect((await f.statements()).map(s => [s.statementStartDate, s.totalAmount, s.status])).toEqual([
      ['2026-09-21', 0, 'paid'], ['2026-10-21', 0, 'paid'], ['2026-11-21', 0, 'paid'], ['2026-12-21', 0, 'paid'],
      ['2027-01-21', 0, 'paid'], ['2027-02-21', 0, 'paid'], ['2027-03-21', 0, 'open']]);
    // Old `creditCardInstallmentProgress.repro.ts:82`, adapted to the derived progress (D4 → B): a fully paid plan
    // reports no pending installments. Paid in its last cycle, it is not «pagada anticipadamente».
    expect(await progress(f, CYCLE_DATES[6]!)).toEqual([{ merchantName: 'Televisor', paidInstallments: 6,
      pendingInstallments: 0, progressRatio: 1, settlement: { settledOn: '2027-03-11', early: false } }]);
  } finally { f.native.close(); }
});

test('partial payments that never reach 0: statements and debt equal the pre-1b.1B values', async () => {
  const f = await creditCardFixture();
  try {
    await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
    await f.purchase(90000.5, 3, CYCLE_DATES[1]!, 'Nevera');
    const debts: Array<number | undefined> = [];
    for (const date of CYCLE_DATES.slice(0, 7)) {
      await f.reconcile(date);
      await f.pay(50000, date);
      debts.push((await f.card())?.debtBalance?.amount);
    }
    // Values captured from the code before 1b.1B (commit 1b84ae18) with this same scenario.
    expect(debts).toEqual([640000.5, 590000.5, 540000.5, 490000.5, 440000.5, 390000.5, 340000.5]);
    expect((await f.statements()).map(s => [s.statementStartDate, s.totalAmount, s.status])).toEqual([
      ['2026-09-21', 100000, 'pending'], ['2026-10-21', 80000.16, 'pending'], ['2026-11-21', 80000.16, 'pending'],
      ['2026-12-21', 80000.18, 'pending'], ['2027-01-21', 50000, 'pending'], ['2027-02-21', 50000, 'pending'],
      ['2027-03-21', 0, 'open']]);
    expect((await progress(f, CYCLE_DATES[6]!)).every(plan => plan.settlement === undefined)).toBe(true);
  } finally { f.native.close(); }
});

test('a new purchase after the settlement bills only its own installments; the settled plan stays settled', async () => {
  const f = await settledInCycleOne();
  try {
    await f.purchase(90000, 3, CYCLE_DATES[2]!, 'Nevera');
    const nevera = (await f.installments()).find(plan => plan.merchantName === 'Nevera')!;
    for (const date of CYCLE_DATES.slice(2, 5)) {
      expect((await billedCharges(f, date)).map(c => [c.transactionId, c.amount])).toEqual([[nevera.transactionId, 30000]]);
    }
    expect((await f.card())?.debtBalance?.amount).toBe(90000);
    const plans = await progress(f, CYCLE_DATES[4]!);
    expect(plans.find(plan => plan.merchantName === 'Televisor')?.settlement).toEqual({ settledOn: day(CYCLE_DATES[0]!), early: true });
    expect(plans.find(plan => plan.merchantName === 'Nevera')?.settlement).toBeUndefined();
  } finally { f.native.close(); }
});

test('deleting the settling payment reactivates the charges from the open cycle; stored past statements do not change', async () => {
  const f = await settledInCycleOne();
  try {
    await f.reconcile(CYCLE_DATES[1]!);
    f.at(CYCLE_DATES[2]!);
    const pastBefore = await f.statements();
    const payment = (await f.transactionRepository.getTransactions()).find(tx => tx.type === 'creditCardPayment')!;
    await deleteManualTransactionSafely({ ...f, accounts: await f.accountRepository.getAccounts(), transaction: payment });

    const charges = await billedCharges(f, CYCLE_DATES[2]!);
    expect(charges.map(c => [c.amount, c.installmentPosition])).toEqual([[100000, 3]]);
    expect((await f.card())?.debtBalance?.amount).toBe(600000);
    const statements = await f.statements();
    // Cycles 1 and 2 were stored before the deletion and are kept as they were; only cycle 3 is new.
    expect(statements.slice(0, 2)).toEqual(pastBefore);
    expect(statements[2]).toMatchObject({ statementStartDate: '2026-11-21', totalAmount: 100000, status: 'pending' });
    // No longer settled. 1b.1C (C-2): 2 installments billed (cycles closed on 2026-10-20 and 2026-11-20); it used to
    // show the stored column, 0.
    expect(await progress(f, CYCLE_DATES[2]!)).toEqual([{ merchantName: 'Televisor', paidInstallments: 2,
      pendingInstallments: 4, progressRatio: 2 / 6, settlement: undefined }]);
    // The remaining cycles bill installments 4–6; with cycle 1 (already billed) Σ billed stays ≤ the purchase total.
    const later: number[] = [];
    for (const date of CYCLE_DATES.slice(3, 6)) later.push(...(await billedCharges(f, date)).map(c => c.amount));
    expect(later).toEqual([100000, 100000, 100000]);
    expect(100000 + 100000 + later.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(600000);
  } finally { f.native.close(); }
});

test('editing the settling payment one cent down (real edit path) reactivates the charges from the open cycle', async () => {
  const f = await settledInCycleOne();
  try {
    await f.reconcile(CYCLE_DATES[1]!);
    f.at(CYCLE_DATES[2]!);
    const pastBefore = await f.statements();
    const payment = (await f.transactionRepository.getTransactions()).find(tx => tx.type === 'creditCardPayment')!;
    await f.save({ editingTransaction: payment, transactionType: 'creditCardPayment', accountId: 'bank', targetAccountId: 'card',
      amount: 599999.99, merchantName: 'Pago de tarjeta', transactionDate: payment.civilDate ?? payment.date.slice(0, 10),
      currentDate: CYCLE_DATES[2]!, now: CYCLE_DATES[2]! });

    const edited = (await f.transactionRepository.getTransactions()).find(tx => tx.id === payment.id)!;
    expect([edited.amount, edited.civilDate ?? edited.date.slice(0, 10)]).toEqual([599999.99, day(CYCLE_DATES[0]!)]);
    expect((await billedCharges(f, CYCLE_DATES[2]!)).map(c => [c.amount, c.installmentPosition])).toEqual([[100000, 3]]);
    expect((await f.card())?.debtBalance?.amount).toBe(0.01);
    expect((await f.statements()).slice(0, 2)).toEqual(pastBefore);
    expect((await progress(f, CYCLE_DATES[2]!))[0]?.settlement).toBeUndefined();
  } finally { f.native.close(); }
});

test('a plan the engine cannot schedule (card without closing day) keeps its legacy charge and, once paid, shows as complete', async () => {
  const f = await creditCardFixture();
  try {
    f.native.prepare("UPDATE accounts SET description = NULL WHERE id = 'card';").run();
    await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
    const before = (await billedCharges(f, CYCLE_DATES[0]!)).map(c => [c.amount, c.source]);
    expect(before).toEqual([[100000, 'legacyUnverified']]);
    await f.pay(600000, CYCLE_DATES[0]!);
    // The legacy rule bills only in the purchase cycle, on or before the settlement date: unchanged by D4 → B.
    expect((await billedCharges(f, CYCLE_DATES[0]!)).map(c => [c.amount, c.source])).toEqual(before);
    expect(await billedCharges(f, CYCLE_DATES[1]!)).toEqual([]);
    // Without a schedule «early» cannot be decided, so it is never claimed; progress follows rule (1) of D4 → B.
    expect(await progress(f, CYCLE_DATES[1]!)).toEqual([{ merchantName: 'Televisor', paidInstallments: 6,
      pendingInstallments: 0, progressRatio: 1, settlement: { settledOn: day(CYCLE_DATES[0]!), early: false } }]);
  } finally { f.native.close(); }
});

test('«early» boundary with 2 installments: settled in cycle 1 is early, settled in cycle 2 (its last) is not', async () => {
  const run = async (payCycle: number) => {
    const f = await creditCardFixture();
    try {
      await f.purchase(200000, 2, CYCLE_DATES[0]!, 'Bicicleta');
      await f.reconcile(CYCLE_DATES[payCycle]!);
      await f.pay(200000, CYCLE_DATES[payCycle]!, 'fullDebt');
      return (await progress(f, CYCLE_DATES[2]!))[0]?.settlement;
    } finally { f.native.close(); }
  };
  expect(await run(0)).toEqual({ settledOn: day(CYCLE_DATES[0]!), early: true });
  expect(await run(1)).toEqual({ settledOn: day(CYCLE_DATES[1]!), early: false });
});
