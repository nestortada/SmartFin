import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SegmentedControl } from '../../../../shared/components';
import { colors, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { bogotaToday } from '../../../../shared/utils/transactionDate';
import { MovementTextField } from './MovementTextField';

const DAYS = [{ id: 'today', label: 'Hoy' }, { id: 'yesterday', label: 'Ayer' }, { id: 'other', label: 'Otra fecha' }] as const;
const DAY_MS = 86400000;

export function MovementDateField({ colorScheme, value, onChange }: {
  colorScheme: ColorScheme;
  /** Civil day in Colombia, `YYYY-MM-DD`. */
  value: string;
  onChange: (value: string) => void;
}) {
  const [writing, setWriting] = useState(false);
  const today = bogotaToday();
  // Colombia has no daylight saving time: 24 hours before is always the day before.
  const yesterday = bogotaToday(new Date(Date.now() - DAY_MS));
  const selected = writing ? 'other' : value === today ? 'today' : value === yesterday ? 'yesterday' : 'other';

  return (
    <View style={styles.block}>
      <Text style={[typography.labelLarge, { color: colors[colorScheme].onSurfaceVariant }]}>¿Cuándo fue?</Text>
      <SegmentedControl
        colorScheme={colorScheme}
        onSelect={day => {
          setWriting(day === 'other');
          const date = day === 'today' ? today : day === 'yesterday' ? yesterday : value;
          // The same day is not a change: saving it would drop the hour of an old movement.
          if (date !== value) onChange(date);
        }}
        options={DAYS}
        selected={selected}
      />
      {selected === 'other' ? (
        <MovementTextField
          colorScheme={colorScheme}
          label="Fecha"
          // Without this, writing today's or yesterday's date would hide the field under the finger.
          onChangeText={text => { setWriting(true); onChange(text); }}
          placeholder="YYYY-MM-DD"
          value={value}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ block: { gap: spacing.sm } });
