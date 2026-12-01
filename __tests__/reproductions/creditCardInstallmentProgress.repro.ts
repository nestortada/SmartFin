// Phase 0 · 4.2 Installment progress and card closure. Synthetic in-memory SQLite only.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './creditCardFixture';
import { phase0Evidence } from './phase0Evidence';

installFixedClock();
const evidence = phase0Evidence('creditCardInstallmentProgress');

/** 600.000 in 6 installments; each cycle is queried and 100.000 is paid, until the debt is zero. */
async function payInstallmentByInstallment() {
  const f = await creditCardFixture();
  await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
  const steps = [];
  for (const date of CYCLE_DATES.slice(0, 6)) {
    await f.reconcile(date);
    const payment = await f.pay(100000, date);
    const [plan] = await f.installments();
    const billed = (await f.statements()).filter(s => s.status !== 'open').length;
    steps.push({ date: date.toISOString().slice(0, 10), paid: payment.paidAmount, remainingDebt: payment.remainingDebt,
      billedCycles: billed, paidInstallments: plan?.paidInstallments, planStatus: plan?.status });
  }
  return { f, steps };
}

test('ambiguous: billed installments, paid installments and stored progress are three different numbers', async () => {
  const { f, steps } = await payInstallmentByInstallment();
  try {
    const third = steps[2]!;
    // After three cycles: 300.000 paid (three installments' worth), the statements show one billed cycle with
    // charges (defect 4.1) and the stored progress says 0. Which one "paid installments" means is a product rule.
    expect(third).toMatchObject({ paid: 100000, remainingDebt: 300000, paidInstallments: 0 });
    evidence.billedVersusPaid = { status: 'ambiguous', observed: steps,
      note: 'Decide whether progress advances when an installment is billed, when a payment covers it (and in which order payments are allocated across purchases), or both.' };
  } finally { f.native.close(); }
});

// 1b.1 (D-B) moved the closure acceptance to `__tests__/creditCardClosurePhase1b.test.ts`. 1b.1B (D4 → B) promoted
// the early-settlement acceptances (no charges in cycles 2–6, closure in cycle 2) and the old `:82` acceptance, read
// from the derived progress, to `__tests__/installmentSettlementPhase1b.test.ts`, and removed their characterizations.
// 1b.1C (C-1, C-2) promoted the statement-cap and billed-progress acceptances (reproduced in 286eda18) to
// `__tests__/statementCapBilledProgressPhase1b.test.ts` and removed their characterizations.
