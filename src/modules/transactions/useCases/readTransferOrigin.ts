import { readCurrentManualTransaction, type SqliteTransactionRepository } from '../repositories/sqliteTransactionRepository';
import type { Transaction } from '../types';

/**
 * The side of a transfer that is edited and deleted: `saveManualTransaction` keeps the incoming one as `<id>-in`.
 * Undefined if it is no longer saved.
 */
export async function readTransferOrigin(
  repository: Pick<SqliteTransactionRepository, 'getTransactions'>,
  transfer: Transaction,
): Promise<Transaction | undefined> {
  if (transfer.direction === 'outflow') return transfer;
  if (!transfer.id.endsWith('-in')) return undefined;
  const origin = await readCurrentManualTransaction(repository, transfer.id.slice(0, -'-in'.length));
  return origin?.type === 'internalTransfer' && origin.direction === 'outflow' ? origin : undefined;
}
