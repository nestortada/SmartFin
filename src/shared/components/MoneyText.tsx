import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MONEY_LABEL_GAP, useMoneyFit } from '../hooks/useMoneyFit';
import { colors, spacing, tabularFigures, typography, type ColorScheme, type ColorTokens } from '../theme';
import type { CurrencyCode, Money } from '../types';
import { formatCurrency } from '../utils';
import type { CardTone } from './Card';
import { Text } from './Text';

export type MoneyKind = 'neutral' | 'income' | 'expense' | 'debt';

const currencyNames: Record<CurrencyCode, { one: string; many: string }> = { COP: { one: 'peso', many: 'pesos' } };

const roles: Record<CardTone, { amount: keyof ColorTokens; label: keyof ColorTokens }> = {
  neutral: { amount: 'onSurface', label: 'onSurfaceVariant' },
  primary: { amount: 'onPrimaryContainer', label: 'onPrimaryContainerVariant' },
  debt: { amount: 'onDebtContainer', label: 'onDebtContainer' },
};

/**
 * A positive income reads «+$ 50» and a positive expense «-$ 50». Everything else is the text of `formatCurrency` as is: a
 * negative amount keeps its single sign with any kind, and zero has none.
 */
export function signedMoney({ amount, currency }: Money, kind: MoneyKind): string {
  if (kind === 'expense' && amount > 0) return formatCurrency(-amount, currency);
  const text = formatCurrency(amount, currency);
  return kind === 'income' && amount > 0 ? text.replace('$', () => '+$') : text;
}

/** What TalkBack says instead of «-$ 50»: «menos 50 pesos». Built from the shown text, so both say the same. */
export function spokenMoney(text: string, currency: CurrencyCode): string {
  const digits = text.replace(/[^\d.,]/g, '');
  if (!digits) return text; // NaN or infinity: say what is shown.
  const amount = `${digits} ${digits === '1' ? currencyNames[currency].one : currencyNames[currency].many}`;
  const sign = text.includes('-') ? 'menos' : text.includes('+') ? 'más' : '';
  if (/[<>]/.test(text)) {
    return `menos de ${amount}${sign && (sign === 'menos' ? ', negativo' : ', positivo')}`;
  }
  return sign ? `${sign} ${amount}` : amount;
}

type MoneyTextProps = {
  colorScheme: ColorScheme;
  /** What the amount is. Always read by TalkBack. */
  label: string;
  /** When a heading next to it already shows the label. */
  labelHidden?: boolean;
  money: Money;
  /** `debt` is what is owed: no sign, and a negative one is a balance in favour. */
  kind?: MoneyKind;
  variant?: keyof typeof typography;
  /** Tone of the `Card` behind it. */
  tone?: CardTone;
};

/** An amount with its label, never truncated. It takes the whole width of its parent; inside a row, wrap it in a `flex: 1` view. */
export function MoneyText({
  colorScheme,
  label,
  labelHidden = false,
  money,
  kind = 'neutral',
  variant = 'titleLarge',
  tone = 'neutral',
}: MoneyTextProps) {
  const theme = colors[colorScheme];
  const text = signedMoney(money, kind);
  const type = typography[variant];
  const fit = useMoneyFit(text, type.fontSize, labelHidden ? undefined : label);
  const isIncome = kind === 'income' && money.amount > 0 && tone === 'neutral';

  return (
    <View
      accessibilityLabel={`${label}, ${spokenMoney(text, money.currency)}`}
      accessible
      onLayout={fit.onRowLayout}
      style={[styles.row, fit.ownLine && styles.stacked]}>
      {labelHidden ? null : (
        <Text key={label} onTextLayout={fit.onLabelTextLayout} style={[styles.label, { color: theme[roles[tone].label] }]}>
          {label}
        </Text>
      )}
      <Text
        key={`${text}|${fit.size}`}
        onTextLayout={fit.onAmountTextLayout}
        style={[
          type,
          tabularFigures,
          styles.amount,
          {
            color: theme[isIncome ? 'tertiary' : roles[tone].amount],
            fontSize: fit.size,
            lineHeight: Math.ceil((fit.size * type.lineHeight) / type.fontSize),
          },
        ]}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  amount: { flexShrink: 1 },
  label: { ...typography.bodyMedium, flexShrink: 1 },
  row: {
    alignItems: 'baseline',
    flexDirection: 'row',
    flexShrink: 1,
    gap: MONEY_LABEL_GAP,
    justifyContent: 'space-between',
    width: '100%',
  },
  stacked: { alignItems: 'flex-start', flexDirection: 'column', gap: spacing.xs },
});
