import type { ISODateString } from '../../../shared/types';
import type { Account } from '../../accounts';
import type { TransactionRepository } from '../../transactions';
import type { Transaction } from '../../transactions/types';
import { toExactCopCents } from '../../../shared/utils/exactCopCents';
import { bogotaCalendarDate, bogotaToday, transactionDateKey, transactionSortValue } from '../../../shared/utils/transactionDate';
import type { CreditCardRepository } from '../repositories';
import type {
  CreditCardInstallmentSummary,
  CreditCardMinimumPaymentSimulation,
  CreditCardProfile,
  CreditCardStatement,
  CreditCardSummary,
  CreditCardsOverview,
  InstallmentPurchase,
} from '../types';
import { statementPeriod, statementPeriodTransactions } from './cardStatementPeriod';
import { DEFAULT_MINIMUM_PAYMENT_RATIO, summarizeCardStatements } from './cardStatementSummary';
import { deriveCardStatements } from './deriveCardStatements';
import { buildInstallmentPlan, INSTALLMENT_PLAN_TIME_ZONE } from './installmentPlan';
import { cardInstallmentSettlementDates, isCardDebtPayment, isCardDebtPurchase } from './installmentSettlement';
import { parseCreditCardVisualMetadata } from './creditCardVisualMetadata';
import { getCurrentStatementRange } from './statementCycle';

export { DEFAULT_MINIMUM_PAYMENT_RATIO };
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
  /** Civil date of the evaluation (America/Bogota). */
  today: ISODateString;
};

/**
 * Engine schedule (D1/D2) of an active plan whose movement is a debt purchase of the card (the same candidates as the
 * debt and the statement charges); undefined otherwise, e.g. a cancelled movement.
 */
function installmentSchedule(purchase: InstallmentPurchase, context: InstallmentSettlementContext) {
  const movement = context.purchaseById.get(purchase.transactionId);
  if (!movement || purchase.status !== 'active' || !isCardDebtPurchase(movement, purchase.accountId)) return undefined;
  return buildInstallmentPlan({
    purchaseId: movement.id,
    principal: { kind: 'storedAmount', amount: movement.amount },
    installmentCount: Math.max(purchase.installmentCount, 1),
    purchaseDate: transactionDateKey(movement),
    timeZone: INSTALLMENT_PLAN_TIME_ZONE,
    billing: { closingDay: context.closingDay },
  });
}

/**
 * 1b.1B (D4 → B): a plan whose card debt reached ≤ 0 on or after its purchase date shows as complete. It was
 * settled early when that happened before the cycle of its last installment started. Derived, never stored (D7).
 */
