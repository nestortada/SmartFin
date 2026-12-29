import type { Account } from '../../accounts';
import type { SqliteAccountRepository } from '../../accounts/repositories/sqliteAccountRepository';
import type { CreditCardRepository } from '../../creditCards/repositories';
import type { InstallmentPurchase } from '../../creditCards/types';
import {
  reconcileCreditCardTransactions,
  isSameCardName,
  resolveCreditCardTransactionTarget,
  type ResolveCreditCardTransactionTargetResult,
  UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID,
} from '../../creditCards/useCases';
import { recordInitialInstallmentRevision } from '../../creditCards/useCases/initialInstallmentRevision';
import {
  requireNoActiveInstallmentAllocations,
  reverseActivePaymentAllocations,
} from '../../creditCards/useCases/installmentAllocationReversal';
import { readCurrentManualTransaction, type SqliteTransactionRepository } from '../repositories/sqliteTransactionRepository';
import type { Transaction, TransactionType } from '../types';
import { requireCurrentTransaction, withManualTransactionScope } from './manualTransactionScope';
import { isSQLiteParticipant } from '../../../database/managedSQLite';
import {
  isSystemAccount, SYSTEM_ACCOUNT_BALANCE_MESSAGE, SYSTEM_ACCOUNT_LEGACY_MESSAGE,
} from '../../accounts/useCases/systemAccounts';
import { repositorySQLiteDatabase } from '../../../database/sqliteRepositoryScope';
import { encodeTransactionDate, parseTransactionDate, requireNotFutureDate, transactionDateKey, type TransactionDate } from '../../../shared/utils/transactionDate';
import { addCopAmounts } from '../../../shared/utils/exactCopCents';
import {
  CopAmountValidationError, INVALID_COP_AMOUNT_MESSAGE, requireInstallmentCountWithinCents, requireValidCopAmountCents,
  validCopAmountCents,
} from '../../../shared/utils/copAmountValidation';

const LEGACY_AMOUNT_INSTALLMENTS_MESSAGE =
  'El importe guardado tiene más de dos decimales: corrígelo antes de cambiar las cuotas.';

export type ManualTransactionOperationType = 'Débito' | 'Crédito';

type ManualAccountRepository = Pick<SqliteAccountRepository, 'getAccounts' | 'saveAccounts'>;

type ManualTransactionRepository = Pick<
  SqliteTransactionRepository,
  'deleteInstallmentPurchasesByTransactionId' | 'deleteTransaction' | 'getTransactions' | 'saveTransactions'
>;

export type SaveManualTransactionParams = {
  accountId?: string;
  accountRepository: ManualAccountRepository;
  accounts: Account[];
  amount: number;
  categoryId?: string;
  subcategoryId?: string;
  creditCardHint?: string;
  creditCardRepository: CreditCardRepository;
  currentDate?: Date;
  transactionDate?: Date | string;
  occurrence?: TransactionDate;
  now?: Date;
  dedupeKey?: string;
  editingTransaction?: Transaction | null;
  hasInterestFreeInstallments: boolean;
  installmentCountInput: string;
  interestFreeInstallmentCountInput: string;
  merchantName: string;
  notes?: string;
  operationType: ManualTransactionOperationType;
  targetAccountId?: string;
  transactionRepository: ManualTransactionRepository;
  transactionType: TransactionType;
  transferTaxCharged?: boolean;
};

export type SaveManualTransactionResult = {
  creditCardTarget: ResolveCreditCardTransactionTargetResult;
  isCreditCardExpense: boolean;
  transaction: Transaction;
  transactions: Transaction[];
};

type AccountImpact = {
  balanceDelta: number;
  debtDelta: number;
};

function isCreditOperation(operationType: ManualTransactionOperationType): boolean {
  return operationType.toLowerCase().includes('cr');
}

function getAccountImpact(
  transaction: Transaction,
  account: Account,
  role: 'source' | 'target' = 'source',
): AccountImpact {
  if (transaction.type === 'internalTransfer') {
    return {
      balanceDelta: role === 'target' ? transaction.amount : -transaction.amount,
      debtDelta: 0,
    };
  }

  const isIncomeTransaction = transaction.direction === 'inflow' || transaction.type === 'income';
  const isCreditExpense = !isIncomeTransaction && account.type === 'creditCard';

  return {
    balanceDelta: isIncomeTransaction ? transaction.amount : isCreditExpense ? 0 : -transaction.amount,
    debtDelta: isCreditExpense ? transaction.amount : 0,
  };
}

function applyAccountImpact(
  account: Account,
  transaction: Transaction,
  multiplier: 1 | -1,
  role: 'source' | 'target' = 'source',
): Account {
  const impact = getAccountImpact(transaction, account, role);
  // 6B.1: exact cents for canonical two-decimal values; previous binary sum otherwise.
  const nextDebtAmount = addCopAmounts(account.debtBalance?.amount ?? 0, impact.debtDelta * multiplier, 'manualTransaction.debt').amount;

  return {
    ...account,
    balance: {
      ...account.balance,
      amount: addCopAmounts(account.balance.amount, impact.balanceDelta * multiplier, 'manualTransaction.balance').amount,
    },
    ...(account.type === 'creditCard'
      ? {
          debtBalance: {
            amount: Math.max(0, nextDebtAmount),
            currency: account.currency,
          },
        }
      : {}),
    updatedAt: new Date().toISOString(),
  };
}

