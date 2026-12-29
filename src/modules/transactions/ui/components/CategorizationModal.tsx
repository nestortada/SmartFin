import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { BottomSheet, Button, MoneyText, Text } from '../../../../shared/components';
import { useWriteGuard } from '../../../../shared/hooks';
import { colors, minTouchTarget, shape, spacing, typography } from '../../../../shared/theme';
import { transactionDateKey } from '../../../../shared/utils/transactionDate';
import type { Category } from '../../../categories/types';
import { MONTH_NAMES_SPANISH } from '../../hooks/useTransactionsList';
import type { Transaction } from '../../types';
import { categoryFitsMovement } from '../../useCases';
import { movementTypeName } from '../transactionsScreenFormatters';
import { ChoiceChip } from './ChoiceChip';
import { MovementCategoryPicker } from './MovementCategoryPicker';
import { MovementSwitch } from './MovementSwitch';

type CategorizationModalProps = {
  visible: boolean;
  onClose: () => void;
  tx: Transaction | null;
  accountName?: string;
  /** «Origen → Destino» of a transfer: it has no category, and is deleted with its other side and its tax. */
  transferRoute?: string;
  /** Only for a movement whose payment can be changed from here. */
  operationType?: 'Débito' | 'Crédito';
  onChangeOperationType: (tx: Transaction) => void;
  /** Only for a purchase with installments to change; without `count` while the plans are not known. */
  installments?: { count?: number };
  onEditInstallments: (tx: Transaction) => void;
  isDark: boolean;
  categories: Category[];
  quickCategoryIds?: string[];
  onSelectCategory: (categoryId: string, applyToFuture: boolean) => Promise<boolean | void>;
  /** Both answer false if nothing was saved: the sheet stays open. */
  onDeleteTransaction: (id: string) => Promise<boolean | void>;
  onCreateCategory: (name: string, color: string, type?: 'income' | 'expense') => Promise<Category | null>;
  onEditTransaction: (tx: Transaction) => void;
};

/** What the person can give to a category: saved data, not colours of the app. */
const CATEGORY_COLORS = [
  { color: '#bbc3ff', name: 'Azul claro' },
  { color: '#cdbdff', name: 'Lila' },
  { color: '#8ea2ff', name: 'Azul' },
  { color: '#d7b7ff', name: 'Violeta' },
  { color: '#ffb4ab', name: 'Rosa' },
  { color: '#8fd8ff', name: 'Celeste' },
  { color: '#62ff96', name: 'Verde' },
  { color: '#ffd062', name: 'Amarillo' },
];
const FIRST_COLOR = CATEGORY_COLORS[0]!.color;

function describeWhen(tx: Transaction): string {
  const [year, month = '', day] = transactionDateKey(tx).split('-');
  const date = `${Number(day)} de ${(MONTH_NAMES_SPANISH[month] ?? month).toLowerCase()} de ${year}`;
  return tx.datePrecision === 'dateTime' && tx.localTime ? `${date}, ${tx.localTime} en Colombia` : date;
}

