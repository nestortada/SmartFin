import type { Account } from '../../accounts';
import type { CreditCardVisualMetadata } from '../types';

// Moved unchanged from manageCreditCards.ts (1b.1B) so that getCreditCardsOverview can read the closing day
// without an import cycle; manageCreditCards.ts re-exports both functions.
const DESCRIPTION_METADATA_PREFIX = 'smartfin:credit-card:';

export const INVALID_CARD_DAY_MESSAGE = 'Los días de corte y de pago van del 1 al 31. Si no los sabes, no los indiques.';

/** Check a new day with it: the metadata below moves a wrong one to the nearest valid day without saying so. */
export function isCardDay(day: number): boolean {
  return Number.isInteger(day) && day >= 1 && day <= 31;
}

function clampBillingDay(day?: number): number | undefined {
  if (day === undefined || Number.isNaN(day)) {
    return undefined;
  }

  return Math.min(Math.max(Math.trunc(day), 1), 31);
}

export function parseCreditCardVisualMetadata(
  description?: string,
): CreditCardVisualMetadata {
  if (!description?.startsWith(DESCRIPTION_METADATA_PREFIX)) {
    return {};
  }

  try {
    const parsed = JSON.parse(description.slice(DESCRIPTION_METADATA_PREFIX.length)) as unknown;

    if (!parsed || typeof parsed !== 'object') {
      return {};
    }

    const candidate = parsed as Record<string, unknown>;
    return {
      closingDay: typeof candidate.closingDay === 'number' ? clampBillingDay(candidate.closingDay) : undefined,
      lastFourDigits: typeof candidate.lastFourDigits === 'string' ? candidate.lastFourDigits.slice(0, 4) : undefined,
      managementFee: typeof candidate.managementFee === 'number' ? Math.max(candidate.managementFee, 0) : undefined,
      paymentDay: typeof candidate.paymentDay === 'number' ? clampBillingDay(candidate.paymentDay) : undefined,
    };
  } catch {
    return {};
  }
}

export function serializeCreditCardVisualMetadata(
  metadata: CreditCardVisualMetadata,
): string {
  return `${DESCRIPTION_METADATA_PREFIX}${JSON.stringify({
    closingDay: clampBillingDay(metadata.closingDay),
    lastFourDigits: metadata.lastFourDigits?.replace(/\D/g, '').slice(0, 4),
    managementFee: metadata.managementFee !== undefined ? Math.max(metadata.managementFee, 0) : undefined,
    paymentDay: clampBillingDay(metadata.paymentDay),
  })}`;
}

/** The digits that the app used to make up from the id of the card, and store when the card was edited. */
function inventedLastDigits(cardId: string): string {
  if (cardId.includes('visa') || cardId.includes('nu')) {
    return '4582';
  }
  if (cardId.includes('amex')) {
    return '9012';
  }

  let sum = 0;
  for (let i = 0; i < cardId.length; i++) {
    sum += cardId.charCodeAt(i);
  }

  return String(1000 + (sum % 9000));
}

/**
 * The digits that the person wrote, if any.
 * shortcut: real digits equal to the invented ones (about 1 card in 9,000) stay hidden; to tell them apart, store who wrote them.
 */
export function writtenLastDigits({ description, id }: Pick<Account, 'description' | 'id'>): string | undefined {
  const digits = parseCreditCardVisualMetadata(description).lastFourDigits;
  return digits && digits !== inventedLastDigits(id) ? digits : undefined;
}
