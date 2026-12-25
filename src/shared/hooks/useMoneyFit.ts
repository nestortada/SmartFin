import { useState } from 'react';
import type { LayoutChangeEvent, TextLayoutEvent } from 'react-native';
import { moneyFontSize, spacing } from '../theme';

type MoneyFit = {
  size: number;
  ownLine: boolean;
  /** False while the width at `size` is still unknown. */
  settled: boolean;
};

/** Gap the row leaves between the label and the amount. */
export const MONEY_LABEL_GAP = spacing.sm;

// Room for pixel rounding and for the caret of a field, in dp.
const MARGIN = 2;

/**
 * Size of an amount from the widths measured so far: next to its label down to `moneyFontSize.min`, then on its own line at
 * the largest size that fits, down to `lastResort`. Sizes only go down within each step, so it always ends. A size without a
 * measured width is returned to be rendered and measured: Android scales large text less than small text, so the
 * proportional estimate can be too big, never too small.
 */
export function fitMoney(base: number, beside: number, row: number, widths: Record<number, number>): MoneyFit {
  for (const ownLine of [false, true]) {
    const available = (ownLine ? row : beside) - MARGIN;
    const floor = Math.min(base, ownLine ? moneyFontSize.lastResort : moneyFontSize.min);
    let size = base;
    while (size >= floor) {
      const width = widths[size];
      if (width === undefined) return { size, ownLine, settled: false };
      if (width <= available) return { size, ownLine, settled: true };
      size = Math.min(size - 1, Math.floor((size * available) / width));
    }
  }
  return { size: Math.min(base, moneyFontSize.lastResort), ownLine: true, settled: true };
}

// The lines of a wrapped text add up to its width on one line.
const widthOf = (event: TextLayoutEvent) => event.nativeEvent.lines.reduce((sum, line) => sum + line.width, 0);

/**
 * Fits an amount without truncating it. React Native cannot do it: Android ignores `minimumFontScale` and shrinks down to 4 dp.
 * Each width is stored once per text and size, so a layout event that brings nothing new does not render again.
 * The row must not take its width from its content. The measured texts need a `key` that changes with what they
 * measure (label; amount and size), so that a late event never lands on another text.
 */
export function useMoneyFit(text: string, base: number, label?: string) {
  const [row, setRow] = useState<number>();
  const [measuredLabel, setMeasuredLabel] = useState<{ label: string; width: number }>();
  const [measured, setMeasured] = useState<{ text: string; base: number; widths: Record<number, number> }>();

  const widths = measured?.text === text && measured.base === base ? measured.widths : {};
  const labelWidth = label === undefined ? 0 : measuredLabel?.label === label ? measuredLabel.width + MONEY_LABEL_GAP : undefined;
  const fit: MoneyFit = row === undefined || labelWidth === undefined
    ? { size: base, ownLine: false, settled: false }
    : fitMoney(base, row - labelWidth, row, widths);

  return {
    ...fit,
    onRowLayout: (event: LayoutChangeEvent) => {
      const { width } = event.nativeEvent.layout;
      if (width !== row) setRow(width);
    },
    onLabelTextLayout: (event: TextLayoutEvent) => {
      if (label !== undefined && labelWidth === undefined) setMeasuredLabel({ label, width: widthOf(event) });
    },
    onAmountTextLayout: (event: TextLayoutEvent) => {
      if (widths[fit.size] === undefined) {
        setMeasured({ text, base, widths: { ...widths, [fit.size]: widthOf(event) } });
      }
    },
  };
}
