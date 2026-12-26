import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { bogotaToday } from '../../../shared/utils/transactionDate';
import { createSqliteAccountRepository } from '../../accounts';
import { createSqliteCreditCardRepository, getCreditCardsOverview, type CreditCardsOverview } from '../../creditCards';
import type { DashboardSummary } from '../types/DashboardSummary';
import { getDashboardSummaryFromDb } from './getDashboardSummary';

export type NextCardPayment = { accountId: string; cardName: string; dueDate: string };

export type HomeOverview = {
  summary: DashboardSummary;
  /** Civil date (America/Bogota) of the figures: it names the month. */
  today: string;
  /** Nothing to show: no active account, no recent movement and no figure other than zero. */
  isEmpty: boolean;
  hasCardDebt: boolean;
  nextPayment?: NextCardPayment;
};

/**
 * The closest due date, today or later, among the statements that the cards overview already selects. A cycle without
 * charges also has a statement, with a total of zero: there is nothing to pay on its date.
 * shortcut: a payment after the closing day does not update the previous statement, so its date stays while the card
 * still has debt; show the amount too once the statements are corrected (docs/fase-4/PLAN.md, §7.C).
 */
export function selectNextCardPayment(cards: CreditCardsOverview['cards'], today: string): NextCardPayment | undefined {
  return cards
    .flatMap(({ account, currentStatement, usedCredit }) => currentStatement && currentStatement.totalAmount > 0 && usedCredit > 0
      ? [{ accountId: account.id, cardName: account.name, dueDate: currentStatement.paymentDueDate.slice(0, 10) }]
      : [])
    .filter(payment => payment.dueDate >= today)
    .sort((left, right) => left.dueDate.localeCompare(right.dueDate))[0];
}

export async function getHomeOverview(
  database: SmartFinSQLiteDatabase,
  currentDate: Date = new Date(),
): Promise<HomeOverview> {
  const [summary, accounts, { cards }] = await Promise.all([
    getDashboardSummaryFromDb(database, currentDate),
    createSqliteAccountRepository(database).getAccounts(),
    // Without the movements: the statement and the debt of a card do not need them, and the history can be long.
    getCreditCardsOverview(createSqliteCreditCardRepository(database), undefined, currentDate),
  ]);
  const today = bogotaToday(currentDate);

  return {
    summary,
    today,
    isEmpty: !accounts.some(account => account.status === 'active') && [
      summary.recentTransactionCount, summary.availableBalance, summary.netWorth, summary.totalDebt,
      summary.monthlyIncome, summary.monthlyExpenses, summary.monthlySavings,
    ].every(value => value === 0),
    hasCardDebt: cards.some(card => card.usedCredit > 0),
    nextPayment: selectNextCardPayment(cards, today),
  };
}
