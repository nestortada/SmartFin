import { getFinancialDataRevision, type SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { bogotaToday } from '../../../shared/utils/transactionDate';
import { createSqliteAccountRepository } from '../../accounts';
import type { DashboardSummary } from '../types/DashboardSummary';
import { getDashboardSummaryFromDb } from './getDashboardSummary';

export type HomeOverview = {
  summary: DashboardSummary;
  /** Civil date (America/Bogota) of the figures: it names the month. */
  today: string;
  /** Nothing to show: no active account, no recent movement and no figure other than zero. */
  isEmpty: boolean;
  hasCardDebt: boolean;
  /** Read before the figures: a later one means that they may be old. */
  revision: number;
};

/** Balances, debt and month, without the statements of the cards: `getCardDebtStatements` reads them afterwards. */
export async function getHomeOverview(
  database: SmartFinSQLiteDatabase,
  currentDate: Date = new Date(),
): Promise<HomeOverview> {
  const revision = await getFinancialDataRevision(database);
  const [summary, accounts] = await Promise.all([
    getDashboardSummaryFromDb(database, currentDate),
    createSqliteAccountRepository(database).getAccounts(),
  ]);
  const today = bogotaToday(currentDate);

  return {
    summary,
    today,
    isEmpty: !accounts.some(account => account.status === 'active') && [
      summary.recentTransactionCount, summary.availableBalance, summary.netWorth, summary.totalDebt,
      summary.monthlyIncome, summary.monthlyExpenses, summary.monthlySavings,
    ].every(value => value === 0),
    hasCardDebt: accounts.some(account => account.type === 'creditCard' && account.status === 'active'
      && (account.debtBalance?.amount ?? 0) > 0),
    revision,
  };
}
