import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Category } from '../../../categories';
import { Button, Text } from '../../../../shared/components';
import { colors, minTouchTarget, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { ChoiceChip } from './ChoiceChip';
import { MovementTextField } from './MovementTextField';

type MovementCategoryPickerProps = {
  colorScheme: ColorScheme;
  /** The ones a movement of this type can take. */
  categories: Category[];
  /** In sight without opening «Más». */
  quickIds: string[];
  selected?: Category;
  onSelect: (categoryId: string) => void;
  /** Whether it was created. */
  onCreate: (name: string) => Promise<boolean>;
  /** So that the sheet knows that there is something typed. */
  onNameChange?: (name: string) => void;
  /** What else to choose for the new one, before «Crear categoría». */
  children?: React.ReactNode;
};

export function MovementCategoryPicker({ colorScheme, categories, quickIds, selected, onSelect, onCreate, onNameChange, children }: MovementCategoryPickerProps) {
  const theme = colors[colorScheme];
  const [open, setOpen] = useState(false);
  const [name, setTypedName] = useState('');
  const setName = (value: string) => { setTypedName(value); onNameChange?.(value); };
  const quick = quickIds.flatMap(id => categories.find(category => category.id === id) ?? []);
  // The chosen one, also by a rule, is always in sight.
  const inSight = selected && !quickIds.includes(selected.id) ? [...quick, selected] : quick;

  // A name left out of sight would still count as something typed.
  const close = () => { setName(''); setOpen(false); };
  const create = async () => {
    if (name.trim() && await onCreate(name.trim())) close();
  };

  return (
    <View style={styles.block}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.onSurfaceVariant }]}>Categoría</Text>
        <Button
          colorScheme={colorScheme}
          expanded={open}
          icon={open ? 'expand-less' : 'expand-more'}
          label={open ? 'Menos' : 'Más'}
          onPress={open ? close : () => setOpen(true)}
          variant="text"
        />
      </View>
      <View style={styles.chips}>
        {(open ? categories : inSight).map(category => (
          <ChoiceChip
            key={category.id}
            colorScheme={colorScheme}
            label={category.name}
            onPress={() => { onSelect(category.id); close(); }}
            selected={category.id === selected?.id}
            tone={category.color}
          />
        ))}
      </View>
      {open ? (
        <>
          <MovementTextField colorScheme={colorScheme} label="Nueva categoría" onChangeText={setName} value={name} />
          {children}
          <Button colorScheme={colorScheme} label="Crear categoría" onPress={create} variant="secondary" />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  // Room for one row, so that what is below does not move when the last ones used arrive.
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, minHeight: minTouchTarget },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  title: { ...typography.labelLarge, flexShrink: 1 },
});