function shouldApplyBalanceImpact(transaction: Transaction, account: Account): boolean {
  return account.type !== 'creditCard' && transaction.paymentMethod !== 'credit';
}

function getTransactionDirection(transactionType: TransactionType): Transaction['direction'] {
  if (transactionType === 'income') {
    return 'inflow';
  }

  return 'outflow';
}

function buildTransactionNotes({
  installmentCount,
  interestFreeInstallmentCount,
  isCreditCardExpense,
  notes,
  operationType,
  transactionType,
}: {
  installmentCount: number;
  interestFreeInstallmentCount: number;
  isCreditCardExpense: boolean;
  notes?: string;
  operationType: ManualTransactionOperationType;
  transactionType: TransactionType;
}): string {
  const installmentNotes = isCreditCardExpense && installmentCount > 1
    ? ` | Cuotas: ${installmentCount}${interestFreeInstallmentCount ? ` | Sin intereses: ${interestFreeInstallmentCount}` : ''}`
    : '';
  const baseNotes = notes ? notes : 'Registro manual';
  const prefix = transactionType === 'internalTransfer' ? 'Transferencia' : operationType;

  return `${prefix} • ${baseNotes}${installmentNotes}`;
}

function normalizeInstallmentCount(value: string): number {
  return Math.max(1, Number(value) || 1);
}

function normalizeInterestFreeInstallmentCount({
  enabled,
  installmentCount,
  value,
}: {
  enabled: boolean;
  installmentCount: number;
  value: string;
}): number {
  if (!enabled) {
    return 0;
  }

  return Math.min(Math.max(1, Number(value) || installmentCount), installmentCount);
}

function applyTransactionImpact({
  accounts,
  accountUpdates,
  multiplier,
  transaction,
}: {
  accounts: Account[];
  accountUpdates: Map<string, Account>;
  multiplier: 1 | -1;
  transaction: Transaction;
}) {
  const getMutableAccount = (candidateAccountId: string) =>
    accountUpdates.get(candidateAccountId) ?? accounts.find(account => account.id === candidateAccountId);

  const sourceAccount = getMutableAccount(transaction.accountId);
  if (sourceAccount && shouldApplyBalanceImpact(transaction, sourceAccount)) {
    accountUpdates.set(
      sourceAccount.id,
      applyAccountImpact(sourceAccount, transaction, multiplier, 'source'),
    );
  }

  if (transaction.type !== 'internalTransfer' || !transaction.targetAccountId) {
    return;
  }

  const targetAccount = getMutableAccount(transaction.targetAccountId);
  if (targetAccount && shouldApplyBalanceImpact(transaction, targetAccount)) {
    accountUpdates.set(
      targetAccount.id,
      applyAccountImpact(targetAccount, transaction, multiplier, 'target'),
    );
  }
}

function buildTransferCompanionTransaction({
  now,
  sourceTransaction,
}: {
  now: string;
  sourceTransaction: Transaction;
}): Transaction {
  return {
    ...sourceTransaction,
    id: `${sourceTransaction.id}-in`,
    // The principal owns the command's unique key; this leg shares its atomic save.
    dedupeKey: undefined,
    accountId: sourceTransaction.targetAccountId as string,
    description: `Entrada: ${sourceTransaction.description}`,
    direction: 'inflow',
    merchantName: `Entrada: ${sourceTransaction.merchantName ?? sourceTransaction.description}`,
    notes: sourceTransaction.notes?.replace('Transferencia', 'Entrada transferencia'),
    targetAccountId: sourceTransaction.accountId,
    updatedAt: now,
  };
}

function buildTransferTaxTransaction({
  now,
  sourceTransaction,
}: {
  now: string;
  sourceTransaction: Transaction;
}): Transaction {
  const taxAmount = Math.max(1, Math.round(sourceTransaction.amount * 0.004));

  return {
    id: `${sourceTransaction.id}-4x1000`,
    accountId: sourceTransaction.accountId,
    amount: taxAmount,
    createdAt: sourceTransaction.createdAt,
    currency: sourceTransaction.currency,
    date: sourceTransaction.date,
    civilDate: sourceTransaction.civilDate,
    localTime: sourceTransaction.localTime,
    timeZone: sourceTransaction.timeZone,
    datePrecision: sourceTransaction.datePrecision,
    description: 'Impuesto 4x1000',
    direction: 'outflow',
    merchantName: 'Impuesto 4x1000',
    notes: 'Débito • Cobro 4x1000 por transferencia',
    paymentMethod: 'debit',
    status: sourceTransaction.status,
    type: 'expense',
    updatedAt: now,
  };
}

