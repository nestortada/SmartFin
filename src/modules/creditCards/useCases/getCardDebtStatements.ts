import { withDatabaseMaintenance } from '../../../database/databaseCoordination';
import { borrowSQLiteDatabase } from '../../../database/managedSQLite';
import { getFinancialDataRevision, type SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { bogotaToday } from '../../../shared/utils/transactionDate';
import type { Account } from '../../accounts';
import { createSqliteTransactionRepository } from '../../transactions/repositories/sqliteTransactionRepository';
import { createSqliteCreditCardRepository } from '../repositories';
import { readCardDebtInBlocks } from '../repositories/readCardDebtInBlocks';
import { readCreditCardReconciliationTransactions } from '../repositories/readCreditCardReconciliationTransactions';
import type { CardStatementSummary } from '../types';
import { deriveCardSummary } from './cardStatementSummary';

export type CardDebtStatement = { account: Account; statement: CardStatementSummary | 'unavailable' };

/**
 * What each active card with debt owes by date, by name: the figures of Tarjetas, reading only purchases and payments.
 * Debt, plans and movements are read in one turn of the database, so no write can fall between them; `revision` is the
 * one of that turn. A card whose stored debt is 0 is not read (docs/fase-4/DISENO_EXTRACTOS.md, §2.5).
 */
export async function getCardDebtStatements(
  database: SmartFinSQLiteDatabase,
  currentDate: Date = new Date(),
): Promise<{ cards: CardDebtStatement[]; revision: number }> {
  const { accounts, installments, movements, revision } = await withDatabaseMaintenance(async permit => {
    const owned = borrowSQLiteDatabase(database, permit);
    const repository = createSqliteCreditCardRepository(owned);
    const withDebt = (await repository.getCreditCardAccounts()).filter(account => (account.debtBalance?.amount ?? 0) > 0);
    const ids = withDebt.map(account => account.id);
    const read = await readCardDebtInBlocks(owned, ids) ?? {
      installments: await repository.getInstallmentPurchases(ids),
      movements: await readCreditCardReconciliationTransactions(createSqliteTransactionRepository(owned), ids),
    };
    return {
      accounts: withDebt,
      ...read,
      revision: await getFinancialDataRevision(owned),
    };
  });
  const today = bogotaToday(currentDate);
  return {
    cards: accounts.map(account => ({
      account,
      statement: deriveCardSummary(account, installments.filter(plan => plan.accountId === account.id), movements, today)?.summary
        ?? 'unavailable',
    })),
    revision,
  };
}
