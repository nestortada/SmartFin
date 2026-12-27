import type { ISODateString } from '../../../shared/types';
import type { Account } from '../../accounts';
import type { CardAmountDue, CardStatementSummary } from '../types';
import { remainingByDueDate, type DerivedCardStatements } from './deriveCardStatements';
import { getCurrentStatementRange, getPaymentDueDateForStatement, toLocalDate } from './statementCycle';

/** Share of the statement balance used as minimum payment; single source for statements and the overview. */
export const DEFAULT_MINIMUM_PAYMENT_RATIO = 0.1;

/**
 * What a card owes today, from its derived statements (D-U12): the same figures for Tarjetas and Inicio. Pure.
 *
 * - `overdue`: every cycle whose due date already passed. `nextPayment`: the closest due date that has not.
 * - Cycles that share a due date are one amount. `isOpen`: the cycle of today is due on that date, even if it has no
 *   purchases yet, so the amount can still change.
 * - Minimum: all that is overdue plus 10 % of the next payment, that part in whole pesos as in the stored statement.
 */
export function summarizeCardStatements(
  { statements, unscheduledCents }: DerivedCardStatements,
  card: Account,
  today: ISODateString,
): CardStatementSummary {
  const openDueDate = getPaymentDueDateForStatement(card, getCurrentStatementRange(card, toLocalDate(today)).end);
  const amounts: CardAmountDue[] = remainingByDueDate(statements).map(({ dueDate, remainingCents }) => ({
    dueDate,
    amountCents: remainingCents,
    isOpen: dueDate === openDueDate,
  }));
  const overdue = amounts.filter(item => item.dueDate < today);
  const [nextPayment, ...laterPayments] = amounts.slice(overdue.length);
  const overdueCents = overdue.reduce((sum, item) => sum + item.amountCents, 0);

  return {
    laterPayments,
    minimumCents: overdueCents + Math.round((nextPayment?.amountCents ?? 0) * DEFAULT_MINIMUM_PAYMENT_RATIO / 100) * 100,
    nextPayment,
    overdue: overdue[0] ? { amountCents: overdueCents, since: overdue[0].dueDate } : undefined,
    unscheduledCents,
  };
}
