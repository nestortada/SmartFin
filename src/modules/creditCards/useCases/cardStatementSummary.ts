import type { ISODateString } from '../../../shared/types';
import { toExactCopCents } from '../../../shared/utils/exactCopCents';
import type { Account } from '../../accounts';
import type { CardInstallmentPlan } from '../repositories/readCardDebtInBlocks';
import type { CreditCardReconciliationTransaction } from '../repositories/readCreditCardReconciliationTransactions';
import type { CardAmountDue, CardStatementSummary, InstallmentPurchase } from '../types';
import { deriveCardStatements, remainingByDueDate, type DerivedCardStatements } from './deriveCardStatements';
import { isCardDebtPayment, isCardDebtPurchase } from './installmentSettlement';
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

/**
 * D-U12: the statement of a card from its movements, for Tarjetas and Inicio. Undefined when they do not add up to the
 * stored debt or are not exact: the screen says that the statement could not be calculated.
 */
export function deriveCardSummary<T extends CreditCardReconciliationTransaction>(
  account: Account,
  installments: CardInstallmentPlan[],
  movements: T[],
  today: ISODateString,
) {
  const transactions = movements.filter(transaction => transaction.status !== 'cancelled'
    && (transaction.accountId === account.id || transaction.targetAccountId === account.id));
  const derived = deriveCardStatements({
    card: account,
    purchases: transactions.filter(transaction => isCardDebtPurchase(transaction, account.id)),
    payments: transactions.filter(transaction => isCardDebtPayment(transaction, account.id)),
    // Home reads only the fields that the statements use; `cardDebtInBlocks.test.ts` compares the figures.
    installments: installments as InstallmentPurchase[],
    today,
  });
  if (!derived || derived.debtCents !== toExactCopCents(account.debtBalance?.amount ?? 0)) return undefined;
  return { statements: derived.statements, summary: summarizeCardStatements(derived, account, today), transactions };
}