function settledInstallment(
  purchase: InstallmentPurchase,
  context: InstallmentSettlementContext,
): CreditCardInstallmentSummary | undefined {
  const settledOn = context.settledOnByTransactionId.get(purchase.transactionId);
  const plan = settledOn ? installmentSchedule(purchase, context) : undefined;
  if (!settledOn || !plan) return undefined;
  const installmentCount = Math.max(purchase.installmentCount, 1);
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

/**
 * 1b.1C (C-2): an active plan not settled shows how many installments were billed, i.e. those whose cycle already
 * closed (cycle end before today) in the engine calendar. `paid_installments` is neither read nor written (D7).
 * Undefined when the engine cannot schedule the plan (e.g. no closing day): the previous behaviour is kept.
 */
function billedInstallment(
  purchase: InstallmentPurchase,
  context: InstallmentSettlementContext,
): CreditCardInstallmentSummary | undefined {
  if (purchase.installmentCount <= 1) return undefined;
  const plan = installmentSchedule(purchase, context);
  if (!plan?.isComplete) return undefined;
  const billed = plan.schedule.filter(item => item.cycleEnd! < context.today).length;
  return {
    ...purchase,
    paidInstallments: billed,
    pendingInstallments: plan.installmentCount - billed,
    progressRatio: billed / plan.installmentCount,
    progressSource: 'billedCycles',
  };
}

function summarizeInstallment(purchase: InstallmentPurchase, context?: InstallmentSettlementContext): CreditCardInstallmentSummary {
  const derived = context ? settledInstallment(purchase, context) ?? billedInstallment(purchase, context) : undefined;
  if (derived) return derived;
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

function getPeriodTransactions(
  accountId: string,
  period: CreditCardSummary['period'],
  transactions: Transaction[],
): Transaction[] {
  const isCardMovement = (transaction: Transaction) =>
    transaction.accountId === accountId || transaction.targetAccountId === accountId;

  return transactions
    .filter(isCardMovement)
    .filter(transaction => transaction.status !== 'cancelled')
    .filter(transaction => {
      const date = transactionDateKey(transaction);
      return date >= period.start && date <= period.end;
    })
    .sort((left, right) => transactionSortValue(right) - transactionSortValue(left));
}

/**
 * D-U12: the statement of a card from its movements. Undefined when they do not add up to the stored debt or are not
 * exact: the card keeps the previous calculation and says that the statement could not be calculated.
 */
function deriveStatementView(account: Account, installments: InstallmentPurchase[], movements: Transaction[], today: ISODateString) {
  const transactions = movements.filter(transaction => transaction.status !== 'cancelled'
    && (transaction.accountId === account.id || transaction.targetAccountId === account.id));
  const derived = deriveCardStatements({
    card: account,
    purchases: transactions.filter(transaction => isCardDebtPurchase(transaction, account.id)),
    payments: transactions.filter(transaction => isCardDebtPayment(transaction, account.id)),
    installments,
    today,
  });
  if (!derived || derived.debtCents !== toExactCopCents(account.debtBalance?.amount ?? 0)) return undefined;

  const { statements } = derived;
  const summary = summarizeCardStatements(derived, account, today);
  const period = statementPeriod(account, statements, summary.nextPayment?.dueDate, today);
  return { period, summary, transactions: statementPeriodTransactions({ account, installments, period, statements, transactions }) };
}

export function buildCreditCardsOverview({
  accounts,
  currentDate = new Date(),
  installments,
  profiles,
  statements,
  transactions: movements,
}: BuildCreditCardsOverviewParams): CreditCardsOverview {
  const transactions = movements ?? [];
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
      // Without the movements (e.g. the closure gate) progress stays as stored; nothing is settled or derived.
      const settlementContext: InstallmentSettlementContext | undefined = transactions.length > 0 ? {
        closingDay: parseCreditCardVisualMetadata(account.description).closingDay,
        purchaseById: new Map(transactions.filter(transaction => transaction.accountId === account.id)
          .map(transaction => [transaction.id, transaction])),
        settledOnByTransactionId: cardInstallmentSettlementDates(account.id, transactions),
        today: toDateOnly(currentDate),
      } : undefined;
      const accountInstallments = installments
        .filter(purchase => purchase.accountId === account.id)
        .filter(purchase => purchase.status !== 'cancelled')
        .map(purchase => summarizeInstallment(purchase, settlementContext));
      const profile = profiles.find(candidate => candidate.accountId === account.id);
      const view = movements && deriveStatementView(account, installments.filter(purchase => purchase.accountId === account.id),
        movements, toDateOnly(currentDate));
      const nextPaymentAmount = view
        ? (view.summary.nextPayment?.amountCents ?? 0) / 100
        : currentStatement?.totalAmount ?? usedCredit;
      // With something overdue there is no simulation (interest on arrears is not calculated), but the rate is kept.
      const balance = view?.summary.overdue ? 0 : nextPaymentAmount;
      const minimumPayment = view
        ? view.summary.minimumCents / 100
        : currentStatement?.minimumPaymentAmount ?? Math.round(balance * DEFAULT_MINIMUM_PAYMENT_RATIO);
      const minimumPaymentSimulation = profile
        ? simulateMinimumPayment(balance, minimumPayment, profile.monthlyInterestRate)
        : undefined;
      const cycle = getCurrentStatementRange(account, bogotaCalendarDate(currentDate));
      const period = view ? view.period : currentStatement
        ? { start: currentStatement.statementStartDate.slice(0, 10), end: currentStatement.statementEndDate.slice(0, 10) }
        : { start: cycle.start, end: cycle.end };
      const recentTransactions = view ? view.transactions : getPeriodTransactions(account.id, period, transactions);

      return {
        account,
        availableCredit,
        currentStatement,
        installments: accountInstallments,
        minimumPaymentSimulation,
        nextPaymentAmount,
        period,
        recentTransactions,
        statement: movements && (view ? view.summary : 'unavailable' as const),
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
    transactionRepository ? transactionRepository.getTransactions() : Promise.resolve(undefined),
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
