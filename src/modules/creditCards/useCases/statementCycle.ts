import type { ISODateString } from '../../../shared/types';
import type { Account } from '../../accounts';
import { parseCreditCardVisualMetadata } from './creditCardVisualMetadata';

const DEFAULT_PAYMENT_DAY = 25;

function toDateOnly(date: Date): ISODateString {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function dateInMonth(referenceDate: Date, monthOffset: number, preferredDay: number): ISODateString {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth() + monthOffset;
  const lastDay = new Date(year, month + 1, 0).getDate();
  const day = Math.max(1, Math.min(preferredDay, lastDay));

  return toDateOnly(new Date(year, month, day));
}

function addDays(date: ISODateString, days: number): ISODateString {
  const nextDate = new Date(`${date.slice(0, 10)}T00:00:00`);
  nextDate.setDate(nextDate.getDate() + days);
  return toDateOnly(nextDate);
}

export function toLocalDate(date: ISODateString): Date {
  return new Date(`${date.slice(0, 10)}T00:00:00`);
}

function getCurrentMonthRange(currentDate: Date): { end: ISODateString; key: string; start: ISODateString } {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  return {
    end: toDateOnly(new Date(year, month + 1, 0)),
    key: `${year}-${String(month + 1).padStart(2, '0')}`,
    start: toDateOnly(new Date(year, month, 1)),
  };
}

/** Billing cycle that contains the given civil date; the calendar month when the card has no closing day. */
export function getCurrentStatementRange(
  account: Account,
  currentDate: Date,
): { end: ISODateString; key: string; start: ISODateString } {
  const metadata = parseCreditCardVisualMetadata(account.description);

  if (!metadata.closingDay) {
    return getCurrentMonthRange(currentDate);
  }

  const thisMonthClosingDate = dateInMonth(currentDate, 0, metadata.closingDay);
  const today = toDateOnly(currentDate);
  const statementEndDate = thisMonthClosingDate >= today
    ? thisMonthClosingDate
    : dateInMonth(currentDate, 1, metadata.closingDay);
  const previousClosingDate = dateInMonth(toLocalDate(statementEndDate), -1, metadata.closingDay);
  const start = addDays(previousClosingDate, 1);
  const end = statementEndDate;

  return {
    end,
    key: `${start}-${end}`,
    start,
  };
}

/** Payment day after the closing date: the same month if it is still to come, otherwise the next one. */
export function getPaymentDueDateForStatement(account: Pick<Account, 'description'>, statementEndDate: ISODateString): ISODateString {
  const metadata = parseCreditCardVisualMetadata(account.description);
  const paymentDay = metadata.paymentDay ?? DEFAULT_PAYMENT_DAY;
  const statementEnd = toLocalDate(statementEndDate);
  const sameMonthDueDate = dateInMonth(statementEnd, 0, paymentDay);

  return sameMonthDueDate > statementEndDate
    ? sameMonthDueDate
    : dateInMonth(statementEnd, 1, paymentDay);
}
