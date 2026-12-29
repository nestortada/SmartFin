import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';

type MovementSwitchProps = {
  colorScheme: ColorScheme;
  label: string;
  /** What it does now, under the label. */
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

export function MovementSwitch({ colorScheme, label, detail, checked, onChange }: MovementSwitchProps) {
  const theme = colors[colorScheme];
  return (
    <Pressable
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      accessibilityRole="switch"
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      style={styles.row}>
      <View style={styles.text}>
        <Text style={[typography.bodyLarge, { color: theme.onSurface }]}>{label}</Text>
        {detail ? <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>{detail}</Text> : null}
      </View>
      <View style={[styles.pill, { backgroundColor: checked ? theme.primary : theme.outlineVariant }]}>
        <View style={[styles.knob, checked ? styles.knobOn : null, { backgroundColor: checked ? theme.onPrimary : theme.onSurfaceVariant }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  knob: { borderRadius: shape.full, height: 18, width: 18 },
  knobOn: { transform: [{ translateX: 18 }] },
  pill: { borderRadius: shape.full, justifyContent: 'center', minWidth: 42, padding: 3 },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: minTouchTarget },
  text: { flex: 1 },
});