export function getNextMonthDueDate(fromDate: string): string {
  const dueDate = new Date(fromDate);
  dueDate.setMonth(dueDate.getMonth() + 1);
  return dueDate.toISOString();
}

/**
 * D-Z (fase 1b), before any write: a plan whose terms are created or changed needs at least one cent per installment.
 * A stored plan whose total and count do not change is kept as it is (existing plans are never rewritten).
 */
export async function requireInstallmentTermsWithinCents({ creditCardRepository, previousTransaction, amount, installmentCount }: {
  creditCardRepository: CreditCardRepository;
  previousTransaction?: Pick<Transaction, 'id' | 'accountId' | 'amount' | 'paymentMethod'> | null;
  amount: number;
  installmentCount: number;
}): Promise<void> {
  if (installmentCount <= 1) return;
  const existing = previousTransaction?.paymentMethod === 'credit'
    ? (await creditCardRepository.getInstallmentPurchases([previousTransaction.accountId]))
      .find(purchase => purchase.transactionId === previousTransaction.id)
    : undefined;
  if (existing && existing.installmentCount === installmentCount && existing.totalAmount === amount) return;
  // A stored amount outside the contract cannot get new installment terms; say why instead of blaming the user's input.
  if (previousTransaction?.amount === amount && validCopAmountCents(amount) === undefined)
    throw new CopAmountValidationError(LEGACY_AMOUNT_INSTALLMENTS_MESSAGE);
  requireInstallmentCountWithinCents(amount, installmentCount);
}

export async function saveTransactionInstallments({
  creditCardRepository,
  transactionRepository,
  transaction,
  installmentCount,
  previousTransaction,
}: {
  creditCardRepository: CreditCardRepository;
  transactionRepository: ManualTransactionRepository;
  transaction: Transaction;
  installmentCount: number;
  previousTransaction?: Transaction | null;
}): Promise<void> {
  if (transaction.paymentMethod !== 'credit' || installmentCount <= 1) {
    // 1a.4B: removing a plan with active allocations is rejected before the write (debit or one installment).
    if (previousTransaction?.paymentMethod === 'credit')
      await requireNoActiveInstallmentAllocations({ creditCardRepository, purchaseTransactionIds: [transaction.id] });
    await transactionRepository.deleteInstallmentPurchasesByTransactionId(transaction.id);
    return;
  }
  const existing = previousTransaction
    ? (await creditCardRepository.getInstallmentPurchases([previousTransaction.accountId]))
      .find(purchase => purchase.transactionId === transaction.id)
    : undefined;
  const unchangedTerms = existing && existing.installmentCount === installmentCount &&
    existing.totalAmount === transaction.amount && existing.currency === transaction.currency;
  const purchase: InstallmentPurchase = {
    id: existing?.id ?? `installment-${transaction.id}`,
    accountId: transaction.accountId,
    createdAt: existing?.createdAt ?? transaction.createdAt,
    currency: transaction.currency,
    firstDueDate: unchangedTerms && previousTransaction?.date === transaction.date
      ? existing.firstDueDate : transaction.civilDate ? nextCivilMonth(transaction.civilDate) : getNextMonthDueDate(transaction.date),
    installmentCount,
    merchantName: transaction.merchantName,
    monthlyAmount: unchangedTerms ? existing.monthlyAmount : Math.round(transaction.amount / installmentCount),
    paidInstallments: unchangedTerms ? existing.paidInstallments : 0,
    status: unchangedTerms ? existing.status : 'active',
    totalAmount: transaction.amount,
    transactionId: transaction.id,
    updatedAt: transaction.updatedAt,
  };
  // 1a.4B: the terms the `purchaseEdit` trigger watches cannot change under an active allocation.
  if (existing && (existing.totalAmount !== purchase.totalAmount || existing.installmentCount !== purchase.installmentCount ||
      existing.currency !== purchase.currency || existing.accountId !== purchase.accountId ||
      existing.firstDueDate !== purchase.firstDueDate)) {
    await requireNoActiveInstallmentAllocations({ creditCardRepository, purchaseTransactionIds: [transaction.id] });
  }
  await creditCardRepository.saveInstallmentPurchases([purchase]);
  // 1a.4A: a plan row created now (new purchase, or recreated after `purchaseRemoval`) gets its revision 0 in the
  // same participant. An existing plan keeps its history: changed terms are appended by the `purchaseEdit` trigger.
  if (!existing) {
    await recordInitialInstallmentRevision({
      creditCardRepository, purchase, purchaseDate: transactionDateKey(transaction), createdAt: transaction.updatedAt,
    });
  }
}

const requests = new WeakMap<SaveManualTransactionParams, Promise<SaveManualTransactionResult>>();
function nextCivilMonth(date: string): string {
  const next = new Date(`${date}T12:00:00Z`);
  const day = next.getUTCDate();
  next.setUTCMonth(next.getUTCMonth() + 1, 1);
  const last = new Date(next.getTime());
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  next.setUTCDate(Math.min(day, last.getUTCDate()));
  return next.toISOString().slice(0, 10);
}
let manualIdSequence = 0;

