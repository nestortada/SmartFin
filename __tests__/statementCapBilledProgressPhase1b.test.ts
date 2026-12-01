// Fase 1b.1C, decisiones C-1 y C-2 (aprobadas 2026-11-30). Pure helper tests plus real SQLite in Node (in memory),
// synthetic data only.
// - C-1: a statement's pending total never exceeds the card's reconciled debt: max(0, min(charges − payments of the
//   cycle, debt)) in exact cents; the minimum payment uses it; charges with a capped total of 0 ⇒ «paid». Stored or
//   closed statements are not rewritten.
// - C-2: an active plan not settled shows «k de N cuotas facturadas», k = installments whose cycle already closed in
//   the engine calendar (D1/D2). Settled plans follow D4 → B. `paid_installments` is neither read nor written (D7).
// Accepts the 1b.1C reproductions of `creditCardInstallmentProgress.repro.ts` (commit 286eda18).
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './reproductions/creditCardFixture';
import { capStatementTotalAtDebt } from '../src/modules/creditCards/useCases/creditCardStatementCharges';
import { reconcileCreditCardTransactions } from '../src/modules/creditCards/useCases/creditCardTransactionRelations';
import { getCreditCardsOverview } from '../src/modules/creditCards/useCases/getCreditCardsOverview';
import { deleteCreditCard } from '../src/modules/creditCards/useCases/manageCreditCards';

installFixedClock();
type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;
const at = (date: string) => new Date(`${date}T17:00:00.000Z`);

describe('capStatementTotalAtDebt (pure, C-1)', () => {
  test('the debt caps the cycle total in exact cents; below the debt the total is returned unchanged', () => {
    expect(capStatementTotalAtDebt(100000, 50000)).toBe(50000);
    expect(capStatementTotalAtDebt(80000.16, 50000.05)).toBe(50000.05);
    expect(capStatementTotalAtDebt(0.3, 0.1)).toBe(0.1);
    expect(Object.is(capStatementTotalAtDebt(80000.18, 340000.5), 80000.18)).toBe(true);
    expect(Object.is(capStatementTotalAtDebt(50000, 50000), 50000)).toBe(true);
  });

  test('never negative: payments above the charges or a zero debt give 0 (never -0)', () => {
    expect(Object.is(capStatementTotalAtDebt(-450000, 50000), 0)).toBe(true);
    expect(Object.is(capStatementTotalAtDebt(100000, 0), 0)).toBe(true);
  });

  // Implementation choice pending the owner's confirmation (1b.1C report): outside the two-decimal contract C-1 is not
  // applied and the previous total is kept, as 1b.1B does for the settlement. D5 (1b.2) rejects such new amounts.
  test('an amount that is not exact to the cent keeps the previous total (no cap)', () => {
    expect(capStatementTotalAtDebt(100000, 50000.004)).toBe(100000);
    expect(capStatementTotalAtDebt(100000.004, 50000)).toBe(100000.004);
    expect(capStatementTotalAtDebt(-1.004, 50000)).toBe(0);
  });
});

type StatementRow = [start: string, total: number, minimum: number | undefined, status: string];

async function statementRows(f: Fixture): Promise<StatementRow[]> {
  return (await f.creditCardRepository.getStatements(['card']))
    .sort((a, b) => a.statementStartDate.localeCompare(b.statementStartDate))
    .map(s => [s.statementStartDate, s.totalAmount, s.minimumPaymentAmount, s.status]);
}

/** The statement written for the cycle of `date` right after reconciling it, with the debt at that moment. */
async function reconcileAndRead(f: Fixture, date: Date) {
  await f.reconcile(date);
  const rows = await statementRows(f);
  return { debt: (await f.card())?.debtBalance?.amount ?? 0, current: rows[rows.length - 1]! };
}

