import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { MovementSwitch } from './MovementSwitch';
import { MovementTextField } from './MovementTextField';

type MovementDetailsProps = {
  colorScheme: ColorScheme;
  hasTime: boolean;
  setHasTime: (value: boolean) => void;
  time: string;
  setTime: (value: string) => void;
  notes: string;
  setNotes: (value: string) => void;
};

/** Hour and note, closed at first: what they already have is said without opening them. */
export function MovementDetails({ colorScheme, hasTime, setHasTime, time, setTime, notes, setNotes }: MovementDetailsProps) {
  const theme = colors[colorScheme];
  const [open, setOpen] = useState(false);
  const missingTime = hasTime && !time.trim();
  // An hour still to be written is never hidden: without it the movement is not saved.
  const shown = open || missingTime;
  const summary = [hasTime ? `Hora: ${time}` : '', notes.trim() ? `Nota: ${notes.trim()}` : ''].filter(Boolean).join(' · ')
    || 'Hora y nota, opcionales';

  return (
    <View style={styles.block}>
      <Pressable
        accessibilityLabel={shown ? 'Hora y nota, más detalles' : `${summary}, más detalles`}
        accessibilityRole="button"
        accessibilityState={{ expanded: shown }}
        onPress={() => {
          if (shown && missingTime) setHasTime(false);
          setOpen(!shown);
        }}
        style={[styles.header, { borderColor: theme.outline }]}>
        <View style={styles.text}>
          <Text style={[typography.titleMedium, { color: theme.onSurface }]}>Más detalles</Text>
          {shown ? null : (
            <Text numberOfLines={2} style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>{summary}</Text>
          )}
        </View>
        <Icon color="onSurfaceVariant" colorScheme={colorScheme} name={shown ? 'expand-less' : 'expand-more'} />
      </Pressable>
      {shown ? (
        <>
          <MovementSwitch checked={hasTime} colorScheme={colorScheme} label="Agregar hora" onChange={setHasTime} />
          {hasTime ? (
            <MovementTextField colorScheme={colorScheme} label="Hora en Colombia" onChangeText={text => { setOpen(true); setTime(text); }}
              placeholder="HH:mm (24 horas)" value={time} />
          ) : null}
          <MovementTextField colorScheme={colorScheme} label="Nota (opcional)" onChangeText={setNotes}
            placeholder="Ej: Almuerzo de trabajo" value={notes} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  header: {
    alignItems: 'center', borderRadius: shape.medium, borderWidth: 1, flexDirection: 'row', gap: spacing.md,
    minHeight: minTouchTarget, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
  },
  text: { flex: 1 },
});
