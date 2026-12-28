import type { CurrencyCode, ISODateString } from '../../../shared/types';
import type { Account } from '../../accounts';
import type { Transaction } from '../../transactions/types';

export type CreditCardStatementStatus = 'open' | 'pending' | 'paid' | 'overdue' | 'closed';

export type CreditCardStatement = {
  id: string;
  accountId: string;
  statementStartDate: ISODateString;
  statementEndDate: ISODateString;
  paymentDueDate: ISODateString;
  totalAmount: number;
  minimumPaymentAmount?: number;
  currency: CurrencyCode;
  status: CreditCardStatementStatus;
  createdAt: ISODateString;
  updatedAt: ISODateString;
};

export type InstallmentPurchaseStatus = 'active' | 'paid' | 'cancelled';

export type InstallmentPurchase = {
  id: string;
  transactionId: string;
  accountId: string;
  merchantName?: string;
  totalAmount: number;
  currency: CurrencyCode;
  installmentCount: number;
  paidInstallments: number;
  monthlyAmount: number;
  firstDueDate?: ISODateString;
  status: InstallmentPurchaseStatus;
  createdAt: ISODateString;
  updatedAt: ISODateString;
};

export type CreditCardProfile = {
  accountId: string;
  monthlyInterestRate: number;
  createdAt: ISODateString;
  updatedAt: ISODateString;
};

export type CreditCardVisualMetadata = {
  closingDay?: number;
  lastFourDigits?: string;
  managementFee?: number;
  paymentDay?: number;
};

export type CreditCardFormInput = {
  accountId?: string;
  /** undefined keeps the stored rate; null deletes it. 0 is a rate. */
  annualEffectiveInterestRate?: number | null;
  bankName?: string;
  closingDay?: number;
  creditLimit: number;
  lastFourDigits?: string;
  managementFee?: number;
  name: string;
  paymentDay?: number;
};

export type CreditCardMinimumPaymentSimulation = {
  balance: number;
  minimumPayment: number;
  monthlyInterestRate: number;
  monthsToPayOff?: number;
  additionalInterest: number;
  amortizable: boolean;
};

export type CreditCardInstallmentSummary = InstallmentPurchase & {
  pendingInstallments: number;
  progressRatio: number;
  /** 1b.1B (D4 → B): derived settlement; `early` when it happened before the last installment's cycle. */
  settlement?: { settledOn: ISODateString; early: boolean };
  /** 1b.1C (C-2): `paidInstallments` counts the installments whose cycle already closed, not the stored column. */
  progressSource?: 'billedCycles';
};

/** An amount to pay on one due date, in cents. */
export type CardAmountDue = {
  amountCents: number;
  dueDate: ISODateString;
  /** The cycle of today is due on this date: new purchases can still change it. */
  isOpen: boolean;
};

/** Figures derived from the movements (D-U12), in cents. */
export type CardStatementSummary = {
  /** Other amounts not overdue, after `nextPayment`. */
  laterPayments: CardAmountDue[];
  minimumCents: number;
  nextPayment?: CardAmountDue;
  /** Every cycle past its due date; `since` is the oldest one. */
  overdue?: { amountCents: number; since: ISODateString };
  /** Debt of installment plans that belong to no cycle, e.g. without a closing day. */
  unscheduledCents: number;
};

export type CardPeriodTransaction = Transaction & {
  /** What the period billed of a purchase; undefined: the whole amount. */
  chargedAmount?: number;
  installment?: { number: number; count: number };
};

export type CreditCardSummary = {
  account: Account;
  availableCredit: number;
  currentStatement?: CreditCardStatement;
  installments: CreditCardInstallmentSummary[];
  /** Undefined when the card has no rate: there is nothing to simulate with. */
  minimumPaymentSimulation?: CreditCardMinimumPaymentSimulation;
  nextPaymentAmount: number;
  /** Dates of `recentTransactions`: the cycle to pay or, without one, the current billing cycle. */
  period: { start: ISODateString; end: ISODateString };
  recentTransactions: CardPeriodTransaction[];
  /**
   * Undefined when the movements were not read. `unavailable`: they do not explain the stored debt or are not exact, so
   * the other figures keep the previous calculation, which cannot tell what is overdue.
   */
  statement?: CardStatementSummary | 'unavailable';
  totalLimit: number;
  usedCredit: number;
  utilizationRatio: number;
};

export type CreditCardsOverview = {
  cards: CreditCardSummary[];
  generatedAt: ISODateString;
};