/** Every reconciled statement: total ≤ debt at write time, minimum ≤ total, and «pending» only with a total. */
function expectStatementInvariants(observed: { debt: number; current: StatementRow }[]) {
  for (const { debt, current: [, total, storedMinimum, status] } of observed) {
    expect(storedMinimum).toBeDefined();
    const minimum = storedMinimum!;
    expect(total).toBeLessThanOrEqual(debt);
    expect(minimum).toBeLessThanOrEqual(total);
    expect(total >= 0 && minimum >= 0).toBe(true);
    if (status === 'pending') expect(total).toBeGreaterThan(0);
  }
}

async function progress(f: Fixture, date: Date) {
  const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, date);
  return overview.cards.find(card => card.account.id === 'card')!.installments
    .map(({ merchantName, paidInstallments, pendingInstallments, progressRatio, settlement, progressSource }) =>
      ({ merchantName, paidInstallments, pendingInstallments, progressRatio, settlement, progressSource }));
}

describe('C-1: statement capped at the reconciled debt', () => {
  test('promoted acceptance: 2 × 300.000 in 6 installments and 550.000 paid in cycle 1 ⇒ cycle 2 asks 50.000, not 100.000', async () => {
    const f = await creditCardFixture();
    try {
      await f.purchase(300000, 6, CYCLE_DATES[0]!, 'Televisor');
      await f.purchase(300000, 6, CYCLE_DATES[0]!, 'Nevera');
      await f.reconcile(CYCLE_DATES[0]!);
      await f.pay(550000, CYCLE_DATES[0]!);
      const observed = [await reconcileAndRead(f, CYCLE_DATES[1]!), await reconcileAndRead(f, CYCLE_DATES[2]!)];
      // Debt as before 1b.1C (captured at 286eda18: 50.000); only the statement changes.
      expect(observed.map(entry => entry.debt)).toEqual([50000, 50000]);
      expect(await statementRows(f)).toEqual([
        ['2026-09-21', 0, 0, 'paid'], ['2026-10-21', 50000, 5000, 'pending'], ['2026-11-21', 50000, 5000, 'pending']]);
      expectStatementInvariants(observed);

      // Paying the 50.000 in cycle 2 settles both plans (D4 → B); cycle 3 no longer bills and the card can be closed.
      await f.pay(50000, CYCLE_DATES[2]!);
      const after = await reconcileAndRead(f, CYCLE_DATES[3]!);
      expect(after).toEqual({ debt: 0, current: ['2026-12-21', 0, 0, 'open'] });
      await deleteCreditCard(f.creditCardRepository, 'card');
      expect((await f.card())?.status).toBe('closed');
    } finally { f.native.close(); }
  });

  test('credit balance before the purchase (1b.1B pending item): installment 1 is no longer pending and the card can be closed (D-B)', async () => {
    const f = await creditCardFixture();
    try {
      const paymentDay = at('2026-09-10');
      f.at(paymentDay);
      await f.save({ transactionType: 'creditCardPayment', accountId: 'bank', targetAccountId: 'card', amount: 600000,
        merchantName: 'Pago anticipado', transactionDate: '2026-09-10', currentDate: paymentDay, now: paymentDay });
      await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
      const observed = await reconcileAndRead(f, CYCLE_DATES[0]!);
      // Before 1b.1C (captured at 286eda18) the cycle-1 statement was [100.000, 10.000, «pending»] with debt 0.
      expect(observed).toEqual({ debt: 0, current: ['2026-09-21', 0, 0, 'paid'] });
      expectStatementInvariants([observed]);
      await deleteCreditCard(f.creditCardRepository, 'card');
      expect((await f.card())?.status).toBe('closed');
    } finally { f.native.close(); }
  });

  test('a current statement stored without cap before 1b.1C is rewritten by the next reconciliation and no longer blocks closure', async () => {
    const f = await creditCardFixture();
    try {
      const paymentDay = at('2026-09-10');
      f.at(paymentDay);
      await f.save({ transactionType: 'creditCardPayment', accountId: 'bank', targetAccountId: 'card', amount: 600000,
        merchantName: 'Pago anticipado', transactionDate: '2026-09-10', currentDate: paymentDay, now: paymentDay });
      await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
      await f.reconcile(CYCLE_DATES[0]!);
      // The row as the code before 1b.1C wrote it for this open cycle (captured at 286eda18: 100.000, 10.000, pending).
      f.native.prepare(`UPDATE credit_card_statements SET total_amount = 100000, minimum_payment_amount = 10000,
        status = 'pending' WHERE account_id = 'card' AND statement_start_date = '2026-09-21';`).run();
      await expect(deleteCreditCard(f.creditCardRepository, 'card')).rejects.toThrow('subsanar');
      expect(await reconcileAndRead(f, CYCLE_DATES[0]!)).toEqual({ debt: 0, current: ['2026-09-21', 0, 0, 'paid'] });
      await deleteCreditCard(f.creditCardRepository, 'card');
      expect((await f.card())?.status).toBe('closed');
    } finally { f.native.close(); }
  });

  test('cap with cents end to end: 300.000,50 + 300.000 in 6 installments and 550.000 paid ⇒ cycle 2 asks the 50.000,50 debt', async () => {
    const f = await creditCardFixture();
    try {
      await f.purchase(300000.5, 6, CYCLE_DATES[0]!, 'Televisor');
      await f.purchase(300000, 6, CYCLE_DATES[0]!, 'Nevera');
      await f.reconcile(CYCLE_DATES[0]!);
      await f.pay(550000, CYCLE_DATES[0]!);
      const observed = await reconcileAndRead(f, CYCLE_DATES[1]!);
      // Cycle-2 charges are 50.000,08 + 50.000 = 100.000,08 (D2); the cap is the exact debt, the minimum round(5.000,05).
      const report = await reconcileCreditCardTransactions({ ...f, currentDate: CYCLE_DATES[1]! });
      expect(report.statements[0]!.charges.map(charge => charge.amount).sort((a, b) => a - b)).toEqual([50000, 50000.08]);
      expect(observed).toEqual({ debt: 50000.5, current: ['2026-10-21', 50000.5, 5000, 'pending'] });
      expectStatementInvariants([observed]);
    } finally { f.native.close(); }
  });

  test('outside the two-decimal contract (a 0,005 purchase) the debt is not exact and the total stays uncapped, as before', async () => {
    const f = await creditCardFixture();
    try {
      await f.purchase(300000, 6, CYCLE_DATES[0]!, 'Televisor');
      await f.purchase(300000, 6, CYCLE_DATES[0]!, 'Nevera');
      // 1b.2: D5 rejects a new 0,005 purchase, so it is mounted as the row and debt an older version left (SQL).
      f.native.prepare(`INSERT INTO transactions (id,amount,currency,description,merchant_name,date,civil_date,date_precision,
        account_id,type,direction,status,payment_method,created_at,updated_at) VALUES ('legacy-fraction',0.005,'COP','Fracción',
        'Fracción','2026-10-11','2026-10-11','date','card','expense','outflow','posted','credit','2026-10-11','2026-10-11')`).run();
      f.native.prepare("UPDATE accounts SET debt_balance_amount = debt_balance_amount + 0.005 WHERE id = 'card'").run();
      await f.reconcile(CYCLE_DATES[0]!);
      await f.pay(550000, CYCLE_DATES[0]!);
      const observed = await reconcileAndRead(f, CYCLE_DATES[1]!);
      // Cycle-2 charges are the same 100.000 of the promoted acceptance; without exact cents C-1 is not applied.
      expect(observed.current).toEqual(['2026-10-21', 100000, 10000, 'pending']);
      expect(observed.debt).toBeCloseTo(50000.005, 6);
    } finally { f.native.close(); }
  });

  test('installment by installment with two staggered plans: debt and statements equal the values before 1b.1C', async () => {
    const f = await creditCardFixture();
    try {
      await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
      const debts: number[] = [];
      const asked: StatementRow[] = [];
      const observed = [];
      for (const [index, date] of CYCLE_DATES.entries()) {
        if (index === 1) await f.purchase(90000, 3, date, 'Nevera');
        const read = await reconcileAndRead(f, date);
        observed.push(read);
        asked.push(read.current);
        if (read.current[1] > 0) await f.pay(read.current[1], date);
        debts.push((await f.card())?.debtBalance?.amount ?? NaN);
        if (index === 3) {
          // C-2 on two staggered plans (2027-01-11): Televisor 3 cycles closed, Nevera (bought 2026-11-11) 2.
          expect((await progress(f, date)).map(plan => [plan.merchantName, plan.paidInstallments, plan.pendingInstallments,
            plan.progressSource]).sort()).toEqual([['Nevera', 2, 1, 'billedCycles'], ['Televisor', 3, 3, 'billedCycles']]);
        }
      }
      // Captured from the code before 1b.1C (commit 286eda18) with this same scenario.
      expect(debts).toEqual([500000, 460000, 330000, 200000, 100000, 0, 0]);
      expect(asked).toEqual([
        ['2026-09-21', 100000, 10000, 'pending'], ['2026-10-21', 130000, 13000, 'pending'],
        ['2026-11-21', 130000, 13000, 'pending'], ['2026-12-21', 130000, 13000, 'pending'],
        ['2027-01-21', 100000, 10000, 'pending'], ['2027-02-21', 100000, 10000, 'pending'], ['2027-03-21', 0, 0, 'open']]);
      expect(await statementRows(f)).toEqual([
        ['2026-09-21', 0, 0, 'paid'], ['2026-10-21', 0, 0, 'paid'], ['2026-11-21', 0, 0, 'paid'], ['2026-12-21', 0, 0, 'paid'],
        ['2027-01-21', 0, 0, 'paid'], ['2027-02-21', 0, 0, 'paid'], ['2027-03-21', 0, 0, 'open']]);
      expectStatementInvariants(observed);
    } finally { f.native.close(); }
  });

  test('partial payments below the installment, new purchase with cents: debt and statements equal the values before 1b.1C', async () => {
    const f = await creditCardFixture();
    try {
      await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
      const debts: number[] = [];
      const observed = [];
      for (const [index, date] of CYCLE_DATES.entries()) {
        if (index === 2) await f.purchase(90000.5, 3, date, 'Nevera');
        observed.push(await reconcileAndRead(f, date));
        await f.pay(60000, date);
        debts.push((await f.card())?.debtBalance?.amount ?? NaN);
      }
      // Captured from the code before 1b.1C (commit 286eda18) with this same scenario.
      expect(debts).toEqual([540000, 480000, 510000.5, 450000.5, 390000.5, 330000.5, 270000.5]);
      expect(await statementRows(f)).toEqual([
        ['2026-09-21', 40000, 4000, 'pending'], ['2026-10-21', 40000, 4000, 'pending'],
        ['2026-11-21', 70000.16, 7000, 'pending'], ['2026-12-21', 70000.16, 7000, 'pending'],
        ['2027-01-21', 70000.18, 7000, 'pending'], ['2027-02-21', 40000, 4000, 'pending'], ['2027-03-21', 0, 0, 'open']]);
      expectStatementInvariants(observed);
    } finally { f.native.close(); }
  });
});

