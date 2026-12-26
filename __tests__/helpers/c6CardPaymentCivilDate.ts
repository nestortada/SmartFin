// Fase 4, C6 (approved by the owner on 2026-12-26, D-U13 of docs/fase-4/PLAN.md): a new card payment stores its civil
// date in America/Bogota. References recorded before C6 (docs/validacion-*, frozen helpers) are never rewritten: this
// is the only approved difference, applied to a COPY of the reference, so the suites keep comparing everything exactly.
// Only `creditCardPayment` rows dated with an instant change, and only in the four civil fields, each with one exact
// value; the one exception is the single `editType` row of `referenceWithC6AndEditType`, below. Card payments dated with a bare civil day (inserted by SQL, or edited by date) are not new payments: untouched.
// C6 also stores `date` to the minute; every recorded instant already is, and one that is not fails here.
// The expected values are computed here without src/shared/utils/transactionDate.ts. No mocks.
type Row = Record<string, unknown>;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/;
/** Inserted by SQL in the `reassignment` guard (scripts/phase1a4b/probes.ts), not by the app: it stays as recorded. */
const SQL_INSERTED_PAYMENT = 'raw-payment';
const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000; // UTC-5 without daylight saving since 1993

/** One card payment as recorded before C6 (SQL row or domain object) with the civil fields a new payment now stores. */
export function cardPaymentWithC6<T extends object>(payment: T): T {
  const row = payment as Row;
  if (row.type !== 'creditCardPayment' || typeof row.date !== 'string' || !INSTANT.test(row.date))
    throw new Error('C6 only applies to card payments dated with an instant to the minute.');
  if (Number(row.date.slice(0, 4)) < 1994) throw new Error('The fixed Bogota offset of this oracle starts in 1994.');
  const local = new Date(Date.parse(row.date) - BOGOTA_OFFSET_MS).toISOString();
  const values = [local.slice(0, 10), local.slice(11, 16), 'America/Bogota', 'dateTime'];
  const fields = 'account_id' in row
    ? ['civil_date', 'local_time', 'time_zone', 'date_precision']
    : ['civilDate', 'localTime', 'timeZone', 'datePrecision'];
  if (fields.some(field => row[field] !== null && row[field] !== undefined))
    throw new Error('The reference already records civil fields for this card payment.');
  return { ...row, ...Object.fromEntries(fields.map((field, index) => [field, values[index]])) } as T;
}

/** Copy of a whole reference with C6 applied to its card payments. Fails if there is none: the call would be useless. */
export function referenceWithC6<T>(reference: T): T {
  let payments = 0;
  const copy = JSON.parse(JSON.stringify(reference), (_key, value: unknown) => {
    const row = value as Row | null;
    if (!row || typeof row !== 'object' || row.type !== 'creditCardPayment' || !String(row.date).includes('T')
      || row.id === SQL_INSERTED_PAYMENT) return value;
    payments++;
    return cardPaymentWithC6(row);
  }) as T;
  if (payments === 0) throw new Error('The reference has no card payment that C6 changes.');
  return copy;
}

/**
 * C6 for the 1a.4B references, plus the single `reversal.editType` row (approved by the owner on 2026-12-26): the probe
 * turns a new card payment into an expense, and the movement keeps the civil date it was created with. No other expense.
 */
export function referenceWithC6AndEditType<T extends { phase1a4b?: unknown }>(reference: T): T {
  const copy = referenceWithC6(reference);
  const reversal = (copy.phase1a4b as { reversal?: Record<string, { observation?: { transactions?: Row[] } }> } | undefined)?.reversal;
  const rows = reversal?.editType?.observation?.transactions ?? [];
  const index = rows.findIndex(row => row.id === 'tx-credit-card-payment-card-command-cmd-1');
  const row = rows[index];
  if (row?.type !== 'expense' || row.date !== '2026-10-12T17:00:00.000Z')
    throw new Error('The reference no longer records the card payment that editType turned into an expense.');
  rows[index] = { ...cardPaymentWithC6({ ...row, type: 'creditCardPayment' }), type: 'expense' };
  return copy;
}