export async function saveManualTransaction(params: SaveManualTransactionParams): Promise<SaveManualTransactionResult> {
  const database = repositorySQLiteDatabase(params.transactionRepository);
  // An existing participant's result is provisional until its outer owner commits.
  const participant = database && isSQLiteParticipant(database);
  const existing = participant ? undefined : requests.get(params);
  if (existing) return existing;
  const result = withManualTransactionScope(params, async (dependencies, persisted) => {
    if (!persisted) return saveManualTransactionInScope(params);
    const accounts = await dependencies.accountRepository.getAccounts();
    const editingTransaction = params.editingTransaction
      ? requireCurrentTransaction(params.editingTransaction,
        await readCurrentManualTransaction(dependencies.transactionRepository, params.editingTransaction.id)) : undefined;
    requirePrincipalTransaction(editingTransaction);
    requireImpactAccounts(accounts, editingTransaction);
    return saveManualTransactionInScope({ ...params, ...dependencies, accounts, editingTransaction }, true);
  });
  // Same request object cannot be executed twice, including after an unknown result.
  // This is runtime protection, not a durable receipt for newly constructed commands.
  if (!participant) requests.set(params, result);
  return result;
}

/**
 * 1a.4B: fields whose change makes an edit of a payment a real financial edit (amount, accounts, kind, state or date).
 * Description, merchant, category and notes are not: those edits keep the allocation.
 */
const PAYMENT_FINANCIAL_FIELDS = [
  'amount', 'accountId', 'targetAccountId', 'type', 'direction', 'status', 'currency',
  'date', 'civilDate', 'localTime', 'timeZone', 'datePrecision', 'paymentMethod',
] as const satisfies readonly (keyof Transaction)[];

function paymentChangesFinancially(previous: Transaction, next: Transaction): boolean {
  return PAYMENT_FINANCIAL_FIELDS.some(field => previous[field] !== next[field]);
}

/**
 * H3 (fase 1b): fields that decide which balances an edit moves (accounts, kind and whether it is paid on credit). A
 * stored payment method of null moves balances as debit (`shouldApplyBalanceImpact`), so it matches 'debit'. The target
 * account only moves money for transfers (destination balance) and card payments (card debt).
 */
function keepsBalanceIdentity(
  previous: Transaction,
  next: Pick<Transaction, 'targetAccountId' | 'type' | 'paymentMethod'> & { accountId?: string },
): boolean {
  const targetMovesMoney = next.type === 'internalTransfer' || next.type === 'creditCardPayment';
  return previous.accountId === next.accountId && previous.type === next.type &&
    (previous.paymentMethod === 'credit') === (next.paymentMethod === 'credit') &&
    (!targetMovesMoney || (previous.targetAccountId ?? undefined) === (next.targetAccountId ?? undefined));
}

/** Its message is for the person: the screen shows it as it is. */
export class TransferEditError extends Error {}

const CLOSED_TRANSFER_ACCOUNT_MESSAGE = 'Una de las cuentas de la transferencia está cerrada. Elige dos cuentas activas para guardarla.';
const TRANSFER_TAX_MESSAGE = 'El 4x1000 sale de la misma cuenta que su transferencia: no se puede cambiar su cuenta, tipo ni forma de pago por separado. Para moverlo, edita la transferencia.';
export const TRANSFER_TAX_SUFFIX = '-4x1000';

/** The debt of a card counts what is on its account, whatever its payment method says. */
const isOnCard = (transaction: Transaction | undefined, accounts: Account[]) => transaction !== undefined &&
  (transaction.paymentMethod === 'credit' || accounts.some(({ id, type }) => id === transaction.accountId && type === 'creditCard'));

/**
 * Owner, 2026-12-28: the 4x1000 does not change of account, payment method or type apart from its transfer. The one that an
 * earlier version left elsewhere is still edited, and can go back to a debit of the account of its transfer.
 */
async function requireTransferTaxStays(
  transactionRepository: ManualTransactionRepository, previous: Transaction, next: Parameters<typeof keepsBalanceIdentity>[1],
) {
  if (!previous.id.endsWith(TRANSFER_TAX_SUFFIX) || keepsBalanceIdentity(previous, next)) return;
  const transfer = await readCurrentManualTransaction(transactionRepository, previous.id.slice(0, -TRANSFER_TAX_SUFFIX.length));
  if (transfer?.type !== 'internalTransfer') return;
  if (next.type !== 'expense' || next.paymentMethod === 'credit' || next.accountId !== transfer.accountId) throw new TransferEditError(TRANSFER_TAX_MESSAGE);
}

export const CLOSED_CARD_EDIT_MESSAGE = 'La tarjeta de esta compra está cerrada: elige una tarjeta activa para editarla.';

/**
 * D-F3 (b), owner 2026-12-15: a movement that moves money never touches a system account, and an edit of a legacy one
 * is accepted only if nothing that moves balances changes (same amount and balance identity).
 */
