// Fase 1b, etapa 1b.2B, decisión P (propietario, 2026-12-02): un pago parcial de tarjeta con centavos se rechaza en lugar
// de redondearse. Las campañas 1a.4B versionadas (referencias que lee el APK y hashes del inventario) no se regeneran:
// el único paso que P cambia es `rejections.ordinaryPayment160` del caso de registro `rejections`
// (`scripts/phase1a4b/probes.ts:362`, pago parcial ordinario de 1,60 que se redondeaba a 2). Ese caso se ejecuta aquí
// esperando el rechazo de P, comprobando que no deja ningún pago de tarjeta y que cada abono extraordinario previo
// escribe lo mismo que en la referencia; las suites comparan todo lo demás exacto y
// enumeran las diferencias que ese pago ausente propaga. Patrón «diferencias aprobadas» de 1a.3B; sin mocks.
import { PARTIAL_PAYMENT_WHOLE_PESOS_MESSAGE } from '../../src/modules/creditCards/useCases/creditCardTransactionRelations';
import { runPhase1A4BRegister, type Phase1A4BWriteCounter } from '../../scripts/phase1a4b/probes';

type Database = Parameters<typeof runPhase1A4BRegister>[0];
type Native = { prepare: (sql: string) => { all: () => Array<Record<string, unknown>> } };

/** The nine extraordinary-payment rejections the `rejections` case attempts before the ordinary payment of 1,60, in
 * the order of `scripts/phase1a4b/probes.ts:337-347`. Their write counts are still compared with the reference. Their
 * exact messages, `observation` and `paidOnPurpose` are not: the probe throws at 1,60 before returning them (the
 * probe's own checks still require each attempt to be rejected and to leave the full state unchanged). */
export const P_EXTRAORDINARY_REJECTION_LABELS = Object.freeze(['payment040', 'payment160', 'allocatedSubCent',
  'allocatedAbovePayment', 'otherCard', 'missing', 'paid', 'inexactPrincipal', 'paymentAboveDebt']);

/** What the `rejections` register case now records instead of its reference result (approved difference P). */
export const P_REJECTIONS_CASE = Object.freeze({
  approvedDifference: '1b.2B-P',
  rejectedAt: 'rejections.ordinaryPayment160',
  message: PARTIAL_PAYMENT_WHOLE_PESOS_MESSAGE,
  /** Card payments of any kind (ordinary or extraordinary) left by the case. */
  cardPaymentsWritten: 0,
});

/** The reference value P replaces: the ordinary partial payment of 1,60 used to be rounded and paid as 2. */
export const P_REFERENCE_ORDINARY_PAYMENT_160 = Object.freeze({ paid: 2 });

/** Runs a 1a.4B register case. `rejections` must stop at the ordinary payment of 1,60 with P and write no payment. */
export async function runPhase1A4BRegisterWithP(
  database: Database,
  name: Parameters<typeof runPhase1A4BRegister>[1],
  countWrites: Phase1A4BWriteCounter,
  native: Native,
): Promise<unknown> {
  if (name !== 'rejections') return runPhase1A4BRegister(database, name, countWrites);
  const writes: number[] = [];
  const recordWrites: Phase1A4BWriteCounter = async run => { const count = await countWrites(run); writes.push(count); return count; };
  let message = 'accepted';
  try { await runPhase1A4BRegister(database, name, recordWrites); } catch (error) { message = error instanceof Error ? error.message : String(error); }
  const count = Number(native.prepare("SELECT COUNT(*) AS count FROM transactions WHERE id LIKE 'tx-credit-card-payment-%'").all()[0]?.count);
  const extraordinaryRejectionWrites = Object.fromEntries(P_EXTRAORDINARY_REJECTION_LABELS.map((label, index) => [label, writes[index]]));
  if (writes.length !== P_EXTRAORDINARY_REJECTION_LABELS.length) extraordinaryRejectionWrites.unexpectedAttempts = writes.length;
  return { ...P_REJECTIONS_CASE, message, cardPaymentsWritten: count, extraordinaryRejectionWrites };
}

/** Replaces, in a copy of a reference, the `rejections` register case by what P records now, keeping the reference
 * write count of each extraordinary rejection. */
export function referenceWithP<T>(registerReference: T): T {
  const copy = JSON.parse(JSON.stringify(registerReference)) as Record<string, unknown>;
  const rejections = (copy.rejections as { rejections?: Record<string, { writes?: number }> } | undefined)?.rejections;
  if (JSON.stringify(rejections?.ordinaryPayment160) !== JSON.stringify(P_REFERENCE_ORDINARY_PAYMENT_160))
    throw new Error('The reference no longer records the rounded ordinary payment of 1,60 that P replaces.');
  const labels = Object.keys(rejections ?? {}).filter(label => label !== 'ordinaryPayment160').sort();
  if (JSON.stringify(labels) !== JSON.stringify([...P_EXTRAORDINARY_REJECTION_LABELS].sort()))
    throw new Error('The reference records other extraordinary rejections than the probe attempts.');
  const extraordinaryRejectionWrites = Object.fromEntries(P_EXTRAORDINARY_REJECTION_LABELS.map(label => [label, rejections?.[label]?.writes]));
  copy.rejections = { ...P_REJECTIONS_CASE, extraordinaryRejectionWrites };
  return copy as T;
}
