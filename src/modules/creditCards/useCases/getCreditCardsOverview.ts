import type { ISODateString } from '../../../shared/types';
import type { Account } from '../../accounts';
import type { TransactionRepository } from '../../transactions';
import type { Transaction } from '../../transactions/types';
import { bogotaToday, transactionDateKey, transactionSortValue } from '../../../shared/utils/transactionDate';
import type { CreditCardRepository } from '../repositories';
import type {
  CreditCardInstallmentSummary,
  CreditCardMinimumPaymentSimulation,
  CreditCardProfile,
  CreditCardStatement,
  CreditCardsOverview,
  InstallmentPurchase,
} from '../types';
import { buildInstallmentPlan, INSTALLMENT_PLAN_TIME_ZONE } from './installmentPlan';
import { cardInstallmentSettlementDates } from './installmentSettlement';
import { parseCreditCardVisualMetadata } from './creditCardVisualMetadata';

export const DEFAULT_MONTHLY_INTEREST_RATE = 0.028;
/** Share of the statement balance used as minimum payment; single source for statements and the overview. */
export const DEFAULT_MINIMUM_PAYMENT_RATIO = 0.1;
const MAX_SIMULATION_MONTHS = 600;

type BuildCreditCardsOverviewParams = {
  accounts: Account[];
  currentDate?: Date;
  installments: InstallmentPurchase[];
  profiles: CreditCardProfile[];
  statements: CreditCardStatement[];
  transactions?: Transaction[];
};

function toDateOnly(date: Date): ISODateString {
  return bogotaToday(date);
}

function isPendingStatement(statement: CreditCardStatement): boolean {
  return statement.status !== 'paid' && statement.status !== 'closed';
}

function selectCurrentStatement(
  statements: CreditCardStatement[],
  currentDate: Date,
): CreditCardStatement | undefined {
  const today = toDateOnly(currentDate);
  const pendingStatements = statements.filter(isPendingStatement);
  const upcomingStatement = [...pendingStatements]
    .filter(statement => statement.paymentDueDate.slice(0, 10) >= today)
    .sort((left, right) => left.paymentDueDate.localeCompare(right.paymentDueDate))[0];

  if (upcomingStatement) {
    return upcomingStatement;
  }

  return [...pendingStatements]
    .sort((left, right) => right.paymentDueDate.localeCompare(left.paymentDueDate))[0];
}

function simulateMinimumPayment(
  balance: number,
  minimumPayment: number,
  monthlyInterestRate: number,
): CreditCardMinimumPaymentSimulation {
  if (balance <= 0 || minimumPayment <= 0) {
    return {
      additionalInterest: 0,
      amortizable: balance <= 0,
      balance,
      minimumPayment,
      monthlyInterestRate,
      monthsToPayOff: balance <= 0 ? 0 : undefined,
    };
  }

  const firstMonthInterest = balance * monthlyInterestRate;

  if (minimumPayment <= firstMonthInterest) {
    return {
      additionalInterest: firstMonthInterest,
      amortizable: false,
      balance,
      minimumPayment,
      monthlyInterestRate,
    };
  }

  let remainingBalance = balance;
  let additionalInterest = 0;
  let months = 0;

  while (remainingBalance > 0.01 && months < MAX_SIMULATION_MONTHS) {
    const interest = remainingBalance * monthlyInterestRate;
    additionalInterest += interest;
    remainingBalance = Math.max(0, remainingBalance + interest - minimumPayment);
    months += 1;
  }

  return {
    additionalInterest,
    amortizable: remainingBalance <= 0.01,
    balance,
    minimumPayment,
    monthlyInterestRate,
    monthsToPayOff: remainingBalance <= 0.01 ? months : undefined,
  };
}

type InstallmentSettlementContext = {
  closingDay?: number;
  purchaseById: ReadonlyMap<string, Transaction>;
  settledOnByTransactionId: ReadonlyMap<string, string>;
};

/**
 * 1b.1B (D4 → B): a plan whose card debt reached ≤ 0 on or after its purchase date shows as complete. It was
 * settled early when that happened before the cycle of its last installment started. Derived, never stored (D7).
 */
function settledInstallment(
  purchase: InstallmentPurchase,
  context: InstallmentSettlementContext,
): CreditCardInstallmentSummary | undefined {
  const settledOn = context.settledOnByTransactionId.get(purchase.transactionId);
  const movement = context.purchaseById.get(purchase.transactionId);
  if (!settledOn || !movement || purchase.status !== 'active') return undefined;
  const installmentCount = Math.max(purchase.installmentCount, 1);
  const plan = buildInstallmentPlan({
    purchaseId: movement.id,
    principal: { kind: 'storedAmount', amount: movement.amount },
    installmentCount,
    purchaseDate: transactionDateKey(movement),
    timeZone: INSTALLMENT_PLAN_TIME_ZONE,
    billing: { closingDay: context.closingDay },
  });
  // The last installment's cycle starts the day after the previous installment's cycle end.
  const previousCycleEnd = plan.isComplete && installmentCount > 1 ? plan.schedule[installmentCount - 2]?.cycleEnd : null;
  return {
    ...purchase,
    paidInstallments: installmentCount,
    pendingInstallments: 0,
    progressRatio: 1,
    settlement: { settledOn, early: previousCycleEnd != null && settledOn <= previousCycleEnd },
  };
}

