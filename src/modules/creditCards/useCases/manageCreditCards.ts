import { PRIMARY_CURRENCY } from '../../../shared/types';
import type { Account } from '../../accounts';
import type { CreditCardRepository } from '../repositories';
import type { CreditCardFormInput } from '../types';
import { buildCreditCardsOverview } from './getCreditCardsOverview';
import { parseCreditCardVisualMetadata, serializeCreditCardVisualMetadata } from './creditCardVisualMetadata';
import {
  INVALID_CREDIT_LIMIT_MESSAGE,
  requireManagementFeeCents,
  requireValidCopAmountCents,
} from '../../../shared/utils/copAmountValidation';
import { withCreditCardManagementScope } from './creditCardManagementScope';

export { parseCreditCardVisualMetadata, serializeCreditCardVisualMetadata } from './creditCardVisualMetadata';

/**
 * What saveCreditCardFromForm accepts: the form input, whose limit is required, or an AI update that leaves the limit
 * out to keep the stored one (F3, fase 1b).
 */
export type CreditCardSaveInput = Omit<CreditCardFormInput, 'creditLimit'> & { creditLimit?: number };

function createCreditCardId(): string {
  return `credit-card-${Date.now().toString(36)}-${Math.round(Math.random() * 10000).toString(36)}`;
}

function annualEffectiveRateToMonthly(annualEffectiveInterestRate: number): number {
  return Math.pow(1 + annualEffectiveInterestRate, 1 / 12) - 1;
}

export async function saveCreditCardFromForm(
  repository: CreditCardRepository,
  input: CreditCardSaveInput,
  existingAccount?: Account,
): Promise<Account> {
  const intention = { ...input, accountId: existingAccount?.id ?? input.accountId ?? createCreditCardId() };
  const expected = existingAccount ? JSON.parse(JSON.stringify(existingAccount)) as Account : undefined;
  return withCreditCardManagementScope(repository, async (current, dependencies) => {
    let persisted = expected;
    if (dependencies) {
      const accounts = await dependencies.accountRepository.getAccounts();
      persisted = accounts.find(account => account.id === (expected?.id ?? intention.accountId));
      if (expected) {
        requireCurrentCreditCard(expected, persisted);
      } else if (persisted) {
        throw new Error('La identidad de la tarjeta ya existe. Actualiza las tarjetas antes de guardarla.');
      }
    }
    return saveCreditCardFromFormInScope(current, intention, persisted);
  });
}

export function requireCurrentCreditCard(expected: Account, current?: Account): Account {
  const keys = new Set([...Object.keys(expected), ...Object.keys(current ?? {})]);
  if (!current || current.type !== 'creditCard' || current.status !== 'active' ||
      [...keys].some(key => JSON.stringify(expected[key as keyof Account]) !== JSON.stringify(current[key as keyof Account]))) {
    throw new Error('La tarjeta cambió o fue cerrada. Actualiza las tarjetas antes de volver a editarla.');
  }
  return current;
}

async function saveCreditCardFromFormInScope(
  repository: CreditCardRepository,
  input: CreditCardSaveInput,
  existingAccount?: Account,
): Promise<Account> {
  // F3: the limit is required, exact and > 0; an edit that gives none keeps the stored one (also 0, never rewritten).
  // F1: a changed management fee is exact to the cent and >= 0; an unchanged stored fee is kept as it is.
  // Both checks run before any write, so a rejection writes nothing.
  const limit = input.creditLimit === undefined && existingAccount
    ? existingAccount.creditLimit?.amount ?? 0
    : input.creditLimit;
  if (input.creditLimit !== undefined || !existingAccount) requireValidCopAmountCents(limit, INVALID_CREDIT_LIMIT_MESSAGE);
  if (input.managementFee !== undefined &&
      input.managementFee !== parseCreditCardVisualMetadata(existingAccount?.description).managementFee) {
    requireManagementFeeCents(input.managementFee);
  }
  const now = new Date().toISOString();
  const normalizedLimit = limit as number;
  const account: Account = {
    id: existingAccount?.id ?? input.accountId ?? createCreditCardId(),
    balance: existingAccount?.balance ?? {
      amount: 0,
      currency: PRIMARY_CURRENCY,
    },
    createdAt: existingAccount?.createdAt ?? now,
    creditLimit: {
      amount: normalizedLimit,
      currency: PRIMARY_CURRENCY,
    },
    currency: PRIMARY_CURRENCY,
    debtBalance: existingAccount?.debtBalance ?? {
      amount: 0,
      currency: PRIMARY_CURRENCY,
    },
    description: serializeCreditCardVisualMetadata({
      closingDay: input.closingDay,
      lastFourDigits: input.lastFourDigits,
      managementFee: input.managementFee,
      paymentDay: input.paymentDay,
    }),
    institutionName: input.bankName?.trim() || undefined,
    name: input.name.trim(),
    status: 'active',
    type: 'creditCard',
    updatedAt: now,
  };

  await repository.saveCreditCardAccount(account);

  if (input.annualEffectiveInterestRate === null) {
    await repository.deleteProfile(account.id);
  } else if (input.annualEffectiveInterestRate !== undefined) {
    await repository.saveProfiles([
      {
        accountId: account.id,
        createdAt: existingAccount?.createdAt ?? now,
        monthlyInterestRate: annualEffectiveRateToMonthly(input.annualEffectiveInterestRate),
        updatedAt: now,
      },
    ]);
  }

  return account;
}

export async function deleteCreditCard(
  repository: CreditCardRepository,
  accountId: string,
): Promise<void> {
  return withCreditCardManagementScope(repository, current => deleteCreditCardInScope(current, accountId));
}

async function deleteCreditCardInScope(
  repository: CreditCardRepository,
  accountId: string,
): Promise<void> {
  const [accounts, statements, installments, profiles] = await Promise.all([
    repository.getCreditCardAccounts(),
    repository.getStatements([accountId]),
    repository.getInstallmentPurchases([accountId]),
    repository.getProfiles([accountId]),
  ]);
  const account = accounts.find(candidate => candidate.id === accountId);

  if (!account) {
    throw new Error('Selecciona una tarjeta de credito activa para eliminar.');
  }

  const overview = buildCreditCardsOverview({
    accounts: [account],
    installments,
    profiles,
    statements,
  });
  const card = overview.cards[0];

  // 1b.1 (D-B): the closure gate is the reconciled debt (Σ purchases − Σ payments, exact cents) and the
  // used credit, not the installment calendar. Pending installments of a fully paid card stay as history.
  if ((card?.usedCredit ?? 0) > 0 || (card?.utilizationRatio ?? 0) > 0) {
    throw new Error('No puedes eliminar la tarjeta hasta que el uso del cupo este en 0%.');
  }

  const currentStatement = card?.currentStatement;
  if (
    currentStatement &&
    currentStatement.totalAmount > 0 &&
    currentStatement.status !== 'paid' &&
    currentStatement.status !== 'closed'
  ) {
    throw new Error('No puedes eliminar la tarjeta hasta subsanar todos los movimientos del periodo.');
  }

  await repository.closeCreditCardAccount(accountId);
}
