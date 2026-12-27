/** Frozen copy of deriveCardStatements.ts at b0a1664d (B1), the reference of deriveCardStatementsEquivalence.test.ts. Do not edit;
 * delete it with that test when a rule of the statements changes on purpose. */
import type { ISODateString } from '../../src/shared/types';
import { sumExactCopCents, toExactCopCents } from '../../src/shared/utils/exactCopCents';
import { transactionDateKey } from '../../src/shared/utils/transactionDate';
import type { Account } from '../../src/modules/accounts';
import type { Transaction } from '../../src/modules/transactions/types';
import type { InstallmentPurchase } from '../../src/modules/creditCards/types';
import { parseCreditCardVisualMetadata } from '../../src/modules/creditCards/useCases/creditCardVisualMetadata';
import { buildInstallmentPlan, cycleEndContaining, INSTALLMENT_PLAN_TIME_ZONE } from '../../src/modules/creditCards/useCases/installmentPlan';
import type { SettlementMovement } from '../../src/modules/creditCards/useCases/installmentSettlement';
import { getPaymentDueDateForStatement } from '../../src/modules/creditCards/useCases/statementCycle';

/**
 * Card statements derived from the movements (docs/fase-4/DISENO_EXTRACTOS.md, D-U12). Pure: nothing is
 * read or written here. Movements are applied by civil date, on the same day purchases before payments and then
 * by time (without a time first, ties by id):
 *
 * - A payment covers the oldest statement first, up to the cycle that is open on its date. The surplus
 *   lowers later installments of the purchases that already exist, from the last month back and, within a
 *   month, the most recent purchase first.
 * - What is still left when the debt is 0 is a credit balance: the next purchases take it, each from its
 *   last installment back. It is the only way a payment lowers a later purchase.
 *
 * So the remaining amounts always add up to the card's debt, max(0, purchases − payments).
 */
export type CardStatementState = 'paid' | 'overdue' | 'due' | 'open' | 'future';

export type DerivedCardCharge = {
  transactionId: string;
  /** Without the part a surplus or a credit balance removed before it was billed. */
  chargedCents: number;
  remainingCents: number;
};

export type DerivedCardStatement = {
  cycleEnd: ISODateString;
  dueDate: ISODateString;
  /** In purchase order. */
  charges: DerivedCardCharge[];
  chargedCents: number;
  remainingCents: number;
  state: CardStatementState;
};

export type DerivedCardStatements = {
  debtCents: number;
  /** Cycles with charges, oldest first. */
  statements: DerivedCardStatement[];
  /** Debt of plans the engine cannot schedule (e.g. no closing day): it belongs to no cycle. */
  unscheduledCents: number;
};

type Movement = SettlementMovement & Pick<Transaction, 'id' | 'localTime'>;

/** Sorts after every civil date. */
const UNSCHEDULED = '~';

/**
 * Undefined if an amount is negative or not exact to the cent, or a date is not a civil date (`today` included):
 * the caller keeps the previous calculation.
 */
