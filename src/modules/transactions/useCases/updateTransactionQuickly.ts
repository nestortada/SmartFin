import { reconcileCreditCardTransactions } from '../../creditCards/useCases/creditCardTransactionRelations';
import { isSelectableDebitAccount } from '../../accounts/useCases/systemAccounts';
import {
  requireInstallmentTermsWithinCents, saveManualTransaction, saveTransactionInstallments,
  type SaveManualTransactionParams, type ManualTransactionOperationType,
} from './saveManualTransaction';
import { withManualTransactionScope } from './manualTransactionScope';
import { CLOSED_CARD_EDIT_MESSAGE } from './saveManualTransaction';
import { readCurrentManualTransaction } from '../repositories/sqliteTransactionRepository';

type Dependencies = Pick<SaveManualTransactionParams, 'accountRepository' | 'transactionRepository' | 'creditCardRepository'>;
type QuickChange = { kind: 'paymentMethod'; operationType: ManualTransactionOperationType }
  | { kind: 'installments'; installmentCount: number; interestFreeCount: number };

export async function updateTransactionQuickly(
  dependencies: Dependencies,
  transactionId: string,
  change: QuickChange,
) {
  return withManualTransactionScope(dependencies, current =>
    updateTransactionQuicklyInScope(current, transactionId, change));
}

async function updateTransactionQuicklyInScope(
  dependencies: Dependencies,
  transactionId: string,
  change: QuickChange,
) {
  const { accountRepository, transactionRepository, creditCardRepository } = dependencies;
  // Actions can hold a row from an old page: use current persisted financial state.
  const transaction = await readCurrentManualTransaction(transactionRepository, transactionId);
  if (!transaction || transaction.type !== 'expense') {
    throw new Error('Esta acción rápida requiere un gasto existente.');
  }
  if (!Number.isFinite(transaction.amount) || transaction.amount <= 0) {
    throw new Error('Monto inválido.');
  }
  if (change.kind === 'installments') {
    const { installmentCount, interestFreeCount } = change;
    if (transaction.paymentMethod !== 'credit' || !Number.isFinite(installmentCount) ||
        installmentCount < 1 || !Number.isFinite(interestFreeCount) || interestFreeCount < 0) {
      throw new Error('Cuotas inválidas.');
    }
    // Owner, 2026-12-15: a purchase on a closed real card is not edited, installments included.
    if ((await accountRepository.getAccounts()).some(account => account.id === transaction.accountId &&
        account.type === 'creditCard' && account.status !== 'active')) throw new Error(CLOSED_CARD_EDIT_MESSAGE);
    await requireInstallmentTermsWithinCents({ creditCardRepository, previousTransaction: transaction, amount: transaction.amount, installmentCount });
    const notes = (transaction.notes || 'Crédito • Registro manual')
      .replace(/\s*\|\s*Cuotas:\s*\d+(\s*\|\s*Sin intereses:\s*\d+)?/i, '').trim();
    const updated = {
      ...transaction,
      notes: installmentCount <= 1 && interestFreeCount <= 0 ? notes
        : `${notes} | Cuotas: ${installmentCount}${interestFreeCount > 0 ? ` | Sin intereses: ${interestFreeCount}` : ''}`,
      updatedAt: new Date().toISOString(),
    };
    await transactionRepository.saveTransactions([updated]);
    await saveTransactionInstallments({ ...dependencies, transaction: updated, installmentCount, previousTransaction: transaction });
    await reconcileCreditCardTransactions(dependencies);
    return { transaction: updated, creditCardTarget: { missingCreditCard: false, creditCardHint: undefined } };
  }
  const accounts = await accountRepository.getAccounts();
  const isCredit = change.operationType === 'Crédito';
  const currentAccount = accounts.find(account => account.id === transaction.accountId);
  const debitAccount = currentAccount && isSelectableDebitAccount(currentAccount) ? currentAccount
    : accounts.find(account => account.status === 'active' && isSelectableDebitAccount(account));
  if (!isCredit && !debitAccount) throw new Error('Crea una cuenta débito para mover esta transacción.');
  const purchase = (await creditCardRepository.getInstallmentPurchases([transaction.accountId]))
    .find(value => value.transactionId === transaction.id);
  const installmentCount = purchase?.installmentCount ?? Number(transaction.notes?.match(/Cuotas:\s*(\d+)/i)?.[1] ?? 1);
  const interestFreeCount = Number(transaction.notes?.match(/Sin intereses:\s*(\d+)/i)?.[1] ?? 0);
  return saveManualTransaction({
    ...dependencies, accounts, accountId: isCredit ? transaction.accountId : debitAccount?.id,
    editingTransaction: transaction, amount: transaction.amount,
    categoryId: transaction.categoryId, subcategoryId: transaction.subcategoryId,
    merchantName: transaction.merchantName ?? transaction.description,
    notes: transaction.notes?.replace(/^(Débito|Crédito)\s*•\s*/, '')
      .replace(/\s*\|\s*Cuotas:\s*\d+(\s*\|\s*Sin intereses:\s*\d+)?/i, ''),
    creditCardHint: transaction.creditCardHint || transaction.merchantName || transaction.description,
    operationType: change.operationType, transactionType: transaction.type,
    hasInterestFreeInstallments: interestFreeCount > 0,
    installmentCountInput: String(installmentCount), interestFreeInstallmentCountInput: String(interestFreeCount),
  });
}
