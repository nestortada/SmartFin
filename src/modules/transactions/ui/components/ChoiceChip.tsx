import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';

type ChoiceChipProps = {
  colorScheme: ColorScheme;
  label: string;
  /** Without it the chip is an action, not a choice. */
  selected?: boolean;
  onPress: () => void;
  /** What TalkBack says when the visible text is not enough, such as a number. */
  accessibilityLabel?: string;
  /** Colour that the person gave to the option; the name next to it identifies it. */
  tone?: string;
  /** What it opens or changes, after the text. */
  trailingIcon?: string;
};

export function ChoiceChip({ colorScheme, label, selected, onPress, accessibilityLabel = label, tone, trailingIcon }: ChoiceChipProps) {
  const theme = colors[colorScheme];
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: selected ? theme.primary : theme.surfaceContainerHigh }]}>
      {selected ? <Icon color="onPrimary" colorScheme={colorScheme} name="check" size="small" />
        : tone ? <View style={[styles.dot, { backgroundColor: tone, borderColor: theme.outline }]} /> : null}
      <Text style={[styles.label, { color: selected ? theme.onPrimary : theme.onSurface }]}>{label}</Text>
      {trailingIcon ? <Icon color={selected ? 'onPrimary' : 'onSurfaceVariant'} colorScheme={colorScheme} name={trailingIcon} size="small" /> : null}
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
