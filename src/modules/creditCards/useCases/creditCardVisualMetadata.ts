import type { CreditCardVisualMetadata } from '../types';

// Moved unchanged from manageCreditCards.ts (1b.1B) so that getCreditCardsOverview can read the closing day
// without an import cycle; manageCreditCards.ts re-exports both functions.
const DESCRIPTION_METADATA_PREFIX = 'smartfin:credit-card:';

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
