// Phase 0 · 4.2 Installment progress and card closure. Synthetic in-memory SQLite only.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './creditCardFixture';
import { phase0Evidence } from './phase0Evidence';
import { getCreditCardsOverview } from '../../src/modules/creditCards/useCases/getCreditCardsOverview';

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

// ---- 1b.1C (C-1 tope del extracto, C-2 progreso por ciclos cerrados), aprobadas 2026-11-30 ----

/** Two purchases of 300.000 in 6 installments and a 550.000 payment in cycle 1; cycle 2 is reconciled. */
async function overpaidCycleOne() {
  const f = await creditCardFixture();
  await f.purchase(300000, 6, CYCLE_DATES[0]!, 'Televisor');
  await f.purchase(300000, 6, CYCLE_DATES[0]!, 'Nevera');
  await f.reconcile(CYCLE_DATES[0]!);
  await f.pay(550000, CYCLE_DATES[0]!);
  await f.reconcile(CYCLE_DATES[1]!);
  const cycleTwo = (await f.creditCardRepository.getStatements(['card']))
    .find(statement => statement.statementStartDate === '2026-10-21')!;
  return { f, debt: (await f.card())?.debtBalance?.amount, cycleTwo };
}

/** 600.000 in 6 installments, 100.000 paid in each of cycles 1–5; progress viewed in cycle 6. */
async function fivePaymentsProgress() {
  const f = await creditCardFixture();
  await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
  for (const date of CYCLE_DATES.slice(0, 5)) {
    await f.reconcile(date);
    await f.pay(100000, date);
  }
  const overview = await getCreditCardsOverview(f.creditCardRepository, f.transactionRepository, CYCLE_DATES[5]!);
  const [plan] = overview.cards[0]!.installments;
  return { f, plan: { paidInstallments: plan?.paidInstallments, pendingInstallments: plan?.pendingInstallments } };
}

test('characterization 1b.1C (C-1): the cycle-2 statement asks 100.000 while the card debt is 50.000', async () => {
  const { f, debt, cycleTwo } = await overpaidCycleOne();
  try {
    expect(debt).toBe(50000);
    expect([cycleTwo.totalAmount, cycleTwo.minimumPaymentAmount, cycleTwo.status]).toEqual([100000, 10000, 'pending']);
  } finally { f.native.close(); }
});

test.failing('acceptance 1b.1C (C-1): the cycle-2 statement is capped at the 50.000 debt', async () => {
  const { f, debt, cycleTwo } = await overpaidCycleOne();
  try {
    expect(debt).toBe(50000);
    expect([cycleTwo.totalAmount, cycleTwo.minimumPaymentAmount, cycleTwo.status]).toEqual([50000, 5000, 'pending']);
  } finally { f.native.close(); }
});

test('characterization 1b.1C (C-2): after five installment payments the progress still shows 0 / 6', async () => {
  const { f, plan } = await fivePaymentsProgress();
  try {
    expect(plan).toEqual({ paidInstallments: 0, pendingInstallments: 6 });
  } finally { f.native.close(); }
});

test.failing('acceptance 1b.1C (C-2): in cycle 6 the progress shows the 5 installments whose cycle closed', async () => {
  const { f, plan } = await fivePaymentsProgress();
  try {
    expect(plan).toEqual({ paidInstallments: 5, pendingInstallments: 1 });
  } finally { f.native.close(); }
});
