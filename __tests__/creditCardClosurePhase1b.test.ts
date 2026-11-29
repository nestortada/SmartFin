// Fase 1b.1 (decisión D-B): cerrar una tarjeta depende de la deuda conciliada (Σ compras − Σ pagos, en centavos
// exactos) y del cupo usado, no del calendario de cuotas. SQLite real en Node, en memoria, con datos sintéticos.
// Acepta el defecto 1 (`creditCardInstallmentProgress.repro.ts`, antigua aceptación `:75`).
jest.mock('react-native-sqlite-storage', () => ({ enablePromise: jest.fn(), openDatabase: jest.fn() }));
import { creditCardFixture, CYCLE_DATES, installFixedClock } from './reproductions/creditCardFixture';
import { deleteCreditCard } from '../src/modules/creditCards/useCases/manageCreditCards';
import { closeCreditCardWithReconciliation } from '../src/modules/creditCards/useCases/creditCardManagementCommands';

installFixedClock();
type Fixture = Awaited<ReturnType<typeof creditCardFixture>>;

/** Every table, row by row, to prove that a rejection writes nothing and a closure touches only the card. */
function tables(f: Fixture): Record<string, unknown[]> {
  const names = f.native.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string }>;
  return Object.fromEntries(names.map(({ name }) => [name, f.native.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]));
}

/** 600.000 in 6 installments, 100.000 paid in each of the first `payments` cycles. */
async function paidCycles(payments: number): Promise<Fixture> {
  const f = await creditCardFixture();
  await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
  for (const date of CYCLE_DATES.slice(0, payments)) {
    await f.reconcile(date);
    await f.pay(100000, date);
  }
  return f;
}

async function close(f: Fixture): Promise<string> {
  try {
    await deleteCreditCard(f.creditCardRepository, 'card');
    return 'closed';
  } catch (error) {
    return `rejected: ${(error as Error).message}`;
  }
}

test('debt 0 after paying installment by installment: the card closes and its plan is kept unchanged', async () => {
  const f = await paidCycles(6);
  try {
    expect((await f.card())?.debtBalance?.amount).toBe(0);
    const [plan] = await f.installments();
    // The calendar still says 6 pending installments (D7: progress is never written); D-B ignores it.
    expect(plan).toMatchObject({ installmentCount: 6, paidInstallments: 0, status: 'active' });
    const before = tables(f);

    expect(await close(f)).toBe('closed');

    const after = tables(f);
    expect((await f.card())?.status).toBe('closed');
    // Only the card row and the change counter move: plans, movements, statements and every other table are identical.
    const { accounts: accountsBefore, financial_data_revision: revisionBefore, ...restBefore } = before;
    const { accounts: accountsAfter, financial_data_revision: revisionAfter, ...restAfter } = after;
    expect(restAfter).toEqual(restBefore);
    const revision = (rows: unknown[] | undefined) => (rows as Array<{ revision: number }>)[0]!.revision;
    expect(revision(revisionAfter)).toBeGreaterThan(revision(revisionBefore));
    const withoutCard = (rows: unknown[]) => (rows as Array<{ id: string }>).filter(row => row.id !== 'card');
    expect(withoutCard(accountsAfter!)).toEqual(withoutCard(accountsBefore!));
  } finally { f.native.close(); }
});

test('the screen path (reconcile, then close in one scope) also closes a fully paid card with pending installments', async () => {
  const f = await paidCycles(6);
  try {
    const { installment_purchases: plansBefore, transactions: movementsBefore } = tables(f);
    expect([plansBefore?.length, movementsBefore?.length]).toEqual([1, 7]);
    await closeCreditCardWithReconciliation({ repository: f.creditCardRepository, accountId: 'card' });
    expect((await f.card())?.status).toBe('closed');
    // The reconciliation may refresh statements and the card row; plans and movements are never written.
    const { installment_purchases: plansAfter, transactions: movementsAfter } = tables(f);
    expect(plansAfter).toEqual(plansBefore);
    expect(movementsAfter).toEqual(movementsBefore);
  } finally { f.native.close(); }
});

test.each([1, 3, 5])('debt > 0 after %p of 6 payments: closure is rejected and nothing is written', async payments => {
  const f = await paidCycles(payments);
  try {
    expect((await f.card())?.debtBalance?.amount).toBe(600000 - payments * 100000);
    const before = tables(f);
    expect(await close(f)).toBe('rejected: No puedes eliminar la tarjeta hasta que el uso del cupo este en 0%.');
    expect(tables(f)).toEqual(before);
  } finally { f.native.close(); }
});

test('debt > 0 without installments (one-payment purchase): closure is still rejected', async () => {
  const f = await creditCardFixture();
  try {
    await f.purchase(250000.25, 1, CYCLE_DATES[0]!);
    await f.reconcile(CYCLE_DATES[0]!);
    expect((await f.card())?.debtBalance?.amount).toBe(250000.25);
    const before = tables(f);
    expect(await close(f)).toBe('rejected: No puedes eliminar la tarjeta hasta que el uso del cupo este en 0%.');
    expect(tables(f)).toEqual(before);
  } finally { f.native.close(); }
});

test('one cent of debt is enough to keep the card open', async () => {
  const f = await creditCardFixture();
  try {
    await f.purchase(600000.01, 6, CYCLE_DATES[0]!, 'Televisor');
    await f.reconcile(CYCLE_DATES[0]!);
    await f.pay(600000, CYCLE_DATES[0]!);
    expect((await f.card())?.debtBalance?.amount).toBe(0.01);
    const before = tables(f);
    expect(await close(f)).toBe('rejected: No puedes eliminar la tarjeta hasta que el uso del cupo este en 0%.');
    expect(tables(f)).toEqual(before);
  } finally { f.native.close(); }
});

test('«Pagar deuda total» in the purchase cycle: the card closes in that same cycle and the plan is kept', async () => {
  const f = await creditCardFixture();
  try {
    await f.purchase(600000, 6, CYCLE_DATES[0]!, 'Televisor');
    await f.reconcile(CYCLE_DATES[0]!);
    expect(await f.pay(600000, CYCLE_DATES[0]!, 'fullDebt')).toMatchObject({ paidAmount: 600000, remainingDebt: 0 });
    const plansBefore = tables(f).installment_purchases;
    expect(await close(f)).toBe('closed');
    expect((await f.card())?.status).toBe('closed');
    expect(tables(f).installment_purchases).toEqual(plansBefore);
  } finally { f.native.close(); }
});