export function deriveCardStatements({ card, purchases, payments, installments, today }: {
  card: Pick<Account, 'description'>;
  /** Movements that make up the card's debt (`isCardDebtPurchase`, `isCardDebtPayment`), in any order. */
  purchases: readonly Movement[];
  payments: readonly Movement[];
  installments: readonly InstallmentPurchase[];
  /** Civil date in America/Bogota. */
  today: ISODateString;
}): DerivedCardStatements | undefined {
  const boughtCents = sumExactCopCents(purchases.map(purchase => purchase.amount));
  const paidCents = sumExactCopCents(payments.map(payment => payment.amount));
  if (boughtCents === undefined || paidCents === undefined) return undefined;
  if ([...purchases, ...payments].some(movement => movement.amount < 0)) return undefined;

  const { closingDay } = parseCreditCardVisualMetadata(card.description);
  // Without a closing day the cycle is the calendar month.
  const cycleOf = (date: string) => cycleEndContaining(date, closingDay ?? 31);
  const openCycle = cycleOf(today);
  if (!openCycle) return undefined;

  const plans = new Map(installments.map(plan => [plan.transactionId, plan]));
  const chargesByCycle = new Map<string, DerivedCardCharge[]>();
  /** Charges with something left, in purchase order. */
  const unpaidByCycle = new Map<string, DerivedCardCharge[]>();
  let creditCents = 0;

  /** Lowers a charge and returns what is left of the amount. A charge not yet billed is lowered itself. */
  const lower = (charge: DerivedCardCharge, cents: number, billed: boolean): number => {
    const used = Math.min(cents, charge.remainingCents);
    charge.remainingCents -= used;
    if (!billed) charge.chargedCents -= used;
    return cents - used;
  };

  const movements = [
    ...purchases.map(movement => ({ movement, date: transactionDateKey(movement), order: 0 })),
    ...payments.map(movement => ({ movement, date: transactionDateKey(movement), order: 1 })),
  ].sort((a, b) => compare(a.date, b.date) || a.order - b.order
    || compare(a.movement.localTime ?? '', b.movement.localTime ?? '') || compare(a.movement.id, b.movement.id));

  for (const { movement, date, order } of movements) {
    const cycle = cycleOf(date);
    if (!cycle) return undefined;

    if (order === 0) {
      const scheduled = scheduleCharges(movement, date, cycle, plans.get(movement.id), closingDay);
      if (!scheduled) return undefined;
      for (const [end, cents] of scheduled.reverse()) {
        const charge = { transactionId: movement.id, chargedCents: cents, remainingCents: cents };
        creditCents = lower(charge, creditCents, end <= cycle);
        append(chargesByCycle, end, charge);
        if (charge.remainingCents > 0) append(unpaidByCycle, end, charge);
      }
      continue;
    }

    let cents = toExactCopCents(movement.amount)!;
    const cycles = [...unpaidByCycle.keys()].sort();
    const billed = cycles.filter(end => end <= cycle);
    for (const end of [...billed, ...cycles.slice(billed.length).reverse()]) {
      if (cents === 0) break;
      const charges = unpaidByCycle.get(end)!;
      const isBilled = end <= cycle;
      for (const charge of isBilled ? charges : [...charges].reverse()) cents = lower(charge, cents, isBilled);
      const unpaid = charges.filter(charge => charge.remainingCents > 0);
      if (unpaid.length > 0) unpaidByCycle.set(end, unpaid);
      else unpaidByCycle.delete(end);
    }
    creditCents += cents;
  }

  const total = (charges: readonly DerivedCardCharge[], key: 'chargedCents' | 'remainingCents') =>
    charges.reduce((sum, charge) => sum + charge[key], 0);
  const statements = [...chargesByCycle]
    .map(([cycleEnd, charges]) => ({ cycleEnd, charges: charges.filter(charge => charge.chargedCents > 0) }))
    .filter(({ cycleEnd, charges }) => cycleEnd !== UNSCHEDULED && charges.length > 0)
    .sort((a, b) => compare(a.cycleEnd, b.cycleEnd))
    .map(({ cycleEnd, charges }): DerivedCardStatement => {
      const dueDate = getPaymentDueDateForStatement(card, cycleEnd);
      const remainingCents = total(charges, 'remainingCents');
      const state = cycleEnd > openCycle ? 'future'
        : cycleEnd === openCycle ? 'open'
          : remainingCents === 0 ? 'paid'
            : dueDate < today ? 'overdue' : 'due';
      return { cycleEnd, dueDate, charges, chargedCents: total(charges, 'chargedCents'), remainingCents, state };
    });

  return {
    debtCents: Math.max(0, boughtCents - paidCents),
    statements,
    unscheduledCents: total(chargesByCycle.get(UNSCHEDULED) ?? [], 'remainingCents'),
  };
}

/** What is left to pay by due date, oldest first, without future cycles. Two cycles can share a due date. */
export function remainingByDueDate(statements: readonly DerivedCardStatement[]): { dueDate: ISODateString; remainingCents: number }[] {
  const byDate = new Map<string, number>();
  for (const { dueDate, remainingCents, state } of statements) {
    if (state !== 'future' && remainingCents > 0) byDate.set(dueDate, (byDate.get(dueDate) ?? 0) + remainingCents);
  }
  return [...byDate].sort(([a], [b]) => compare(a, b)).map(([dueDate, remainingCents]) => ({ dueDate, remainingCents }));
}

/** Cycle and cents of each charge of a purchase, first to last. They always add up to the purchase. Undefined if a stored installment is inexact. */
function scheduleCharges(
  purchase: Movement,
  date: string,
  cycle: string,
  installment: InstallmentPurchase | undefined,
  closingDay: number | undefined,
): [string, number][] | undefined {
  const cents = toExactCopCents(purchase.amount)!;
  if (!installment || installment.installmentCount <= 1 || installment.status !== 'active') return [[cycle, cents]];

  const plan = buildInstallmentPlan({
    purchaseId: purchase.id,
    principal: { kind: 'storedAmount', amount: purchase.amount },
    installmentCount: installment.installmentCount,
    purchaseDate: date,
    timeZone: INSTALLMENT_PLAN_TIME_ZONE,
    billing: { closingDay, closingDayPurchasePolicy: 'closingCycle' },
  });
  if (plan.isComplete) return plan.schedule.map(item => [item.cycleEnd!, item.amountCents!]);

  // Legacy rule (`legacyUnverified`): only the stored monthly amount, in the cycle of the purchase.
  const stored = toExactCopCents(installment.monthlyAmount);
  if (stored === undefined) return undefined;
  const monthly = Math.max(0, Math.min(cents, stored));
  return [[cycle, monthly], [UNSCHEDULED, cents - monthly]];
}

function append(map: Map<string, DerivedCardCharge[]>, key: string, charge: DerivedCardCharge): void {
  const charges = map.get(key);
  if (charges) charges.push(charge);
  else map.set(key, [charge]);
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
