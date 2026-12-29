/**
 * The 4x1000 that saving a transfer will deduct, only to show it. The one that moves money is computed by
 * `saveManualTransaction`: this repeats its rule, and `movementDateTransferEdit.test.tsx` compares both on real SQLite.
 * An edit that keeps the amount keeps the tax it was saved with.
 */
export function previewTransferTax(amount: number, saved?: { amount: number; tax?: number }): number | undefined {
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  if (saved?.tax !== undefined && saved.amount === amount) return saved.tax;
  return Math.max(1, Math.round(amount * 0.004));
}