function summarizeInstallment(purchase: InstallmentPurchase, context?: InstallmentSettlementContext): CreditCardInstallmentSummary {
  const settled = context ? settledInstallment(purchase, context) : undefined;
  if (settled) return settled;
  const paidInstallments = Math.min(
    Math.max(purchase.paidInstallments, 0),
    purchase.installmentCount,
  );
  const installmentCount = Math.max(purchase.installmentCount, 1);

  return {
    ...purchase,
    paidInstallments,
    pendingInstallments: Math.max(installmentCount - paidInstallments, 0),
    progressRatio: paidInstallments / installmentCount,
  };
}

function getStatementTransactions(
  accountId: string,
  currentStatement: CreditCardStatement | undefined,
  transactions: Transaction[],
): Transaction[] {
  const isCardMovement = (transaction: Transaction) =>
    transaction.accountId === accountId || transaction.targetAccountId === accountId;

  if (!currentStatement) {
    return transactions
      .filter(isCardMovement)
      .filter(transaction => transaction.status !== 'cancelled')
      .sort((left, right) => transactionSortValue(right) - transactionSortValue(left));
  }

  return transactions
    .filter(isCardMovement)
    .filter(transaction => transaction.status !== 'cancelled')
    .filter(transaction => {
      const date = transactionDateKey(transaction);
      return (
        date >= currentStatement.statementStartDate.slice(0, 10) &&
        date <= currentStatement.statementEndDate.slice(0, 10)
      );
    })
    .sort((left, right) => transactionSortValue(right) - transactionSortValue(left));
}

export function buildCreditCardsOverview({
  accounts,
  currentDate = new Date(),
  installments,
  profiles,
  statements,
  transactions = [],
}: BuildCreditCardsOverviewParams): CreditCardsOverview {
  const cards = accounts
    .filter(account => account.status === 'active' && account.type === 'creditCard')
    .map(account => {
      const totalLimit = account.creditLimit?.amount ?? 0;
      const usedCredit = account.debtBalance?.amount ?? 0;
      const availableCredit = Math.max(totalLimit - usedCredit, 0);
      const utilizationRatio = totalLimit > 0 ? Math.min(usedCredit / totalLimit, 1) : 0;
      const accountStatements = statements.filter(
        statement => statement.accountId === account.id,
      );
      const currentStatement = selectCurrentStatement(accountStatements, currentDate);
      // Without the movements (e.g. the closure gate) progress stays as stored; nothing is settled.
      const settlementContext: InstallmentSettlementContext | undefined = transactions.length > 0 ? {
        closingDay: parseCreditCardVisualMetadata(account.description).closingDay,
        purchaseById: new Map(transactions.filter(transaction => transaction.accountId === account.id)
          .map(transaction => [transaction.id, transaction])),
        settledOnByTransactionId: cardInstallmentSettlementDates(account.id, transactions),
      } : undefined;
      const accountInstallments = installments
        .filter(purchase => purchase.accountId === account.id)
        .filter(purchase => purchase.status !== 'cancelled')
        .map(purchase => summarizeInstallment(purchase, settlementContext));
      const profile = profiles.find(candidate => candidate.accountId === account.id);
      const balance = currentStatement?.totalAmount ?? usedCredit;
      const minimumPayment =
        currentStatement?.minimumPaymentAmount ?? Math.round(balance * DEFAULT_MINIMUM_PAYMENT_RATIO);
      const minimumPaymentSimulation = simulateMinimumPayment(
        balance,
        minimumPayment,
        profile?.monthlyInterestRate ?? DEFAULT_MONTHLY_INTEREST_RATE,
      );
      const recentTransactions = getStatementTransactions(
        account.id,
        currentStatement,
        transactions,
      );

      return {
        account,
        availableCredit,
        currentStatement,
        installments: accountInstallments,
        minimumPaymentSimulation,
        nextPaymentAmount: currentStatement?.totalAmount ?? usedCredit,
        recentTransactions,
        totalLimit,
        usedCredit,
        utilizationRatio,
      };
    });

  return {
    cards,
    generatedAt: currentDate.toISOString(),
  };
}

export async function getCreditCardsOverview(
  repository: CreditCardRepository,
  transactionRepository?: Pick<TransactionRepository, 'getTransactions'>,
  currentDate: Date = new Date(),
): Promise<CreditCardsOverview> {
  const accounts = await repository.getCreditCardAccounts();
  const accountIds = accounts.map(account => account.id);
  const [statements, installments, profiles, transactions] = await Promise.all([
    repository.getStatements(accountIds),
    repository.getInstallmentPurchases(accountIds),
    repository.getProfiles(accountIds),
    transactionRepository ? transactionRepository.getTransactions() : Promise.resolve([]),
  ]);

  return buildCreditCardsOverview({
    accounts,
    currentDate,
    installments,
    profiles,
    statements,
    transactions,
  });
}