/** The detail of a movement: what it is, its category, how it was paid, and editing or deleting it. */
export function CategorizationModal({
  visible,
  onClose,
  tx,
  accountName,
  transferRoute,
  operationType,
  onChangeOperationType,
  installments,
  onEditInstallments,
  isDark,
  categories,
  quickCategoryIds = [],
  onSelectCategory,
  onDeleteTransaction,
  onCreateCategory,
  onEditTransaction,
}: CategorizationModalProps) {
  const colorScheme = isDark ? 'dark' : 'light';
  const theme = colors[colorScheme];
  const [applyToFuture, setApplyToFuture] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>();
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryColor, setNewCategoryColor] = useState(FIRST_COLOR);
  const guard = useWriteGuard();

  useEffect(() => {
    if (visible) {
      setApplyToFuture(false);
      setNewCategoryName('');
      setNewCategoryColor(FIRST_COLOR);
      setSelectedCategoryId(tx?.categoryId);
    }
  }, [tx?.id, tx?.categoryId, visible]);

  if (!tx) return null;

  const isIncome = tx.direction === 'inflow' || tx.type === 'income';
  const type = isIncome ? 'income' : 'expense';
  const name = movementTypeName(tx.type, isIncome);
  const title = `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  const selectedCategory = categories.find(category => category.id === selectedCategoryId);
  const close = () => guard.leave(selectedCategoryId !== tx.categoryId || applyToFuture || newCategoryName.trim() !== '', onClose);

  const saveCategory = async () => {
    if (guard.isRunning() || !selectedCategory) return;
    if (await onSelectCategory(selectedCategory.id, applyToFuture) !== false) onClose();
  };

  const createCategory = async (categoryName: string) => {
    const created = await onCreateCategory(categoryName, newCategoryColor, type);
    if (created) setSelectedCategoryId(created.id);
    return created !== null;
  };

  const confirmDeletion = () => {
    if (guard.isRunning()) return;
    Alert.alert(
      'Eliminar movimiento',
      transferRoute
        ? `${transferRoute}. Se borrarán la salida, la entrada y el 4x1000 si lo tiene, y cambiarán los saldos de las dos cuentas. No se podrá deshacer.`
        : 'Se borrará de este teléfono y no se podrá deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          onPress: async () => {
            if (await onDeleteTransaction(tx.id) !== false) onClose();
          },
          style: 'destructive',
          text: 'Eliminar',
        },
      ],
    );
  };

  // With a write running these only say that it is saving: they would open a movement that is changing or gone.
  const edit = () => guard.leave(false, () => {
    onClose();
    onEditTransaction(tx);
  });
  const open = (change: (tx: Transaction) => void) => () => guard.leave(false, () => change(tx));

  return (
    <BottomSheet
      colorScheme={colorScheme}
      footer={transferRoute
        ? <Button colorScheme={colorScheme} icon="edit" label="Editar" onPress={edit} />
        : <Button colorScheme={colorScheme} label="Guardar categoría" onPress={saveCategory}
          // With a new one half written it would save the previous category and lose the name.
          disabled={!selectedCategory || newCategoryName.trim() !== ''} />}
      onClose={close}
      title={title}
      visible={visible}>
      <View style={styles.summary}>
        <Text style={[typography.titleMedium, { color: theme.onSurface }]}>{tx.merchantName || tx.description}</Text>
        <MoneyText
          colorScheme={colorScheme}
          kind={transferRoute ? 'neutral' : isIncome ? 'income' : 'expense'}
          label={title}
          labelHidden
          money={{ amount: tx.amount, currency: tx.currency }}
          variant="headlineMedium"
        />
        {transferRoute ? (
          <Text accessibilityLabel={`De ${transferRoute.replace(' → ', ' a ')}`} style={[typography.bodyLarge, { color: theme.onSurface }]}>
            {transferRoute}
          </Text>
        ) : null}
        <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
          {[transferRoute ? undefined : accountName, describeWhen(tx)].filter(Boolean).join(' · ')}
        </Text>
      </View>

      {operationType ? (
        <View style={styles.chips}>
          <ChoiceChip colorScheme={colorScheme} label={`Tipo de pago: ${operationType}`} onPress={open(onChangeOperationType)} trailingIcon="expand-more" />
          {installments ? (
            <ChoiceChip
              colorScheme={colorScheme}
              label={installments.count === undefined ? 'Cuotas' : `Cuotas: ${installments.count}`}
              onPress={open(onEditInstallments)}
              trailingIcon="expand-more"
            />
          ) : null}
        </View>
      ) : null}

      {transferRoute ? null : (
        <>
          <MovementCategoryPicker
            categories={categories.filter(category => categoryFitsMovement(category, type))}
            colorScheme={colorScheme}
            onCreate={createCategory}
            onNameChange={setNewCategoryName}
            onSelect={setSelectedCategoryId}
            quickIds={quickCategoryIds}
            selected={selectedCategory}>
            <View style={styles.colors}>
              {CATEGORY_COLORS.map(option => (
                <Pressable
                  key={option.color}
                  accessibilityLabel={`Color ${option.name}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: option.color === newCategoryColor }}
                  onPress={() => setNewCategoryColor(option.color)}
                  style={styles.color}>
                  {/* The ring is apart from the colour: next to a pale one it would not be seen. */}
                  <View style={[styles.ring, option.color === newCategoryColor ? { borderColor: theme.onSurface, borderWidth: 2 } : null]}>
                    <View style={[styles.swatch, { backgroundColor: option.color }]} />
                  </View>
                </Pressable>
              ))}
            </View>
          </MovementCategoryPicker>
          <MovementSwitch
            checked={applyToFuture}
            colorScheme={colorScheme}
            detail="Propone esta categoría en los próximos movimientos del mismo comercio"
            label="Guardar regla automática"
            onChange={setApplyToFuture}
          />
        </>
      )}

      <View style={styles.actions}>
        {transferRoute ? null : <Button colorScheme={colorScheme} icon="edit" label="Editar" onPress={edit} variant="secondary" />}
        <Button colorScheme={colorScheme} icon="delete" label="Eliminar" onPress={confirmDeletion} variant="text" />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  color: { alignItems: 'center', height: minTouchTarget, justifyContent: 'center', width: minTouchTarget },
  colors: { flexDirection: 'row', flexWrap: 'wrap' },
  ring: { alignItems: 'center', borderRadius: shape.full, height: 28, justifyContent: 'center', width: 28 },
  summary: { gap: spacing.xs },
  swatch: { borderRadius: shape.full, height: 20, width: 20 },
});
