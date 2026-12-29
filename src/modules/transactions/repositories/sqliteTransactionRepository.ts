import { upsertSQLiteRow } from '../../../database/upsertSQLiteRow';
import { registerSQLiteRepository, repositorySQLiteDatabase } from '../../../database/sqliteRepositoryScope';
import { getSQLiteTransactionHistoryPage, getSQLiteTransactionMonths } from './sqliteTransactionHistory';
import type { TransactionHistoryCursor, TransactionHistoryPage, TransactionHistoryQuery } from '../types/TransactionHistoryQuery';
import { runSQLiteTransaction } from '../../../database/atomicSQLite';
import { reconcileSharedTransactionChanges } from './sharedTransactionIntegrity';
import { TRANSACTION_DAY_SQL, validateTransactionDateFields } from '../../../shared/utils/transactionDate';
import { PERSONAL_AMOUNT_SQL } from './sharedFinancialProjectionSql';
import {
  loadSubscriptionState,
  persistSubscriptionState,
} from '../../subscriptions/repositories/sqliteSubscriptionRepository';
import {
  reconcileTransactionChanges,
  synchronizeSubscriptionState,
} from '../../subscriptions/useCases/subscriptionLifecycle';
import { civilDate } from '../../subscriptions/useCases/recurrence';
import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import {
  readNullableString,
  readNumber,
  readString,
  resultSetToRows,
  type SQLiteRow,
} from '../../../database/sqliteRows';
import type { CurrencyCode } from '../../../shared/types';
import type {
  Transaction,
  TransactionDirection,
  TransactionPaymentMethod,
  TransactionStatus,
  TransactionType,
} from '../types';
import type {
  TransactionAmount,
  TransactionAmountQuery,
  TransactionDateRangeQuery,
  TransactionDayCount,
} from '../types/TransactionQuery';

/** An account used by the movements of one type, with one of their categories. */
export type AccountUse = { type: TransactionType; accountId: string; categoryId?: string };

export type SqliteTransactionRepository = {
  getTransactionPage: (query: TransactionHistoryQuery, cursor?: TransactionHistoryCursor,
    isCancelled?: () => boolean) => Promise<TransactionHistoryPage>;
  getTransactionMonths: () => Promise<string[]>;
  getTransactions: () => Promise<Transaction[]>;
  getTransactionAmounts: (
    query: TransactionAmountQuery,
  ) => Promise<TransactionAmount[]>;
  getTransactionCountsByDay: (
    query: TransactionDateRangeQuery,
  ) => Promise<TransactionDayCount[]>;
  saveTransactions: (transactions: Transaction[]) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  deleteInstallmentPurchasesByTransactionId: (transactionId: string) => Promise<void>;
  updateTransactionCategory: (id: string, categoryId: string | null) => Promise<void>;
  updateTransactionsCategoryByDescription: (description: string, categoryId: string | null) => Promise<void>;
  saveMerchantMapping: (rawMerchantText: string, categoryId: string) => Promise<void>;
  getMerchantMapping: (rawMerchantText: string) => Promise<string | null>;
  /** Source accounts and categories of expenses, incomes and transfers, the last ones registered first. */
  getAccountUses: () => Promise<AccountUse[]>;
};

export function rowToTransaction(row: SQLiteRow): Transaction {
  return {
    id: readString(row, 'id'),
    amount: readNumber(row, 'amount'),
    currency: readString(row, 'currency') as CurrencyCode,
    description: readString(row, 'description'),
    date: readString(row, 'date'),
    ...(readNullableString(row, 'civil_date') ? {
      civilDate: readString(row, 'civil_date'), localTime: readNullableString(row, 'local_time'),
      timeZone: readNullableString(row, 'time_zone'), datePrecision: readString(row, 'date_precision') as 'date' | 'dateTime',
    } : {}),
    accountId: readString(row, 'account_id'),
    categoryId: readNullableString(row, 'category_id'),
    subcategoryId: readNullableString(row, 'subcategory_id'),
    type: readString(row, 'type') as TransactionType,
    direction: readString(row, 'direction') as TransactionDirection,
    status: readString(row, 'status') as TransactionStatus,
    targetAccountId: readNullableString(row, 'target_account_id'),
    merchantName: readNullableString(row, 'merchant_name'),
    paymentMethod: readNullableString(row, 'payment_method') as TransactionPaymentMethod | undefined,
    creditCardHint: readNullableString(row, 'credit_card_hint'),
    dedupeKey: readNullableString(row, 'dedupe_key'),
    notes: readNullableString(row, 'notes'),
    createdAt: readString(row, 'created_at'),
    updatedAt: readString(row, 'updated_at'),
  };
}

