import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../theme';
import { Text } from './Text';

type SegmentedControlProps<T extends string> = {
  colorScheme: ColorScheme;
  options: readonly { id: T; label: string }[];
  selected: T;
  onSelect: (id: T) => void;
};

export function SegmentedControl<T extends string>({ colorScheme, options, selected, onSelect }: SegmentedControlProps<T>) {
  const theme = colors[colorScheme];
  const { fontScale } = useWindowDimensions();
  // Three words do not fit side by side in large text: Android would split them.
  const stacked = options.length > 2 && fontScale > 1.1;
  return (
    <View style={[styles.track, stacked ? styles.stackedTrack : null, { backgroundColor: theme.surfaceContainerHigh }]}>
      {options.map(({ id, label }) => {
        const active = id === selected;
        return (
          <Pressable
            key={id}
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => { if (!active) onSelect(id); }}
            style={[styles.option, stacked ? null : styles.sideBySide, active ? { backgroundColor: theme.primary } : null]}>
            <Text style={[styles.label, { color: active ? theme.onPrimary : theme.onSurface }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { ...typography.labelLarge, textAlign: 'center' },
  option: { alignItems: 'center', borderRadius: shape.full, justifyContent: 'center', minHeight: minTouchTarget, paddingHorizontal: spacing.md },
  sideBySide: { flex: 1 },
  stackedTrack: { borderRadius: minTouchTarget / 2, flexDirection: 'column' },
  track: { borderRadius: shape.full, flexDirection: 'row' },
});
