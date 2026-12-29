import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, TextInput, View } from 'react-native';
import { useCopAmountEdit } from '../hooks';
import { useMoneyFit } from '../hooks/useMoneyFit';
import { colors, minTouchTarget, shape, spacing, tabularFigures, typography, type ColorScheme } from '../theme';
import { hasTooManyCopDecimals } from '../utils/copAmountInput';
import { TOO_MANY_DECIMALS_MESSAGE } from '../utils/copAmountValidation';
import { Text } from './Text';

const type = typography.headlineSmall;

type MoneyFieldProps = {
  colorScheme: ColorScheme;
  label: string;
  /** Text of the amount («1.500,75»), not a number: the screen parses it and the use case validates it. */
  value: string;
  onChangeText: (text: string) => void;
  error?: string;
  disabled?: boolean;
  /** Shows a keyboard with the minus sign. */
  allowNegative?: boolean;
};

/** COP amount field. A long amount shrinks down to 12 sp and only then scrolls sideways (exception approved in PLAN.md). */
export function MoneyField({ colorScheme, label, value, onChangeText, error, disabled = false, allowNegative = false }: MoneyFieldProps) {
  const theme = colors[colorScheme];
  const edit = useCopAmountEdit(value);
  const [focused, setFocused] = useState(false);
  const message = hasTooManyCopDecimals(value) ? TOO_MANY_DECIMALS_MESSAGE : error;
  useEffect(() => { if (message) AccessibilityInfo.announceForAccessibility(message); }, [message]);

  // The field keeps its last size while a new text is measured, so it does not jump on every key.
  const fit = useMoneyFit(value, type.fontSize);
  const [size, setSize] = useState(type.fontSize);
  const nextSize = value === '' ? type.fontSize : fit.settled ? fit.size : size;
  if (nextSize !== size) setSize(nextSize);

  const color = theme[disabled ? 'onSurfaceVariant' : 'onSurface'];
  return (
    <View style={styles.container}>
      <Text accessible={false} importantForAccessibility="no" style={[styles.label, { color: theme.onSurfaceVariant }]}>
        {label}
      </Text>
      <View
        style={[
          styles.field,
          {
            backgroundColor: theme[disabled ? 'surfaceContainerHigh' : 'surfaceContainer'],
            borderColor: theme[message ? 'error' : focused ? 'primary' : 'outline'],
          },
        ]}>
        <Text accessible={false} importantForAccessibility="no" style={[styles.prefix, { color: theme.onSurfaceVariant }]}>$</Text>
        <View onLayout={fit.onRowLayout} style={styles.amount}>
          {/* A TextInput does not report the width of its text: this invisible copy does. */}
          <Text
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            key={`${value}|${fit.size}`}
            onTextLayout={fit.onAmountTextLayout}
            style={[type, tabularFigures, styles.probe, { fontSize: fit.size }]}>
            {value}
          </Text>
          <TextInput
            accessibilityHint={message}
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            editable={!disabled}
            keyboardType={allowNegative ? 'numeric' : 'decimal-pad'}
            onBlur={() => setFocused(false)}
            onChangeText={text => onChangeText(edit(text))}
            onFocus={() => setFocused(true)}
            placeholder="0"
            placeholderTextColor={theme.onSurfaceVariant}
            style={[styles.input, tabularFigures, { color, fontSize: size }]}
            value={value}
          />
        </View>
      </View>
      {message ? <Text style={[styles.message, { color: theme.error }]}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  amount: { flex: 1, overflow: 'hidden' },
  container: { gap: spacing.xs },
  field: {
    alignItems: 'center',
    borderRadius: shape.medium,
    borderWidth: 1,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  // No line height: on Android it would clip the enlarged text of a TextInput.
  input: { fontFamily: type.fontFamily, minHeight: minTouchTarget, paddingHorizontal: 0, paddingVertical: spacing.md },
  label: typography.labelLarge,
  message: typography.bodySmall,
  prefix: typography.titleLarge,
  probe: { left: 0, opacity: 0, position: 'absolute', right: 0 },
});
