// Phase 0 · 4.2 Installment progress and card closure. Synthetic in-memory SQLite only.
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './creditCardFixture';
import { phase0Evidence } from './phase0Evidence';
import { deleteCreditCard } from '../../src/modules/creditCards/useCases/manageCreditCards';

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

async function closeResult(f: Awaited<ReturnType<typeof creditCardFixture>>) {
  try {
    await deleteCreditCard(f.creditCardRepository, 'card');
    return { closed: true, status: (await f.card())?.status };
  } catch (error) {
    return { closed: false, message: (error as Error).message };
  }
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

// 1b.1 (D-B) moved the closure acceptance to `__tests__/creditCardClosurePhase1b.test.ts` and removed its two
// closure characterizations. Still open for 1b.1B (D4 → B): an early full payment leaves the next cycle's scheduled
// installment as a pending statement, which keeps blocking the closure although the reconciled debt is 0.
test('characterization (1b.1B): a full payment in cycle 1 still blocks the closure in cycle 2 through the scheduled statement', async () => {
  const f = await creditCardFixture();
  try {
    await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
    await f.reconcile(CYCLE_DATES[0]!);
    const payment = await f.pay(600000, CYCLE_DATES[0]!, 'fullDebt');
    expect(payment).toMatchObject({ paidAmount: 600000, remainingDebt: 0 });
    await f.reconcile(CYCLE_DATES[1]!);
    expect((await f.card())?.debtBalance?.amount).toBe(0);
    expect((await f.installments())[0]).toMatchObject({ paidInstallments: 0, status: 'active' });
    expect((await f.statements())[1]).toMatchObject({ statementStartDate: '2026-10-21', totalAmount: 100000, status: 'pending' });
    const close = await closeResult(f);
    expect(close).toEqual({ closed: false, message: 'No puedes eliminar la tarjeta hasta subsanar todos los movimientos del periodo.' });
    evidence.earlySettlementClosure = { status: 'confirmed', observed: { close, statements: await f.statements() },
      expected: '1b.1B: a plan settled early carries no installment charge in later cycles, so the card can be closed' };
  } finally { f.native.close(); }
});

/** 600.000 in 6 installments paid in full in cycle 1; then each later cycle is reconciled (as the screen does). */
async function payInFullInCycleOne() {
  const f = await creditCardFixture();
  await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
  await f.reconcile(CYCLE_DATES[0]!);
  await f.pay(600000, CYCLE_DATES[0]!, 'fullDebt');
  for (const date of CYCLE_DATES.slice(1, 6)) await f.reconcile(date);
  return f;
}

test('characterization (1b.1B): after a full payment in cycle 1, cycles 2–6 still bill the plan as pending statements with debt 0', async () => {
  const f = await payInFullInCycleOne();
  try {
    expect((await f.card())?.debtBalance?.amount).toBe(0);
    const statements = await f.statements();
    expect(statements.map(s => [s.statementStartDate, s.totalAmount, s.status])).toEqual([
      ['2026-09-21', 0, 'paid'],
      ['2026-10-21', 100000, 'pending'], ['2026-11-21', 100000, 'pending'], ['2026-12-21', 100000, 'pending'],
      ['2027-01-21', 100000, 'pending'], ['2027-02-21', 100000, 'pending'],
    ]);
    evidence.earlySettlementStatements = { status: 'confirmed', observed: statements,
      expected: '1b.1B (D4 → B): a plan settled in cycle 1 carries no installment charge in cycles 2–6' };
  } finally { f.native.close(); }
});

test.failing('acceptance (1b.1B): after a full payment in cycle 1, cycles 2–6 carry no charge of that plan', async () => {
  const f = await payInFullInCycleOne();
  try {
    const later = (await f.statements()).slice(1);
    expect(later).toHaveLength(5);
    expect(later.every(s => s.totalAmount === 0 && s.status !== 'pending')).toBe(true);
  } finally { f.native.close(); }
});

test.failing('acceptance (1b.1B): after a full payment in cycle 1 the card can be closed in cycle 2', async () => {
  const f = await creditCardFixture();
  try {
    await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
    await f.reconcile(CYCLE_DATES[0]!);
    await f.pay(600000, CYCLE_DATES[0]!, 'fullDebt');
    await f.reconcile(CYCLE_DATES[1]!);
    expect(await closeResult(f)).toEqual({ closed: true, status: 'closed' });
  } finally { f.native.close(); }
});

test.failing('acceptance: a fully paid six-installment plan no longer reports pending installments', async () => {
  const { f } = await payInstallmentByInstallment();
  try {
    const [plan] = await f.installments();
    expect(plan?.status !== 'active' || plan.paidInstallments === plan.installmentCount).toBe(true);
  } finally { f.native.close(); }
});