describe('C-2: progress counts the installments whose cycle closed', () => {
  test('promoted acceptance: 600.000 in 6 installments with 5 payments of 100.000 ⇒ 5 of 6 billed in cycle 6, not 0 / 6', async () => {
    const f = await creditCardFixture();
    try {
      await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
      const plansBefore = f.native.prepare('SELECT * FROM installment_purchases ORDER BY rowid').all();
      const seen = [];
      for (const date of CYCLE_DATES.slice(0, 5)) {
        await f.reconcile(date);
        seen.push((await progress(f, date))[0]!.paidInstallments);
        await f.pay(100000, date);
      }
      const expected = [{ merchantName: 'Televisor', paidInstallments: 5,
        pendingInstallments: 1, progressRatio: 5 / 6, settlement: undefined, progressSource: 'billedCycles' }];
      // Derived, so it does not depend on reconciling cycle 6 first.
      expect(await progress(f, CYCLE_DATES[5]!)).toEqual(expected);
      await f.reconcile(CYCLE_DATES[5]!);
      expect(seen).toEqual([0, 1, 2, 3, 4]);
      expect(await progress(f, CYCLE_DATES[5]!)).toEqual([{ merchantName: 'Televisor', paidInstallments: 5,
        pendingInstallments: 1, progressRatio: 5 / 6, settlement: undefined, progressSource: 'billedCycles' }]);
      expect((await f.card())?.debtBalance?.amount).toBe(100000);
      // D7: `paid_installments` (0 here) is neither read nor written; the stored plan row is untouched.
      expect(f.native.prepare('SELECT * FROM installment_purchases ORDER BY rowid').all()).toEqual(plansBefore);
    } finally { f.native.close(); }
  });

  test('a cycle counts once it has closed: on the closing date it is still open, the next day it is billed', async () => {
    const f = await creditCardFixture();
    try {
      await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
      const billed = async (date: string) => (await progress(f, at(date)))[0]!.paidInstallments;
      expect([await billed('2026-10-20'), await billed('2026-10-21'), await billed('2027-03-20'), await billed('2027-03-21')])
        .toEqual([0, 1, 5, 6]);
      // Bogotá civil date, not UTC: 03:00Z on the 21st is still the 20th in Bogotá (open); 05:00Z is the 21st.
      const billedAt = async (instant: string) => (await progress(f, new Date(instant)))[0]!.paidInstallments;
      expect([await billedAt('2026-10-21T03:00:00.000Z'), await billedAt('2026-10-21T05:00:00.000Z')]).toEqual([0, 1]);
      // All six cycles closed but the debt is not 0: billed, not settled.
      expect((await progress(f, at('2027-04-11')))[0]).toMatchObject({ paidInstallments: 6, pendingInstallments: 0,
        progressRatio: 1, settlement: undefined, progressSource: 'billedCycles' });
    } finally { f.native.close(); }
  });

  test('a settled plan keeps D4 → B (complete, «early» flag) and is not counted by cycles', async () => {
    const f = await creditCardFixture();
    try {
      await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
      await f.reconcile(CYCLE_DATES[0]!);
      await f.pay(600000, CYCLE_DATES[0]!, 'fullDebt');
      expect(await progress(f, CYCLE_DATES[2]!)).toEqual([{ merchantName: 'Televisor', paidInstallments: 6,
        pendingInstallments: 0, progressRatio: 1, settlement: { settledOn: '2026-10-11', early: true }, progressSource: undefined }]);
    } finally { f.native.close(); }
  });

  test('a plan whose purchase movement was cancelled keeps the previous progress (no billed count)', async () => {
    const f = await creditCardFixture();
    try {
      await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
      const [plan] = await f.installments();
      f.native.prepare("UPDATE transactions SET status = 'cancelled' WHERE id = ?;").run(plan!.transactionId);
      expect(await progress(f, CYCLE_DATES[2]!)).toEqual([{ merchantName: 'Televisor', paidInstallments: 0,
        pendingInstallments: 6, progressRatio: 0, settlement: undefined, progressSource: undefined }]);
    } finally { f.native.close(); }
  });

  test('a plan the engine cannot schedule (card without closing day) keeps the previous progress', async () => {
    const f = await creditCardFixture();
    try {
      f.native.prepare("UPDATE accounts SET description = NULL WHERE id = 'card';").run();
      await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
      await f.reconcile(CYCLE_DATES[0]!);
      await f.pay(100000, CYCLE_DATES[0]!);
      expect(await progress(f, CYCLE_DATES[3]!)).toEqual([{ merchantName: 'Televisor', paidInstallments: 0,
        pendingInstallments: 6, progressRatio: 0, settlement: undefined, progressSource: undefined }]);
    } finally { f.native.close(); }
  });
});
