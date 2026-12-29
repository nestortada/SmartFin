import type { CreditCardRepository } from '../../creditCards/repositories/sqliteCreditCardRepository';
import type { Transaction } from '../types';
import {
  readCurrentManualTransaction,
  type SqliteTransactionRepository,
} from '../repositories/sqliteTransactionRepository';

type FormOptions = { installmentCount: string; interestFreeInstallmentCount: string; transferTaxCharged: boolean; transferTax?: number };

export async function getManualTransactionFormOptions(
  { creditCardRepository, transactionRepository }: {
    creditCardRepository: Pick<CreditCardRepository, 'getInstallmentPurchases'>;
    transactionRepository: Pick<SqliteTransactionRepository, 'getTransactions'>;
  },
  transaction: Transaction,
): Promise<FormOptions> {
  // Risk 31 (stage 4.2B): the saved plan decides; without one, the note only fills the form. Earlier edits repeated the
  // text, so the last one counts. The interest-free installments are only stored in the note.
  const plan = (await creditCardRepository.getInstallmentPurchases([transaction.accountId]))
    .find(purchase => purchase.transactionId === transaction.id);
  const note = /Cuotas:\s*(\d+)(?:\s*\|\s*Sin intereses:\s*(\d+))?\s*$/i.exec(transaction.notes ?? '');
  const installmentCount = String(plan?.installmentCount ?? note?.[1] ?? 1);
  const interestFree = note?.[2] ?? '';
  const tax = transaction.type === 'internalTransfer'
    ? await readCurrentManualTransaction(transactionRepository, `${transaction.id}-4x1000`) : undefined;
  return {
    installmentCount,
    interestFreeInstallmentCount: Number(interestFree) <= Number(installmentCount) ? interestFree : '',
    transferTaxCharged: Boolean(tax),
    transferTax: tax?.amount,
  };
}