function requireNoSystemAccountImpact(
  next: Pick<Transaction, 'targetAccountId' | 'type' | 'paymentMethod' | 'amount'> & { accountId?: string },
  previous?: Transaction,
) {
  // 2.2C: the target counts for transfers and card payments, the two types whose target moves money.
  const touches = (movement: typeof next) => movement.paymentMethod !== 'credit' &&
    [movement.accountId, movement.type === 'internalTransfer' || movement.type === 'creditCardPayment'
      ? movement.targetAccountId : undefined]
      .some(id => id !== undefined && isSystemAccount({ id }));
  if (!touches(next) && !(previous && touches(previous))) return;
  if (!previous || !touches(previous)) throw new Error(SYSTEM_ACCOUNT_BALANCE_MESSAGE);
  if (previous.amount !== next.amount || !keepsBalanceIdentity(previous, next)) throw new Error(SYSTEM_ACCOUNT_LEGACY_MESSAGE);
}

function requirePrincipalTransaction(transaction?: Transaction) {
  if (transaction?.type === 'internalTransfer' && transaction.direction === 'inflow') {
    throw new Error('Edita o elimina la transferencia desde su movimiento de origen.');
  }
}

function requireImpactAccounts(accounts: Account[], transaction?: Transaction) {
  if (!transaction) return;
  if (!accounts.some(account => account.id === transaction.accountId) ||
      (transaction.targetAccountId && !accounts.some(account => account.id === transaction.targetAccountId))) {
    throw new Error('Las cuentas del movimiento ya no existen.');
  }
}

