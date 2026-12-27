import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { readString, resultSetToRows } from '../../../database/sqliteRows';
import type { InstallmentPurchase } from '../types';
import type { CreditCardReconciliationTransaction } from './readCreditCardReconciliationTransactions';

/** What the statements need from a plan. */
export type CardInstallmentPlan = Pick<InstallmentPurchase,
  'accountId' | 'transactionId' | 'installmentCount' | 'monthlyAmount' | 'status'>;

export type CardDebtRead = { movements: CreditCardReconciliationTransaction[]; installments: CardInstallmentPlan[] };

const FIELD = '\u001f';
const ROW = '\u001e';
/** Rows of the table in each block: about 40 KB, far from the 2 MB that Android accepts in one row. */
const BLOCK = 400;

/** Exact cents, or nothing: the complete reading is then used. It accepts no amount that `toExactCopCents` rejects (2^46 COP). */
const centsSql = (column: string) => `CASE WHEN abs(${column}) < 70368744177664
  AND CAST(ROUND(${column} * 100) AS INTEGER) / 100.0 = ${column} THEN CAST(ROUND(${column} * 100) AS INTEGER) ELSE '' END`;
const blockSql = (columns: string[]) => `group_concat(${columns.join(` || '${FIELD}' || `)}, '${ROW}') AS block`;

/**
 * Purchases, payments and plans of some cards, only for Home. Each value that crosses from Android to JavaScript costs
 * more than reading it, so SQLite joins the rows into blocks of text (docs/fase-4/DISENO_EXTRACTOS.md, §8.2).
 *
 * The conditions are those of `readCreditCardReconciliationTransactions`, and `cardDebtInBlocks.test.ts` compares both.
 * Undefined when a value does not fit in a block (an amount that is not exact to the cent, a separator inside an ID) or
 * there are more than 300 cards: the caller uses the complete reading.
 */
export async function readCardDebtInBlocks(
  database: SmartFinSQLiteDatabase,
  accountIds: string[],
): Promise<CardDebtRead | undefined> {
  if (accountIds.length === 0) return { movements: [], installments: [] };
  // Three copies of the IDs must fit the SQLite variable limit on API 24.
  if (accountIds.length > 300) return undefined;
  const placeholders = accountIds.map(() => '?').join(',');
  const civilDate = "NULLIF(civil_date, '')";

  const [planResult] = await database.executeSql(
    `SELECT ${blockSql(['created_at', centsSql('monthly_amount'), 'installment_count', 'status', 'account_id', 'transaction_id'])}
     FROM installment_purchases WHERE account_id IN (${placeholders}) GROUP BY rowid / ${BLOCK};`,
    accountIds,
  );
  const plans = splitBlocks(resultSetToRows(planResult).map(row => readString(row, 'block')), 6);
  // A damaged count: the complete reading reports it.
  if (!plans?.every(([, , count]) => count && Number.isFinite(Number(count)))) return undefined;

  const [movementResult] = await database.executeSql(
    `SELECT ${blockSql([
      'type', centsSql('amount'), `COALESCE(${civilDate}, substr(date, 1, 10))`,
      // As in getTransactions, the time only counts with a civil date.
      `CASE WHEN ${civilDate} IS NULL THEN '' ELSE COALESCE(local_time, '') END`,
      'account_id', "COALESCE(target_account_id, '')", 'id',
    ])}
     FROM transactions
     WHERE status != 'cancelled' AND (
       (type = 'expense' AND direction = 'outflow' AND account_id IN (${placeholders}))
       OR (type = 'creditCardPayment' AND (account_id IN (${placeholders}) OR target_account_id IN (${placeholders})))
     )
     GROUP BY rowid / ${BLOCK};`,
    [...accountIds, ...accountIds, ...accountIds],
  );
  const movements = splitBlocks(resultSetToRows(movementResult).map(row => readString(row, 'block')), 7);
  if (!movements) return undefined;

  return {
    // The order of getInstallmentPurchases: with two plans of one purchase, the oldest one counts.
    installments: plans.sort(([left], [right]) => left! < right! ? 1 : left! > right! ? -1 : 0)
      .map(([, cents, count, status, accountId, transactionId]) => ({
        accountId: accountId!, transactionId: transactionId!, installmentCount: Number(count),
        monthlyAmount: Number(cents) / 100, status: status as CardInstallmentPlan['status'],
      })),
    movements: movements.map(([type, cents, day, time, accountId, targetAccountId, id]) => ({
      id: id!, amount: Number(cents) / 100, date: day!, civilDate: day, localTime: time || undefined,
      accountId: accountId!, targetAccountId: targetAccountId || undefined,
      type: type as CreditCardReconciliationTransaction['type'],
      // The query already applied both conditions; they are not the stored values (a pending one, for example).
      direction: 'outflow', status: 'posted',
    })),
  };
}

/** The fields of every row, or undefined if one has another number of them or no cents (always the second one). */
function splitBlocks(blocks: string[], fields: number): string[][] | undefined {
  const rows = blocks.flatMap(block => block.split(ROW)).map(row => row.split(FIELD));
  return rows.every(row => row.length === fields && row[1] !== '') ? rows : undefined;
}
