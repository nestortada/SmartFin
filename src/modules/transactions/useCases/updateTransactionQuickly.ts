import { reconcileCreditCardTransactions } from '../../creditCards/useCases/creditCardTransactionRelations';
import { isSelectableDebitAccount } from '../../accounts/useCases/systemAccounts';
import {
  requireInstallmentTermsWithinCents, saveManualTransaction, saveTransactionInstallments, TRANSFER_TAX_SUFFIX,
  type SaveManualTransactionParams, type ManualTransactionOperationType,
} from './saveManualTransaction';
import { withManualTransactionScope } from './manualTransactionScope';
import { CLOSED_CARD_EDIT_MESSAGE } from './saveManualTransaction';
import { readCurrentManualTransaction } from '../repositories/sqliteTransactionRepository';
import type { Transaction } from '../types';

type Dependencies = Pick<SaveManualTransactionParams, 'accountRepository' | 'transactionRepository' | 'creditCardRepository'>;
/** Earlier edits repeated this text; the whole tail is replaced. */
const INSTALLMENT_NOTE = /(?:\s*\|\s*Cuotas:\s*\d+(?:\s*\|\s*Sin intereses:\s*\d+)?)+/i;
/** `debitAccountId`: the account that paid, when the movement goes from credit to debit. Without it, the first active one. */
type QuickChange = { kind: 'paymentMethod'; operationType: ManualTransactionOperationType; debitAccountId?: string }
  | { kind: 'installments'; installmentCount: number; interestFreeCount: number };

/** No account can pay the movement: its message is for the person. */
export class DebitAccountError extends Error {}

/** What the detail offers. The 4x1000 never moves apart from its transfer; one left without it is changed in its form. */
export function quickChangesOf({ id, type, paymentMethod }: Pick<Transaction, 'id' | 'type' | 'paymentMethod'>) {
  const changesPayment = type === 'expense' && !id.endsWith(TRANSFER_TAX_SUFFIX);
  return { paymentMethod: changesPayment, installments: changesPayment && paymentMethod === 'credit' };
}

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
      .replace(INSTALLMENT_NOTE, '').trim();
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
    : accounts.find(account => account.status === 'active' && isSelectableDebitAccount(account)
      && (!change.debitAccountId || account.id === change.debitAccountId));
  if (!isCredit && !debitAccount) {
    throw new DebitAccountError(change.debitAccountId ? 'La cuenta elegida ya no está disponible. Elige otra.'
      : 'Crea una cuenta débito para mover esta transacción.');
  }
  const purchase = (await creditCardRepository.getInstallmentPurchases([transaction.accountId]))
    .find(value => value.transactionId === transaction.id);
  // Risk 31 (stage 4.2B): only the saved plan has installments; the text of a note never creates one.
  const installmentCount = purchase?.installmentCount ?? 1;
  const interestFreeCount = purchase ? Number(/Sin intereses:\s*(\d+)\s*$/i.exec(transaction.notes ?? '')?.[1] ?? 0) : 0;
  const notes = transaction.notes?.replace(/^(Débito|Crédito)\s*•\s*/, '');
  return saveManualTransaction({
    // A debit account never pays a credit purchase: without a card, the purchase waits to be classified.
    ...dependencies, accounts, accountId: !isCredit ? debitAccount?.id
      : currentAccount && isSelectableDebitAccount(currentAccount) ? undefined : transaction.accountId,
    editingTransaction: transaction, amount: transaction.amount,
    categoryId: transaction.categoryId, subcategoryId: transaction.subcategoryId,
    merchantName: transaction.merchantName ?? transaction.description,
    // A purchase without a plan keeps its text, which still fills the form.
    notes: isCredit && !purchase ? notes : notes?.replace(INSTALLMENT_NOTE, ''),
    creditCardHint: transaction.creditCardHint,
    operationType: change.operationType, transactionType: transaction.type,
    hasInterestFreeInstallments: interestFreeCount > 0,
    installmentCountInput: String(installmentCount), interestFreeInstallmentCountInput: String(interestFreeCount),
  });
}