async function saveManualTransactionInScope(
  params: SaveManualTransactionParams,
  persisted = false,
): Promise<SaveManualTransactionResult> {
  const {
    accountId,
    accountRepository,
    accounts,
    amount,
    categoryId,
    subcategoryId,
    creditCardHint,
    creditCardRepository,
    currentDate = new Date(),
    transactionDate,
    occurrence,
    now: requestedNow,
    dedupeKey,
    editingTransaction,
    hasInterestFreeInstallments,
    installmentCountInput,
    interestFreeInstallmentCountInput,
    merchantName,
    notes,
    operationType,
    targetAccountId: requestedTargetAccountId,
    transactionRepository,
    transactionType,
    transferTaxCharged,
  } = params;
  const isCreditCardExpense =
    transactionType !== 'income' &&
    transactionType !== 'internalTransfer' &&
    transactionType !== 'creditCardPayment' &&
    isCreditOperation(operationType);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new CopAmountValidationError(INVALID_COP_AMOUNT_MESSAGE);
  }
  // D5 (fase 1b): a new or changed amount must be exact to the cent. An edit that keeps the stored amount keeps it as
  // it is, even outside the contract: existing data is never rewritten and stays editable. H3 (2026-12-02): only while
  // nothing that moves balances changes. This first check covers what is known before resolving the card target, so a
  // rejection never follows the creation of the unclassified card account: a credit purchase keeps its account only if
  // the selected one resolves to itself without writes (an active card, or the unclassified account that already
  // exists; D-F4 may reactivate a closed one, and in SQLite a later rejection rolls that write back). The full check runs
  // once the movement is built (a hint may still resolve to another card, without writes).
  const isTransfer = transactionType === 'internalTransfer';
  const selectedAccount = accounts.find(account => account.id === accountId);
  const resolvesWithoutWrites = selectedAccount !== undefined && (selectedAccount.id === UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID ||
    (selectedAccount.type === 'creditCard' && selectedAccount.status === 'active'));
  const requested: Parameters<typeof keepsBalanceIdentity>[1] = {
    accountId: isCreditCardExpense && !resolvesWithoutWrites ? undefined : accountId,
    targetAccountId: isTransfer ? requestedTargetAccountId : transactionType === 'creditCardPayment'
      ? requestedTargetAccountId ?? editingTransaction?.targetAccountId : undefined,
    paymentMethod: isCreditCardExpense ? 'credit' : 'debit',
    type: transactionType,
  };
  if (!editingTransaction || editingTransaction.amount !== amount || !keepsBalanceIdentity(editingTransaction, requested))
    requireValidCopAmountCents(amount);

  // 2.2B guards: after the amount checks (an invalid amount keeps its own message) and before any read or write that
  // resolves the card target.
  requireNoSystemAccountImpact({
    accountId, amount, paymentMethod: isCreditCardExpense ? 'credit' : 'debit', type: transactionType,
    targetAccountId: transactionType === 'internalTransfer' ? requestedTargetAccountId
      : transactionType === 'creditCardPayment' ? requestedTargetAccountId ?? editingTransaction?.targetAccountId : undefined,
  }, editingTransaction ?? undefined);
  // Owner, 2026-12-15: an edit of a credit purchase never lands on a closed real card and never moves on its own
  // from one (with no account chosen, the card it is on is the one that counts). Another active card can be chosen.
  const editedCardId = accountId ?? editingTransaction?.accountId;
  if (editingTransaction && isCreditCardExpense &&
      accounts.some(account => account.id === editedCardId && account.type === 'creditCard' && account.status !== 'active')) {
    throw new Error(CLOSED_CARD_EDIT_MESSAGE);
  }
  if (editingTransaction) await requireTransferTaxStays(transactionRepository, editingTransaction, requested);

  const nowDate = requestedNow ?? currentDate;
  const now = nowDate.toISOString();
  const effectiveTransactionDate = transactionDate instanceof Date
    ? transactionDate.toISOString()
    : transactionDate ?? editingTransaction?.date ?? currentDate.toISOString();
  // C6: a new card payment always stores its civil day in Colombia; an edit keeps the stored date fields.
  const dateFields = occurrence ? encodeTransactionDate(occurrence)
    : transactionType === 'creditCardPayment' && !editingTransaction
      ? encodeTransactionDate(parseTransactionDate(effectiveTransactionDate))
    : transactionDate !== undefined
    ? { date: effectiveTransactionDate }
    : { date: effectiveTransactionDate, ...(editingTransaction?.civilDate ? {
      civilDate: editingTransaction.civilDate, localTime: editingTransaction.localTime,
      timeZone: editingTransaction.timeZone, datePrecision: editingTransaction.datePrecision,
    } : {}) };
  // D-U14: before any write. An edit that keeps the stored day is accepted, even if that day is in the future.
  // The real clock, not `now` or `currentDate`: a parameter of the caller must not move today.
  const chosenDay = occurrence?.date ?? (transactionDate !== undefined || !editingTransaction
    ? parseTransactionDate(effectiveTransactionDate).date : undefined);
  if (chosenDay && !(editingTransaction && chosenDay === transactionDateKey(editingTransaction))) {
    requireNotFutureDate(chosenDay, new Date());
  }
  const installmentCount = normalizeInstallmentCount(installmentCountInput);
  const interestFreeInstallmentCount = normalizeInterestFreeInstallmentCount({
    enabled: hasInterestFreeInstallments,
    installmentCount,
    value: interestFreeInstallmentCountInput,
  });
  if (!Number.isFinite(installmentCount) || !Number.isFinite(interestFreeInstallmentCount)) {
    throw new Error('Cuotas inválidas.');
  }
  if (isCreditCardExpense) {
    await requireInstallmentTermsWithinCents({ creditCardRepository, previousTransaction: editingTransaction, amount, installmentCount });
  }
  // An edit that does not touch the name of a pending purchase never moves it to a card, even if one has that name.
  const writtenCardName = creditCardHint?.trim();
  const staysPending = editingTransaction?.paymentMethod === 'credit' && editingTransaction.accountId === UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID
    && (!accountId || accountId === editingTransaction.accountId) && writtenCardName === editingTransaction.creditCardHint?.trim();
  // Without a written card the stored name is the merchant: it follows it, or the old one would pass for a written name.
  const storedMerchantAsName = staysPending && isSameCardName(writtenCardName, editingTransaction.merchantName);
  const creditCardTarget = await resolveCreditCardTransactionTarget({
    accountRepository,
    accounts,
    creditCardHint: staysPending ? undefined : writtenCardName,
    isCreditTransaction: isCreditCardExpense,
    rawText: (storedMerchantAsName ? merchantName : writtenCardName) || selectedAccount?.name || merchantName,
    selectedAccountId: accountId,
  });
  const targetAccountId = transactionType === 'internalTransfer'
    ? requestedTargetAccountId
    : creditCardTarget.accountId ?? accountId;

  if (!targetAccountId) {
    throw new Error('Selecciona una cuenta o indica la tarjeta pendiente.');
  }

  if (transactionType === 'internalTransfer') {
    if (!accountId || !requestedTargetAccountId) {
      throw new Error('Selecciona cuenta origen y destino.');
    }

    if (accountId === requestedTargetAccountId) {
      throw new Error('La cuenta origen y destino deben ser diferentes.');
    }
  }

  // Accounts the balance impacts start from. In SQLite, the rows read after resolving the card target: D-F4 may have
  // just reactivated «Tarjeta por clasificar», and the earlier read would save it back as closed. That resolution is the
  // only write between both reads, and a credit purchase moves no balance, so nothing else changes.
  // Since 2.2B no edit moves that account's balance (requireNoSystemAccountImpact): this stays as a defense.
  let impactAccounts = accounts;
  if (persisted) {
    const currentAccounts = await accountRepository.getAccounts();
    impactAccounts = currentAccounts;
    const source = currentAccounts.find(account => account.id ===
      (transactionType === 'internalTransfer' ? accountId : targetAccountId));
    const target = currentAccounts.find(account => account.id === requestedTargetAccountId);
    if (editingTransaction && transactionType === 'internalTransfer' && source && target &&
        (source.status !== 'active' || target.status !== 'active')) throw new TransferEditError(CLOSED_TRANSFER_ACCOUNT_MESSAGE);
    if (!source || source.status !== 'active' || source.currency !== (editingTransaction?.currency ?? 'COP')) {
      throw new Error('Selecciona una cuenta activa con moneda compatible.');
    }
    if (transactionType === 'internalTransfer' && (!target || target.status !== 'active' ||
        target.currency !== source.currency || !['cash', 'bankAccount', 'savingsAccount'].includes(source.type) ||
        !['cash', 'bankAccount', 'savingsAccount'].includes(target.type))) {
      throw new Error('Selecciona cuentas compatibles para la transferencia.');
    }
  }

  const transaction: Transaction = {
    id: editingTransaction?.id ?? `tx_manual_${Date.now()}${persisted ? `_${manualIdSequence++}` : ''}`,
    accountId: transactionType === 'internalTransfer' ? accountId as string : targetAccountId,
    amount,
    categoryId: categoryId || undefined,
    subcategoryId: subcategoryId || undefined,
    createdAt: editingTransaction?.createdAt ?? now,
    creditCardHint: isCreditCardExpense ? creditCardTarget.creditCardHint : undefined,
    currency: editingTransaction?.currency ?? 'COP',
    ...dateFields,
    description: editingTransaction && merchantName === (editingTransaction.merchantName ?? editingTransaction.description)
      ? editingTransaction.description : merchantName,
    dedupeKey: dedupeKey ?? editingTransaction?.dedupeKey,
    direction: editingTransaction?.type === transactionType
      ? editingTransaction.direction : getTransactionDirection(transactionType),
    merchantName,
    notes: buildTransactionNotes({
      installmentCount,
      interestFreeInstallmentCount,
      isCreditCardExpense,
      notes,
      operationType,
      transactionType,
    }),
    paymentMethod: isCreditCardExpense ? 'credit' : 'debit',
    status: editingTransaction?.status ?? 'posted',
    targetAccountId: transactionType === 'internalTransfer' ? requestedTargetAccountId
      : transactionType === 'creditCardPayment'
        ? requestedTargetAccountId ?? editingTransaction?.targetAccountId : undefined,
    type: transactionType,
    updatedAt: now,
  };
  // H3, full check before any write: the resolved card target may differ from the stored account.
  if (editingTransaction && !keepsBalanceIdentity(editingTransaction, transaction)) {
    requireValidCopAmountCents(amount);
    await requireTransferTaxStays(transactionRepository, editingTransaction, transaction);
  }

  if (persisted && !editingTransaction) {
    for (const id of [transaction.id, `${transaction.id}-in`, `${transaction.id}-4x1000`]) {
      if (await readCurrentManualTransaction(transactionRepository, id)) {
        throw new Error('La identidad del movimiento ya existe. Actualiza el historial antes de registrarlo.');
      }
    }
  }

  // 1a.4B, D6: a real edit of a card payment reverses all its active allocations first, in this transaction.
  // Nothing is re-imputed: a new allocation needs a new explicit command.
  if (persisted && editingTransaction?.type === 'creditCardPayment' && paymentChangesFinancially(editingTransaction, transaction)) {
    await reverseActivePaymentAllocations({ creditCardRepository, paymentTransactionId: editingTransaction.id, reversedAt: now });
  }

  const accountUpdates = new Map<string, Account>();
  let existingTransferTax: Transaction | undefined;

  if (editingTransaction) {
    applyTransactionImpact({
      accounts: impactAccounts,
      accountUpdates,
      multiplier: -1,
      transaction: editingTransaction,
    });

    if (editingTransaction.type === 'internalTransfer') {
      const transactions = await transactionRepository.getTransactions();
      existingTransferTax = transactions.find(
        candidate => candidate.id === `${editingTransaction.id}-4x1000`,
      );
      if (existingTransferTax) {
        if (isOnCard(existingTransferTax, impactAccounts))
          await requireNoActiveInstallmentAllocations({ creditCardRepository, purchaseTransactionIds: [existingTransferTax.id] });
        applyTransactionImpact({
          accounts: impactAccounts,
          accountUpdates,
          multiplier: -1,
          transaction: existingTransferTax,
        });
      }
    }
  }

  applyTransactionImpact({
    accounts: impactAccounts,
    accountUpdates,
    multiplier: 1,
    transaction,
  });

  const companionTransaction = transaction.type === 'internalTransfer'
    ? buildTransferCompanionTransaction({ now, sourceTransaction: transaction })
    : undefined;
  const transferTaxTransaction = transaction.type === 'internalTransfer' && (transferTaxCharged ?? Boolean(existingTransferTax))
    ? buildTransferTaxTransaction({ now, sourceTransaction: transaction })
    : undefined;
  if (transferTaxTransaction && existingTransferTax && editingTransaction?.amount === transaction.amount)
    transferTaxTransaction.amount = existingTransferTax.amount;
  // The person may have put the tax in a category: the edit of the transfer does not ask for it, so it keeps it.
  if (transferTaxTransaction && existingTransferTax?.type === 'expense') {
    transferTaxTransaction.categoryId = existingTransferTax.categoryId;
    transferTaxTransaction.subcategoryId = existingTransferTax.subcategoryId;
  }

  if (transferTaxTransaction) {
    applyTransactionImpact({
      accounts: impactAccounts,
      accountUpdates,
      multiplier: 1,
      transaction: transferTaxTransaction,
    });
  }

  if (accountUpdates.size > 0) {
    if (persisted && [...accountUpdates.values()].some(account =>
      !Number.isFinite(account.balance.amount) ||
      (account.debtBalance && !Number.isFinite(account.debtBalance.amount)))) {
      throw new Error('Saldo inválido.');
    }
    await accountRepository.saveAccounts(Array.from(accountUpdates.values()));
  }

  const transactionsToSave = [
    transaction,
    ...(companionTransaction ? [companionTransaction] : []),
    ...(transferTaxTransaction ? [transferTaxTransaction] : []),
  ];

  await transactionRepository.saveTransactions(transactionsToSave);

  if (editingTransaction?.type === 'internalTransfer' && transaction.type !== 'internalTransfer') {
    await transactionRepository.deleteTransaction(`${editingTransaction.id}-in`);
  }

  if (existingTransferTax && !transferTaxTransaction) {
    await transactionRepository.deleteTransaction(existingTransferTax.id);
  }

  await saveTransactionInstallments({
    creditCardRepository, transactionRepository, transaction,
    installmentCount: isCreditCardExpense ? installmentCount : 1,
    previousTransaction: editingTransaction,
  });

  // The tax is written again as a debit: its plan on the card goes with its debt.
  const taxWasOnCard = isOnCard(existingTransferTax, impactAccounts);
  if (existingTransferTax && taxWasOnCard)
    await transactionRepository.deleteInstallmentPurchasesByTransactionId(existingTransferTax.id);

  if (isCreditCardExpense || editingTransaction?.paymentMethod === 'credit' || taxWasOnCard ||
      transaction.type === 'creditCardPayment' || editingTransaction?.type === 'creditCardPayment') {
    await reconcileCreditCardTransactions({
      accountRepository,
      creditCardRepository,
      transactionRepository,
    });
  }

  return {
    creditCardTarget,
    isCreditCardExpense,
    transaction,
    transactions: transactionsToSave,
  };
}

