/**
 * Text the app must show for an exact decimal («97599.50» → «$ 97.599,50», «94562.00» → «$ 94.562»), built from the
 * digits of the decimal and never from the production formatter: two decimals only when the amount has cents (4.2A2).
 */
export function copText(decimal: string): string {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(decimal);
  if (!match) throw Error(`not an exact two-decimal amount: ${decimal}`);
  const cents = (match[3] ?? '').padEnd(2, '0');
  const pesos = match[2]!.replace(/\B(?=(\d{3})+$)/g, '.');
  const sign = match[1] && Number(decimal) !== 0 ? '-' : '';
  return `${sign}$\u00a0${pesos}${cents === '00' ? '' : `,${cents}`}`;
}
