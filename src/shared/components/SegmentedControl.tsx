import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../theme';

type SegmentedControlProps<T extends string> = {
  colorScheme: ColorScheme;
  options: readonly { id: T; label: string }[];
  selected: T;
  onSelect: (id: T) => void;
};

export function SegmentedControl<T extends string>({ colorScheme, options, selected, onSelect }: SegmentedControlProps<T>) {
  const theme = colors[colorScheme];
  return (
    <View style={[styles.track, { backgroundColor: theme.surfaceContainerHigh }]}>
      {options.map(({ id, label }) => {
        const active = id === selected;
        return (
          <Pressable
            key={id}
            accessibilityLabel={label}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => { if (!active) onSelect(id); }}
            style={[styles.option, active ? { backgroundColor: theme.primaryContainer } : null]}>
            <Text style={[styles.label, { color: active ? theme.onPrimaryContainer : theme.onSurface }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { ...typography.labelLarge, textAlign: 'center' },
  option: { alignItems: 'center', borderRadius: shape.full, flex: 1, justifyContent: 'center', minHeight: minTouchTarget, paddingHorizontal: spacing.md },
  track: { borderRadius: shape.full, flexDirection: 'row' },
});
