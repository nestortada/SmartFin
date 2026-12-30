import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

type ChoiceChipProps = {
  colorScheme: ColorScheme;
  label: string;
  /** Without it the chip is an action, not a choice. */
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
  /** What TalkBack says when the visible text is not enough, such as a number. */
  accessibilityLabel?: string;
  /** Colour that the person gave to the option; the name next to it identifies it. */
  tone?: string;
  /** What it opens or changes, after the text. */
  trailingIcon?: string;
};

export function ChoiceChip({ colorScheme, label, selected, disabled = false, onPress, accessibilityLabel = label, tone, trailingIcon }: ChoiceChipProps) {
  const theme = colors[colorScheme];
  const filled = selected && !disabled;
  const content = filled ? 'onPrimary' : disabled ? 'onSurfaceVariant' : 'onSurface';
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: filled ? theme.primary : theme.surfaceContainerHigh }]}>
      {selected ? <Icon color={content} colorScheme={colorScheme} name="check" size="small" />
        : tone ? <View style={[styles.dot, { backgroundColor: tone, borderColor: theme.outline }]} /> : null}
      <Text style={[styles.label, { color: theme[content] }]}>{label}</Text>
      {trailingIcon ? <Icon color={filled ? 'onPrimary' : 'onSurfaceVariant'} colorScheme={colorScheme} name={trailingIcon} size="small" /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignItems: 'center', borderRadius: shape.full, flexDirection: 'row', gap: spacing.sm, justifyContent: 'center',
    maxWidth: '100%', minHeight: minTouchTarget, minWidth: minTouchTarget, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
  },
  dot: { borderRadius: shape.full, borderWidth: 1, height: spacing.md, width: spacing.md },
  label: { ...typography.labelLarge, flexShrink: 1 },
});
