import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BottomSheet, Button, Icon, Text, TextField } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { civilDate, parseCivilDate } from '../../useCases/recurrence';
import { subscriptionDate } from '../../useCases/subscriptionPresentation';
import { PickerField } from './PickerField';
import { SubscriptionNotice, useAnnounce } from './SubscriptionNotice';

export function CivilDateField({ colorScheme, disabled, error, label, value, onChange }: {
  colorScheme: ColorScheme;
  disabled?: boolean;
  /** What is wrong with the date: in the sheet while it is open, under the field after. */
  error?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const theme = colors[colorScheme];
  const [open, setOpen] = useState(false);
  useAnnounce(error);
  const [requested, setMonth] = useState(value.slice(0, 7));
  let display = value;
  try {
    display = subscriptionDate(value, true);
  } catch {
    /* Preserve invalid text for correction. */
  }
  // With an unfinished date there is no month to show: the calendar opens on the current one.
  const month = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : civilDate(new Date()).slice(0, 7);
  const first = parseCivilDate(`${month}-01`);
  const year = first.getUTCFullYear();
  const m = first.getUTCMonth();
  const count = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
  const blanks = (first.getUTCDay() + 6) % 7;
  const shift = (offset: number) => setMonth(new Date(Date.UTC(year, m + offset, 1)).toISOString().slice(0, 7));
  const arrow = (name: string, monthLabel: string, offset: number) => (
    <Pressable accessibilityLabel={monthLabel} accessibilityRole="button" onPress={() => shift(offset)} style={styles.arrow}>
      <Icon colorScheme={colorScheme} name={name} />
    </Pressable>
  );
  return (
    <>
      <PickerField
        colorScheme={colorScheme}
        disabled={disabled}
        icon="calendar-today"
        label={label}
        onPress={() => {
          setMonth(value.slice(0, 7));
          setOpen(true);
        }}
        text={display}
        warning={open ? undefined : error}
      />
      {open ? (
        <BottomSheet
          colorScheme={colorScheme}
          footer={<Button colorScheme={colorScheme} label="Usar fecha" onPress={() => setOpen(false)} />}
          onClose={() => setOpen(false)}
          title={label}
          visible>
          <TextField
            colorScheme={colorScheme}
            hint="Escríbela o elige un día del calendario."
            label="Fecha YYYY-MM-DD"
            onChangeText={onChange}
            placeholder="2026-10-15"
            value={value}
          />
          {error ? <SubscriptionNotice colorScheme={colorScheme} error text={error} /> : null}
          <View>
            <View style={styles.month}>
              {arrow('chevron-left', 'Mes anterior', -1)}
              <Text accessibilityLiveRegion="polite" style={[styles.monthName, { color: theme.onSurface }]}>{monthName(first)}</Text>
              {arrow('chevron-right', 'Mes siguiente', 1)}
            </View>
            <View style={styles.grid}>
              {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(day => (
                <View key={day} importantForAccessibility="no-hide-descendants" style={styles.cell}>
                  <Text style={[typography.labelLarge, { color: theme.onSurfaceVariant }]}>{day}</Text>
                </View>
              ))}
              {Array.from({ length: blanks }, (_, index) => <View key={`blank-${index}`} style={styles.cell} />)}
              {Array.from({ length: count }, (_, index) => index + 1).map(day => {
                const date = `${month}-${String(day).padStart(2, '0')}`;
                const selected = date === value;
                return (
                  <Pressable
                    key={day}
                    accessibilityLabel={subscriptionDate(date, true)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      onChange(date);
                      setOpen(false);
                    }}
                    style={[styles.cell, selected ? { backgroundColor: theme.primary } : null]}>
                    <Text style={[typography.bodyLarge, { color: theme[selected ? 'onPrimary' : 'onSurface'] }]}>{day}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </BottomSheet>
      ) : null}
    </>
  );
}

const monthName = (date: Date) => new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);

const styles = StyleSheet.create({
  arrow: { alignItems: 'center', justifyContent: 'center', minHeight: minTouchTarget, minWidth: minTouchTarget },
  cell: { alignItems: 'center', borderRadius: shape.medium, justifyContent: 'center', minHeight: minTouchTarget, width: '14.28%' },
  // Seven days of 48 dp need more width than the sheet leaves on a 360 dp phone.
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -spacing.md },
  month: { alignItems: 'center', flexDirection: 'row' },
  monthName: { ...typography.titleMedium, flex: 1, textAlign: 'center' },
});
