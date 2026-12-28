import type { Account } from '../../accounts';
import type { CreditCardRepository } from '../repositories/sqliteCreditCardRepository';
import type { CreditCardFormInput } from '../types';
import { repositorySQLiteDatabase } from '../../../database/sqliteRepositoryScope';
import { isSQLiteParticipant } from '../../../database/managedSQLite';
import { withCreditCardManagementScope, type creditCardManagementRepositories } from './creditCardManagementScope';
import type { Transaction } from '../../transactions';
import {
  associatePendingTransactionsForCreditCard, isSameCardName, readMissingCardNotice, readPendingPurchasesForCard,
  reconcileCreditCardTransactions,
} from './creditCardTransactionRelations';
import { deleteCreditCard, requireCurrentCreditCard, saveCreditCardFromForm } from './manageCreditCards';

type SaveCardCommand = {
  repository: CreditCardRepository;
  input: CreditCardFormInput;
  existingAccount?: Account;
  /** Rate the user saw: null means the card had none; undefined skips the check. */
  expectedMonthlyInterestRate?: number | null;
  pendingAlertName?: string;
};
/** `similarPurchases` stay pending until the person confirms them with `assignPendingPurchases`. */
type SaveCardResult = { account: Account; associatedCount: number; similarPurchases: Transaction[] };
type CloseCardCommand = { repository: CreditCardRepository; accountId: string; expectedAccount?: Account };
const saves = new WeakMap<SaveCardCommand, Promise<SaveCardResult>>();
const closes = new WeakMap<CloseCardCommand, Promise<void>>();
function isParticipant(repository: CreditCardRepository) {
  const database = repositorySQLiteDatabase(repository);
  return database && isSQLiteParticipant(database);
}

/** One user action: account/profile, matching history, installments, reconciliation and alert. */
export async function saveCreditCardWithAssociations(command: SaveCardCommand): Promise<SaveCardResult> {
  const participant = isParticipant(command.repository);
  const previous = participant ? undefined : saves.get(command);
  if (previous) return previous;
  const input = { ...command.input };
  const expected = command.existingAccount ? JSON.parse(JSON.stringify(command.existingAccount)) as Account : undefined;
  const alertName = command.pendingAlertName;
  const expectedRate = command.expectedMonthlyInterestRate;
  const result = withCreditCardManagementScope(command.repository, async (repository, dependencies) => {
    if (!dependencies) throw new Error('La gestión compuesta de tarjetas requiere repositorios SQLite.');
    if (expected && expectedRate !== undefined) {
      const [profile] = await repository.getProfiles([expected.id]);
      if ((profile?.monthlyInterestRate ?? null) !== expectedRate) {
        throw new Error('La tasa de la tarjeta cambió. Actualiza las tarjetas antes de volver a editarla.');
      }
    }
    const account = await saveCreditCardFromForm(repository, input, expected);
    const associatedCount = await associatePendingTransactionsForCreditCard({ ...dependencies, account });
    const { similar: similarPurchases } = await readPendingPurchasesForCard({ ...dependencies, account });
    // The notice that opened the form closes, also when the person gave the card another name (3B), unless a purchase
    // with its name was offered and still waits to be confirmed.
    if (alertName && !similarPurchases.some(purchase => isSameCardName(purchase.creditCardHint, alertName))) {
      await dependencies.alertRepository.resolveMissingCreditCardAlert(alertName);
    }
    if (associatedCount > 0) await closeSettledNoticesInScope(dependencies);
    return { account, associatedCount, similarPurchases };
  });
  // A participant value remains provisional until its owner confirms; never retain it as a receipt.
  if (!participant) saves.set(command, result);
  return result;
}

type ManagementDependencies = ReturnType<typeof creditCardManagementRepositories>;

async function closeSettledNoticesInScope(dependencies: ManagementDependencies): Promise<void> {
  const { alertRepository } = dependencies;
  for (const { creditCardName: name } of await alertRepository.getPendingMissingCreditCardAlerts()) {
    const { purchases } = await readMissingCardNotice({ ...dependencies, name });
    if (purchases.length === 0) await alertRepository.resolveMissingCreditCardAlert(name);
  }
}

/** Closes the «Tarjeta pendiente» notices whose purchases were already classified or deleted. */
export async function closeSettledCardNotices(repository: CreditCardRepository): Promise<void> {
  await withCreditCardManagementScope(repository, async (_repository, dependencies) => {
    if (dependencies) await closeSettledNoticesInScope(dependencies);
  });
}

/** Moves to the card the pending purchases that the person confirmed, all or none, and closes the settled notices. */
export async function assignPendingPurchases({ repository, accountId, transactionIds }: {
  repository: CreditCardRepository; accountId: string; transactionIds: string[];
}): Promise<number> {
  const ids = [...transactionIds];
  return withCreditCardManagementScope(repository, async (_repository, dependencies) => {
    const account = (await dependencies?.accountRepository.getAccounts())?.find(card => card.id === accountId);
    if (!dependencies || !account) throw new Error('La tarjeta ya no existe. Actualiza las tarjetas.');
    const count = await associatePendingTransactionsForCreditCard({ ...dependencies, account, transactionIds: ids });
    await closeSettledNoticesInScope(dependencies);
    return count;
  });
}

/** Preserve the screen's reconciliation-before-close policy under the same commit. */
export async function closeCreditCardWithReconciliation(command: CloseCardCommand): Promise<void> {
  const participant = isParticipant(command.repository);
  const previous = participant ? undefined : closes.get(command);
  if (previous) return previous;
  const accountId = command.accountId;
  const expected = command.expectedAccount ? JSON.parse(JSON.stringify(command.expectedAccount)) as Account : undefined;
  const result = withCreditCardManagementScope(command.repository, async (repository, dependencies) => {
    if (!dependencies) throw new Error('La gestión compuesta de tarjetas requiere repositorios SQLite.');
    if (expected) {
      const current = (await dependencies.accountRepository.getAccounts()).find(account => account.id === accountId);
      if (expected.id !== accountId) throw new Error('La identidad de la tarjeta cambió. Actualiza las tarjetas.');
      requireCurrentCreditCard(expected, current);
    }
    await reconcileCreditCardTransactions(dependencies);
    await deleteCreditCard(repository, accountId);
  });
  if (!participant) closes.set(command, result);
  return result;
}
