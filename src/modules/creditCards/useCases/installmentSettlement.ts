import { toExactCopCents } from '../../../shared/utils/exactCopCents';
import { transactionDateKey } from '../../../shared/utils/transactionDate';
import type { Transaction } from '../../transactions/types';

/**
 * Fase 1b.1B, decisión D4 → B (liquidación anticipada). Pure and derived: nothing here is persisted.
 *
 * A purchase is settled from the first civil date t ≥ its purchase date on which the card's reconciled debt
 * (Σ purchases − Σ payments dated up to t, end of day, exact cents, not clamped at 0) is ≤ 0. A settled
 * installment plan bills no installment in cycles that start after t and shows its progress as complete.
 * A later purchase does not undo it (the first such date wins); editing or deleting an earlier payment
 * changes the inputs and so recomputes it. If any amount is not exact to the cent, nothing is settled and
 * the previous behaviour is kept.
 */
export type SettlementMovement = Pick<Transaction, 'amount' | 'date' | 'civilDate'>;

type DebtMovement = Pick<Transaction, 'accountId' | 'targetAccountId' | 'type' | 'direction' | 'status'>;

/** Same candidates as the card debt in `reconcileCreditCardTransactions`: posted purchases, pending included. */
export function isCardDebtPurchase(transaction: DebtMovement, cardId: string): boolean {
  return transaction.accountId === cardId && transaction.status !== 'cancelled'
    && transaction.direction === 'outflow' && transaction.type === 'expense';
}

/** Same candidates as the card debt: payments directed to (or recorded on) the card, not cancelled. */
export function isCardDebtPayment(transaction: DebtMovement, cardId: string): boolean {
  return transaction.status !== 'cancelled' && transaction.type === 'creditCardPayment'
    && (transaction.targetAccountId === cardId || transaction.accountId === cardId);
}

/** Civil settlement date of each purchase of one card; purchases never settled are absent. */
export function installmentSettlementDates(
  purchases: readonly (SettlementMovement & { id: string })[],
  payments: readonly SettlementMovement[],
): Map<string, string> {
  const deltaByDate = new Map<string, number>();
  const add = (movement: SettlementMovement, sign: 1 | -1): boolean => {
    const cents = toExactCopCents(movement.amount);
    if (cents === undefined) return false;
    const date = transactionDateKey(movement);
    deltaByDate.set(date, (deltaByDate.get(date) ?? 0) + sign * cents);
    return true;
  };
  for (const purchase of purchases) if (!add(purchase, 1)) return new Map();
  for (const payment of payments) if (!add(payment, -1)) return new Map();

  // End-of-day debt; the dates on which it is ≤ 0, ascending.
  let debt = 0;
  const settledDays: string[] = [];
  for (const date of [...deltaByDate.keys()].sort()) {
    debt += deltaByDate.get(date)!;
    if (!Number.isSafeInteger(debt)) return new Map();
    if (debt <= 0) settledDays.push(date);
  }

  const result = new Map<string, string>();
  for (const purchase of purchases) {
    const purchaseDate = transactionDateKey(purchase);
    const settledOn = firstOnOrAfter(settledDays, purchaseDate);
    if (settledOn) result.set(purchase.id, settledOn);
  }
  return result;
}

/** Settlement dates of one card from a list of movements that may include other accounts. */
export function cardInstallmentSettlementDates(
  cardId: string,
  transactions: readonly (SettlementMovement & DebtMovement & { id: string })[],
): Map<string, string> {
  return installmentSettlementDates(
    transactions.filter(transaction => isCardDebtPurchase(transaction, cardId)),
    transactions.filter(transaction => isCardDebtPayment(transaction, cardId)),
  );
}

function firstOnOrAfter(sortedDates: readonly string[], date: string): string | undefined {
  let low = 0;
  let high = sortedDates.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (sortedDates[middle]! < date) low = middle + 1;
    else high = middle;
  }
  return sortedDates[low];
}
