import { PRIMARY_CURRENCY } from '../../../shared/types';
import type { Account } from '../../accounts';
import { readCurrentManualTransaction } from '../../transactions/repositories/sqliteTransactionRepository';
import type { CreditCardRepository } from '../repositories';
import { readCreditCardReconciliationTransactions } from '../repositories/readCreditCardReconciliationTransactions';
import type { CreditCardFormInput } from '../types';
import { parseCreditCardVisualMetadata, serializeCreditCardVisualMetadata } from './creditCardVisualMetadata';
import {
  INVALID_CREDIT_LIMIT_MESSAGE,
  requireManagementFeeCents,
  requireValidCopAmountCents,
} from '../../../shared/utils/copAmountValidation';
import { sumExactCopCents, toExactCopCents } from '../../../shared/utils/exactCopCents';
import { transactionDateKey } from '../../../shared/utils/transactionDate';
import { withCreditCardManagementScope, type creditCardManagementRepositories } from './creditCardManagementScope';
import { parseCivilDate } from './installmentPlan';
import { isCardDebtPayment, isCardDebtPurchase } from './installmentSettlement';

export { parseCreditCardVisualMetadata, serializeCreditCardVisualMetadata } from './creditCardVisualMetadata';

/**
 * What saveCreditCardFromForm accepts: the form input, whose limit is required, or an AI update that leaves the limit
 * out to keep the stored one (F3, fase 1b).
 */
export type CreditCardSaveInput = Omit<CreditCardFormInput, 'creditLimit'> & { creditLimit?: number };

type ManagementRepositories = ReturnType<typeof creditCardManagementRepositories>;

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
  return withCreditCardManagementScope(repository, (current, dependencies) =>
    deleteCreditCardInScope(current, accountId, dependencies));
}

async function deleteCreditCardInScope(
  repository: CreditCardRepository,
  accountId: string,
  dependencies?: ManagementRepositories,
): Promise<void> {
  const account = (await repository.getCreditCardAccounts()).find(candidate => candidate.id === accountId);

  if (!account) {
    throw new Error('Selecciona una tarjeta de credito activa para eliminar.');
  }

  // Domain doubles have no movements to read; every SQLite repository brings its dependencies.
  const owesCents = dependencies ? await requireExactDebtCents(dependencies.transactionRepository, accountId) : 0;

  // 1b.1 (D-B): the gate is the debt, not the installment calendar nor the stored statement (B3, D-U12). Pending
  // installments of a fully paid card stay as history. A credit balance does not block.
  if ((account.debtBalance?.amount ?? 0) > 0 || owesCents > 0) {
    throw new Error('No puedes eliminar la tarjeta hasta que el uso del cupo este en 0%.');
  }

  await repository.closeCreditCardAccount(accountId);
}

/**
 * B3: purchases − payments of the card in exact cents. Throws when a debt of 0 cannot be trusted: an amount that is
 * negative or not exact to the cent, or totals beyond exact arithmetic. Dates and installments do not change the debt.
 */
async function requireExactDebtCents(
  transactionRepository: ManagementRepositories['transactionRepository'],
  accountId: string,
): Promise<number> {
  const movements = await readCreditCardReconciliationTransactions(transactionRepository, [accountId]);
  const purchases = movements.filter(movement => isCardDebtPurchase(movement, accountId));
  const payments = movements.filter(movement => isCardDebtPayment(movement, accountId));
  // In the order of the reader, by stored date: normally the most recent first.
  const [invalid, ...others] = movements.filter(movement =>
    (isCardDebtPurchase(movement, accountId) || isCardDebtPayment(movement, accountId)) && (toExactCopCents(movement.amount) ?? -1) < 0);

  if (invalid) {
    const stored = await readCurrentManualTransaction(transactionRepository, invalid.id);
    const name = stored?.merchantName || stored?.description;
    const date = parseCivilDate(transactionDateKey(invalid));
    throw new Error([
      `No se puede cerrar: el importe de ${name ? `«${name}»` : 'un movimiento'}`,
      date ? `, del ${date.day}/${date.month}/${date.year},` : '',
      ' no es válido.',
      others.length === 0 ? ' Ábrelo en Movimientos y vuelve a escribir el importe.'
        : ` Hay ${others.length} ${others.length === 1 ? 'movimiento' : 'movimientos'} más así. Ábrelos en Movimientos y vuelve a escribir sus importes.`,
    ].join(''));
  }

  const purchaseCents = sumExactCopCents(purchases.map(movement => movement.amount));
  const paymentCents = sumExactCopCents(payments.map(movement => movement.amount));
  if (purchaseCents === undefined || paymentCents === undefined) {
    throw new Error('No se puede cerrar: el total de sus movimientos es demasiado grande para comprobar la deuda.');
  }
  return purchaseCents - paymentCents;
}
