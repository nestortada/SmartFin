import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, spacing, typography, type ColorScheme } from '../theme';
import { bogotaToday } from '../utils/transactionDate';
import { SegmentedControl } from './SegmentedControl';
import { TextField } from './TextField';
import { Text } from './Text';

const DAYS = [{ id: 'today', label: 'Hoy' }, { id: 'yesterday', label: 'Ayer' }, { id: 'other', label: 'Otra fecha' }] as const;
const DAY_MS = 86400000;

export function DateField({ colorScheme, fieldLabel = 'Fecha', hint, label, value, onChange }: {
  colorScheme: ColorScheme;
  /** Name of the field of «Otra fecha». */
  fieldLabel?: string;
  hint?: string;
  label: string;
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
      <Text style={[typography.labelLarge, { color: colors[colorScheme].onSurfaceVariant }]}>{label}</Text>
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
        <TextField
          colorScheme={colorScheme}
          hint={hint}
          label={fieldLabel}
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
