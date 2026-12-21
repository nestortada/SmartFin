// Phase 3 · 3.5B (owner, 2026-12-20): an inner space in a free amount answer only groups thousands («50 000»,
// «1 250 000»). Today every space is dropped, so «10 20» reads 1020, «5 0.000» reads 50000 and «1.250 000» reads 1,25.
// The `test.failing` is the acceptance and fails today; the plain test pins what already holds. Pure function, no mocks.
import { readAiAmountAnswer } from '../../src/modules/transactions/useCases/aiAmountFormat';

const read = (rows: [string, number | undefined][], signedBalance = false) =>
  rows.map(([written]) => [written, readAiAmountAnswer(written, signedBalance)]);

describe('3.5B: inner spaces in a free amount answer', () => {
  test.failing('acceptance: a space that does not separate groups of exactly three digits gives no reading', () => {
    const rows: [string, number | undefined][] = [
      ['10 20', undefined], ['5 0.000', undefined], ['1.250 000', undefined], ['50 00', undefined], ['1 2', undefined],
      ['1234 567', undefined], ['50 000 0', undefined],
    ];
    expect(read(rows)).toEqual(rows);
    expect(readAiAmountAnswer('-10 20', true)).toBeUndefined();
  });

  test('thousands grouped with spaces, and spaces around the number or before a multiplier, keep their reading', () => {
    const rows: [string, number | undefined][] = [
      ['50 000', 50000], ['1 250 000', 1250000], ['$ 50 000 pesos', 50000], ['50 000,50', 50000.5], ['2 millones', 2000000],
      ['50 mil', 50000], [' 50.000 ', 50000], ['$ 10,50', 10.5], ['COP 1.250,50', 1250.5],
    ];
    expect(read(rows)).toEqual(rows);
    expect(readAiAmountAnswer('-1 250 000', true)).toBe(-1250000);
  });
});
