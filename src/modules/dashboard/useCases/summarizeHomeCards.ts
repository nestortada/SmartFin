import { parseCreditCardVisualMetadata, type CardDebtStatement } from '../../creditCards';

/** Cards added in one line: `accountId` and `cardName` are the first one, the only one named and opened. */
type HomeCardGroup = { accountId: string; cardName: string; cardCount: number };

export type HomeCards = {
  /** Everything overdue. The first card has the oldest date; on the same date, the larger amount and then the name. */
  overdue?: HomeCardGroup & { amountCents: number; since: string };
  /** The closest due date not overdue, added over the cards that share it. `isOpen`: the amount can still change. */
  nextPayment?: HomeCardGroup & { amountCents: number; dueDate: string; isOpen: boolean };
  /** Installments that belong to no cycle. */
  unscheduled?: HomeCardGroup & { amountCents: number; closingDayMissing: boolean };
  unavailable?: HomeCardGroup;
};

const group = ([first, ...others]: { accountId: string; cardName: string }[]): HomeCardGroup =>
  ({ accountId: first!.accountId, cardName: first!.cardName, cardCount: others.length + 1 });
const total = (items: { amountCents: number }[]) => items.reduce((sum, item) => sum + item.amountCents, 0);
const byText = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

/** The figures of the cards (`summarizeCardStatements`), added for Home. Pure; the cards come by name. */
export function summarizeHomeCards(cards: CardDebtStatement[]): HomeCards {
  const calculated = cards.flatMap(({ account, statement }) => statement === 'unavailable'
    ? [] : [{ accountId: account.id, cardName: account.name, account, statement }]);
  const unavailable = cards.filter(({ statement }) => statement === 'unavailable')
    .map(({ account }) => ({ accountId: account.id, cardName: account.name }));
  const overdue = calculated.flatMap(({ statement, ...card }) => statement.overdue ? [{ ...card, ...statement.overdue }] : [])
    .sort((left, right) => byText(left.since, right.since) || right.amountCents - left.amountCents);
  const due = calculated.flatMap(({ statement, ...card }) => statement.nextPayment ? [{ ...card, ...statement.nextPayment }] : [])
    .sort((left, right) => byText(left.dueDate, right.dueDate));
  const next = due.filter(item => item.dueDate === due[0]!.dueDate);
  const unscheduled = calculated.filter(({ statement }) => statement.unscheduledCents > 0)
    .map(({ statement, ...card }) => ({ ...card, amountCents: statement.unscheduledCents }));

  return {
    overdue: overdue[0] && { ...group(overdue), amountCents: total(overdue), since: overdue[0].since },
    nextPayment: next[0] && {
      ...group(next), amountCents: total(next), dueDate: next[0].dueDate, isOpen: next.some(item => item.isOpen),
    },
    unscheduled: unscheduled[0] && {
      ...group(unscheduled),
      amountCents: total(unscheduled),
      closingDayMissing: unscheduled.some(({ account }) => !parseCreditCardVisualMetadata(account.description).closingDay),
    },
    unavailable: unavailable[0] && group(unavailable),
  };
}
