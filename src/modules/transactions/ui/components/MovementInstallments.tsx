import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { ChoiceChip } from './ChoiceChip';

const COUNTS = ['1', '3', '6', '12', '18', '24', '36'];

type MovementInstallmentsProps = {
  colorScheme: ColorScheme;
  count: string;
  setCount: (value: string) => void;
  hasInterestFree: boolean;
  setHasInterestFree: (value: boolean) => void;
  interestFreeCount: string;
  setInterestFreeCount: (value: string) => void;
};

export function MovementInstallments({
  colorScheme, count, setCount, hasInterestFree, setHasInterestFree, interestFreeCount, setInterestFreeCount,
}: MovementInstallmentsProps) {
  const theme = colors[colorScheme];
  const total = Number(count) || 1;
  // A saved plan can have another number, and it must be seen as the chosen one.
  const counts = COUNTS.includes(String(total)) ? COUNTS : [...COUNTS, String(total)].sort((a, b) => Number(a) - Number(b));

  const select = (value: string) => {
    setCount(value);
    if (Number(value) <= 1) {
      setHasInterestFree(false);
      setInterestFreeCount('');
    } else if (hasInterestFree && Number(interestFreeCount) > Number(value)) {
      setInterestFreeCount(value);
    }
  };

  return (
    <View style={styles.block}>
      <Text style={[typography.labelLarge, { color: theme.onSurfaceVariant }]}>Número de cuotas</Text>
      <View style={styles.chips}>
        {counts.map(option => (
          <ChoiceChip key={option} accessibilityLabel={option === '1' ? '1 cuota' : `${option} cuotas`} colorScheme={colorScheme}
            label={option} onPress={() => select(option)} selected={option === String(total)} />
        ))}
      </View>
      {total > 1 ? (
        <Pressable
          accessibilityLabel="Cuotas sin intereses"
          accessibilityRole="switch"
          accessibilityState={{ checked: hasInterestFree }}
          onPress={() => {
            setHasInterestFree(!hasInterestFree);
            setInterestFreeCount(hasInterestFree ? '' : count);
          }}
          style={styles.switchRow}>
          <Text style={[typography.bodyLarge, styles.switchText, { color: theme.onSurface }]}>Cuotas sin intereses</Text>
          <View style={[styles.pill, { backgroundColor: hasInterestFree ? theme.primary : theme.outlineVariant }]}>
            <View style={[styles.knob, hasInterestFree ? styles.knobOn : null,
              { backgroundColor: hasInterestFree ? theme.onPrimary : theme.onSurfaceVariant }]} />
          </View>
        </Pressable>
      ) : null}
      {total > 1 && hasInterestFree ? (
        <View style={styles.chips}>
          {Array.from({ length: total }, (_, index) => String(index + 1)).map(option => (
            <ChoiceChip key={option} accessibilityLabel={`${option} sin intereses`} colorScheme={colorScheme} label={option}
              onPress={() => setInterestFreeCount(option)} selected={option === interestFreeCount} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  knob: { borderRadius: shape.full, height: 18, width: 18 },
  knobOn: { transform: [{ translateX: 18 }] },
  pill: { borderRadius: shape.full, justifyContent: 'center', minWidth: 42, padding: 3 },
  switchRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: minTouchTarget },
  switchText: { flex: 1 },
});