export type DeleteManualTransactionParams = {
  accountRepository: ManualAccountRepository;
  accounts: Account[];
  creditCardRepository: CreditCardRepository;
  transaction: Transaction;
  transactionRepository: ManualTransactionRepository;
};

export async function deleteManualTransactionSafely(params: DeleteManualTransactionParams): Promise<void> {
  return withManualTransactionScope(params, async (dependencies, persisted) => {
    if (!persisted) return deleteManualTransactionInScope(params);
    const current = await readCurrentManualTransaction(dependencies.transactionRepository, params.transaction.id);
    if (!current) return;
    const transaction = requireCurrentTransaction(params.transaction, current);
    requirePrincipalTransaction(transaction);
    const accounts = await dependencies.accountRepository.getAccounts();
    requireImpactAccounts(accounts, transaction);
    return deleteManualTransactionInScope({ ...params, ...dependencies, transaction, accounts });
  });
}

async function deleteManualTransactionInScope({
  accountRepository,
  accounts,
  creditCardRepository,
  transaction,
  transactionRepository,
}: DeleteManualTransactionParams): Promise<void> {
  // 1a.4B: a purchase with active allocations is never deleted (nor cascaded); its payment must be reversed first.
  if (transaction.paymentMethod === 'credit')
    await requireNoActiveInstallmentAllocations({ creditCardRepository, purchaseTransactionIds: [transaction.id] });
  // D6: deleting a payment reverses its active allocations in the same transaction, before the row disappears.
  if (transaction.type === 'creditCardPayment') {
    await reverseActivePaymentAllocations({
      creditCardRepository, paymentTransactionId: transaction.id, reversedAt: new Date().toISOString(),
    });
  }
  const accountUpdates = new Map<string, Account>();
  applyTransactionImpact({
    accounts,
    accountUpdates,
    multiplier: -1,
    transaction,
  });

  const transferTax = transaction.type === 'internalTransfer'
    ? await readCurrentManualTransaction(transactionRepository, `${transaction.id}-4x1000`)
    : undefined;
  if (transferTax) {
    if (isOnCard(transferTax, accounts))
      await requireNoActiveInstallmentAllocations({ creditCardRepository, purchaseTransactionIds: [transferTax.id] });
    applyTransactionImpact({
      accounts,
      accountUpdates,
      multiplier: -1,
      transaction: transferTax,
    });
  }

  if (accountUpdates.size > 0) {
    await accountRepository.saveAccounts(Array.from(accountUpdates.values()));
  }

  await transactionRepository.deleteTransaction(`${transaction.id}-in`);
  await transactionRepository.deleteTransaction(`${transaction.id}-4x1000`);
  await transactionRepository.deleteInstallmentPurchasesByTransactionId(transaction.id);
  await transactionRepository.deleteTransaction(transaction.id);

  if (transaction.paymentMethod === 'credit' || transaction.type === 'creditCardPayment' || isOnCard(transferTax, accounts)) {
    await reconcileCreditCardTransactions({
      accountRepository,
      creditCardRepository,
      transactionRepository,
    });
  }
}
