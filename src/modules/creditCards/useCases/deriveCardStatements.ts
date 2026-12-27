import type { ISODateString } from '../../../shared/types';
import { sumExactCopCents, toExactCopCents } from '../../../shared/utils/exactCopCents';
import { transactionDateKey } from '../../../shared/utils/transactionDate';
import type { Account } from '../../accounts';
import type { Transaction } from '../../transactions/types';
import type { InstallmentPurchase } from '../types';
import { parseCreditCardVisualMetadata } from './creditCardVisualMetadata';
import { cycleEndContaining, distributeInstallmentCents, MAX_INSTALLMENT_COUNT, shiftCycleEnd } from './installmentPlan';
import type { SettlementMovement } from './installmentSettlement';
import { getPaymentDueDateForStatement } from './statementCycle';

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

/** One object per cycle: with thousands of installments, looking each one up by its date is what costs (Hermes). */
type Cycle = {
  end: string;
  /** In purchase order. */
  charges: DerivedCardCharge[];
  /** Charges with something left, in purchase order. */
  unpaid: DerivedCardCharge[];
  next?: Cycle;
};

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
  const cycles = new Map<string, Cycle>();
  const cycleAt = (end: string): Cycle => {
    let cycle = cycles.get(end);
    if (!cycle) cycles.set(end, cycle = { end, charges: [], unpaid: [] });
    return cycle;
  };
  // Without a closing day the cycle is the calendar month.
  const cycleOf = (date: string) => cycleEndContaining(date, closingDay ?? 31);
  const openCycle = cycleOf(today);
  if (!openCycle) return undefined;

  const plans = new Map(installments.map(plan => [plan.transactionId, plan]));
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

  let lastDate: string | undefined;
  let cycle: Cycle | undefined;
  for (const { movement, date, order } of movements) {
    if (date !== lastDate) {
      const end = cycleOf(date);
      if (!end) return undefined;
      lastDate = date;
      cycle = cycleAt(end);
    }
    const current = cycle!;
    let cents = toExactCopCents(movement.amount)!;

    if (order === 0) {
      const charge = (target: Cycle, amount: number) => {
        const added = { transactionId: movement.id, chargedCents: amount, remainingCents: amount };
        if (creditCents > 0) creditCents = lower(added, creditCents, target.end <= current.end);
        target.charges.push(added);
        if (added.remainingCents > 0) target.unpaid.push(added);
      };
      const installment = plans.get(movement.id);
      if (!installment || installment.installmentCount <= 1 || installment.status !== 'active') {
        charge(current, cents);
      } else if (closingDay !== undefined && isSchedulable(movement.id, cents, installment.installmentCount)) {
        // The schedule of `buildInstallmentPlan`: one installment per cycle from the purchase's, the residue in the last.
        const { baseCents, lastCents } = distributeInstallmentCents(cents, installment.installmentCount);
        const targets = [current];
        while (targets.length < installment.installmentCount) {
          const previous = targets[targets.length - 1]!;
          targets.push(previous.next ??= cycleAt(shiftCycleEnd(current.end, targets.length, closingDay)));
        }
        // From the last installment back: a credit balance lowers them in that order.
        for (let index = targets.length - 1; index >= 0; index--) {
          charge(targets[index]!, index === targets.length - 1 ? lastCents : baseCents);
        }
      } else {
        // Legacy rule (`legacyUnverified`): only the stored monthly amount, in the cycle of the purchase.
        const stored = toExactCopCents(installment.monthlyAmount);
        if (stored === undefined) return undefined;
        const monthly = Math.max(0, Math.min(cents, stored));
        charge(cycleAt(UNSCHEDULED), cents - monthly);
        charge(current, monthly);
      }
      continue;
    }

    const unpaid = [...cycles.values()].filter(item => item.unpaid.length > 0).sort((a, b) => compare(a.end, b.end));
    const billed = unpaid.filter(item => item.end <= current.end);
    for (const target of [...billed, ...unpaid.slice(billed.length).reverse()]) {
      if (cents === 0) break;
      const isBilled = target.end <= current.end;
      for (const item of isBilled ? target.unpaid : [...target.unpaid].reverse()) cents = lower(item, cents, isBilled);
      target.unpaid = target.unpaid.filter(item => item.remainingCents > 0);
    }
    creditCents += cents;
  }

  const total = (charges: readonly DerivedCardCharge[], key: 'chargedCents' | 'remainingCents') =>
    charges.reduce((sum, charge) => sum + charge[key], 0);
  const statements = [...cycles.values()]
    .map(({ end, charges }) => ({ cycleEnd: end, charges: charges.filter(charge => charge.chargedCents > 0) }))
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
    unscheduledCents: total(cycles.get(UNSCHEDULED)?.charges ?? [], 'remainingCents'),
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

/** When `buildInstallmentPlan` completes the plan of an exact, dated purchase with a closing day: no installment is zero cents. */
function isSchedulable(purchaseId: string, cents: number, count: number): boolean {
  return purchaseId.trim().length > 0 && Number.isInteger(count) && count <= MAX_INSTALLMENT_COUNT && cents >= count;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