/** Internal adapter lookup under the caller's connection scope; never a visible page. */
export async function readCurrentManualTransaction(
  repository: Pick<SqliteTransactionRepository, 'getTransactions'>,
  id: string,
): Promise<Transaction | undefined> {
  const database = repositorySQLiteDatabase(repository);
  if (!database) return (await repository.getTransactions()).find(transaction => transaction.id === id);
  const [result] = await database.executeSql('SELECT * FROM transactions WHERE id = ?;', [id]);
  const row = resultSetToRows(result)[0];
  return row ? rowToTransaction(row) : undefined;
}

// Risk 54 (fase 3): a subcategory of another category is dropped. Takes the new category twice.
const SET_CATEGORY = `category_id = ?, subcategory_id = CASE
  WHEN subcategory_id IN (SELECT id FROM subcategories WHERE category_id = ?) THEN subcategory_id END`;

export function createSqliteTransactionRepository(
  database: SmartFinSQLiteDatabase,
): SqliteTransactionRepository {
  return registerSQLiteRepository<SqliteTransactionRepository>(database, {
    getTransactionPage: (query, cursor, isCancelled) =>
      getSQLiteTransactionHistoryPage(database, rowToTransaction, query, cursor, isCancelled),
    getTransactionMonths: () => getSQLiteTransactionMonths(database),
    getTransactions: async () => {
      const [resultSet] = await database.executeSql(
        `SELECT
          id,
          amount,
          currency,
          description,
          date,
          civil_date,
          local_time,
          time_zone,
          date_precision,
          account_id,
          category_id,
          subcategory_id,
          type,
          direction,
          status,
          target_account_id,
          merchant_name,
          payment_method,
          credit_card_hint,
          dedupe_key,
          notes,
          created_at,
          updated_at
        FROM transactions
        ORDER BY date DESC, created_at DESC;`,
      );

      return resultSetToRows(resultSet).map(rowToTransaction);
    },
    getTransactionAmounts: async query => {
      if (query.operations.length === 0) return [];
      const operations = query.operations
        .map(() => '(type = ? AND direction = ?)')
        .join(' OR ');
      const [resultSet] = await database.executeSql(
        `SELECT amount, type, direction, ${PERSONAL_AMOUNT_SQL} AS personal_amount FROM transactions
         WHERE ${TRANSACTION_DAY_SQL} >= ? AND ${TRANSACTION_DAY_SQL} < ? AND status = ?
           AND substr(${TRANSACTION_DAY_SQL}, 1, ?) = ? AND (${operations})
         ORDER BY date DESC, created_at DESC;`,
        [
          query.startDate,
          query.endDateExclusive,
          query.status,
          query.datePrefix.length,
          query.datePrefix,
          ...query.operations.flatMap(operation => [
            operation.type,
            operation.direction,
          ]),
        ],
      );
      // Keep the same order as getTransactions: REAL amounts are summed in JS.
      return resultSetToRows(resultSet).map(row => ({
        amount: readNumber(row, 'personal_amount'),
        type: readString(row, 'type') as Transaction['type'],
        direction: readString(row, 'direction') as Transaction['direction'],
      }));
    },
    getTransactionCountsByDay: async query => {
      const [resultSet] = await database.executeSql(
        `SELECT ${TRANSACTION_DAY_SQL} AS date, COUNT(*) AS count FROM transactions
         WHERE ${TRANSACTION_DAY_SQL} >= ? AND ${TRANSACTION_DAY_SQL} < ? AND status = ?
         GROUP BY ${TRANSACTION_DAY_SQL};`,
        [query.startDate, query.endDateExclusive, query.status],
      );
      return resultSetToRows(resultSet).map(row => ({
        date: readString(row, 'date'),
        count: readNumber(row, 'count'),
      }));
    },
    saveTransactions: async transactions => {
      const date = new Date();
      await runSQLiteTransaction(database, function* () {
        for (const transaction of transactions) {
          validateTransactionDateFields(transaction);
        }
        yield* reconcileSharedTransactionChanges(transactions);
        const state = yield* loadSubscriptionState({
          today: civilDate(date),
          transactionIds: transactions.map(transaction => transaction.id),
        });
        const before = JSON.parse(JSON.stringify(state)) as typeof state;
        for (const transaction of transactions) {
          yield* upsertSQLiteRow('transactions', {
            id: transaction.id, amount: transaction.amount, currency: transaction.currency,
            description: transaction.description, date: transaction.date, account_id: transaction.accountId,
            civil_date: transaction.civilDate ?? null, local_time: transaction.localTime ?? null,
            time_zone: transaction.timeZone ?? null, date_precision: transaction.datePrecision ?? null,
            category_id: transaction.categoryId ?? null, subcategory_id: transaction.subcategoryId ?? null,
            type: transaction.type, direction: transaction.direction, status: transaction.status,
            target_account_id: transaction.targetAccountId ?? null, merchant_name: transaction.merchantName ?? null,
            payment_method: transaction.paymentMethod ?? null, credit_card_hint: transaction.creditCardHint ?? null,
            dedupe_key: transaction.dedupeKey ?? null, notes: transaction.notes ?? null,
            created_at: transaction.createdAt, updated_at: transaction.updatedAt,
          });
        }

        reconcileTransactionChanges(
          state,
          transactions,
          [],
          civilDate(date),
          date.toISOString(),
        );
        state.transactions = [
          ...state.transactions.filter(
            tx => !transactions.some(next => next.id === tx.id),
          ),
          ...transactions,
        ];
        synchronizeSubscriptionState(
          state,
          civilDate(date),
          date.toISOString(),
        );
        yield* persistSubscriptionState(before, state);
        return undefined;
      });
    },
    deleteTransaction: async id => {
      const date = new Date();
      await runSQLiteTransaction(database, function* () {
        yield* reconcileSharedTransactionChanges([], id);
        const state = yield* loadSubscriptionState({
          today: civilDate(date),
          transactionId: id,
        });
        const before = JSON.parse(JSON.stringify(state)) as typeof state;
        reconcileTransactionChanges(
          state,
          [],
          [id],
          civilDate(date),
          date.toISOString(),
        );
        state.transactions = state.transactions.filter(tx => tx.id !== id);
        synchronizeSubscriptionState(
          state,
          civilDate(date),
          date.toISOString(),
        );
        yield* persistSubscriptionState(before, state);
        for (const table of [
          'envelope_movements',
          'amortization_schedule_items',
          'installment_purchases',
          'receipt_attachments',
          'transaction_splits',
        ]) {
          yield {
            sql: `DELETE FROM ${table} WHERE transaction_id = ?;`,
            values: [id],
          };
        }
        yield { sql: 'DELETE FROM transactions WHERE id = ?;', values: [id] };
        return undefined;
      });
    },
    deleteInstallmentPurchasesByTransactionId: async transactionId => {
      await database.executeSql('DELETE FROM installment_purchases WHERE transaction_id = ?;', [transactionId]);
    },
    updateTransactionCategory: async (id, categoryId) => {
      await database.executeSql(
        `UPDATE transactions SET ${SET_CATEGORY}, updated_at = ? WHERE id = ?;`,
        [categoryId, categoryId, new Date().toISOString(), id]
      );
    },
    updateTransactionsCategoryByDescription: async (description, categoryId) => {
      await database.executeSql(
        `UPDATE transactions SET ${SET_CATEGORY}, updated_at = ? WHERE description = ? OR merchant_name = ?;`,
        [categoryId, categoryId, new Date().toISOString(), description, description]
      );
    },
    saveMerchantMapping: async (rawMerchantText, categoryId) => {
      const id = 'mapping_' + Date.now();
      const now = new Date().toISOString();
      await database.executeSql(
        `INSERT OR REPLACE INTO merchant_mappings (
          id, raw_merchant_text, normalized_merchant_name, category_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?);`,
        [id, rawMerchantText, rawMerchantText, categoryId, now, now]
      );
    },
    getMerchantMapping: async rawMerchantText => {
      const [resultSet] = await database.executeSql(
        // The newest rule wins. Not by updated_at: deleting a category rewrites it in older rules.
        `SELECT category_id FROM merchant_mappings
          WHERE raw_merchant_text = ? COLLATE NOCASE OR normalized_merchant_name = ? COLLATE NOCASE
          ORDER BY created_at DESC, rowid DESC LIMIT 1;`,
        [rawMerchantText, rawMerchantText]
      );
      const rows = resultSetToRows(resultSet);
      const firstRow = rows[0];
      if (firstRow) {
        return readNullableString(firstRow, 'category_id') ?? null;
      }
      return null;
    },
    getAccountUses: async () => {
      const [resultSet] = await database.executeSql(
        // The 4x1000 is an expense that the app adds to a transfer: nobody chose its account.
        `SELECT type, account_id, category_id FROM transactions
          WHERE status <> 'cancelled' AND id NOT LIKE '%-4x1000'
            AND ((type IN ('expense', 'internalTransfer') AND direction = 'outflow') OR (type = 'income' AND direction = 'inflow'))
          GROUP BY type, account_id, category_id
          ORDER BY MAX(created_at) DESC, MAX(rowid) DESC;`,
      );
      return resultSetToRows(resultSet).map(row => ({
        type: readString(row, 'type') as TransactionType, accountId: readString(row, 'account_id'),
        categoryId: readNullableString(row, 'category_id'),
      }));
    },
  });
}
