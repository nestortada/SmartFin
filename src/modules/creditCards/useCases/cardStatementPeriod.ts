import type { ISODateString } from '../../../shared/types';
import { transactionDateKey, transactionSortValue } from '../../../shared/utils/transactionDate';
import type { Account } from '../../accounts';
import type { Transaction } from '../../transactions/types';
import type { CardPeriodTransaction, CreditCardSummary, InstallmentPurchase } from '../types';
import { parseCreditCardVisualMetadata } from './creditCardVisualMetadata';
import type { DerivedCardStatement } from './deriveCardStatements';
import { cycleEndContaining } from './installmentPlan';
import { isCardDebtPurchase } from './installmentSettlement';
import { getCurrentStatementRange, toLocalDate } from './statementCycle';

type Period = CreditCardSummary['period'];

/** The cycle of the shown payment (two of them can share its due date); without a payment, the open cycle. */
export function statementPeriod(
  account: Account,
  statements: readonly DerivedCardStatement[],
  dueDate: ISODateString | undefined,
  today: ISODateString,
): Period {
  const ends = statements
    .filter(item => item.dueDate === dueDate && item.state !== 'future' && item.remainingCents > 0)
    .map(item => item.cycleEnd);
  return {
    start: getCurrentStatementRange(account, toLocalDate(ends[0] ?? today)).start,
    end: getCurrentStatementRange(account, toLocalDate(ends[ends.length - 1] ?? today)).end,
  };
}

/** What the period billed, with the amount really charged, and the other movements of the card on its dates. */
export function statementPeriodTransactions({ account, installments, period, statements, transactions }: {
  account: Account;
  installments: readonly InstallmentPurchase[];
  period: Period;
  statements: readonly DerivedCardStatement[];
  /** Movements of the card, without the cancelled ones. */
  transactions: readonly Transaction[];
}): CardPeriodTransaction[] {
  const byId = new Map(transactions.map(transaction => [transaction.id, transaction]));
  const plans = new Map(installments.map(plan => [plan.transactionId, plan]));
  const closingDay = parseCreditCardVisualMetadata(account.description).closingDay ?? 31;

  const charged = statements
    .filter(item => item.cycleEnd >= period.start && item.cycleEnd <= period.end)
    .flatMap(({ charges, cycleEnd }) => charges.map((charge): CardPeriodTransaction => {
      const purchase = byId.get(charge.transactionId)!;
      const plan = plans.get(purchase.id);
      return {
        ...purchase,
        chargedAmount: charge.chargedCents / 100,
        // One installment per cycle from the purchase's, and there is one cycle end in each month.
        installment: plan && plan.status === 'active' && plan.installmentCount > 1
          ? { number: monthOf(cycleEnd) - monthOf(cycleEndContaining(transactionDateKey(purchase), closingDay)!) + 1, count: plan.installmentCount }
          : undefined,
      };
    }));
  const others = transactions.filter(transaction => {
    const date = transactionDateKey(transaction);
    return !isCardDebtPurchase(transaction, account.id) && date >= period.start && date <= period.end;
  });

  return [...charged, ...others].sort((left, right) => transactionSortValue(right) - transactionSortValue(left));
}

function monthOf(date: ISODateString): number {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
}
