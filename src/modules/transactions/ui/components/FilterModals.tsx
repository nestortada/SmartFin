import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Account } from '../../../accounts';
import type { Category } from '../../../categories';
import { BottomSheet, Button, Icon } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography } from '../../../../shared/theme';
import type { Transaction } from '../../types';
import { MovementInstallments } from './MovementInstallments';

type FilterOption = { id: string; label: string; detail?: string };

/** One choice, and it closes: «all» is one more option. */
function FilterSheet({ visible, onClose, isDark, title, options, selected, onSelect }: {
  visible: boolean; onClose: () => void; isDark: boolean; title: string; options: FilterOption[]; selected: string; onSelect: (id: string) => void;
}) {
  const colorScheme = isDark ? 'dark' : 'light';
  const theme = colors[colorScheme];
  return (
    <BottomSheet colorScheme={colorScheme} onClose={onClose} title={title} visible={visible}>
      <View style={styles.filterOptions}>
        {options.map(({ id, label, detail }) => {
          const active = id === selected;
          return (
            <Pressable
              key={id}
              accessibilityLabel={detail ? `${label}, ${detail}` : label}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => { onSelect(id); onClose(); }}
              style={[styles.filterOption, active ? { backgroundColor: theme.primaryContainer } : null]}>
              <View style={styles.filterOptionText}>
                <Text style={[typography.titleMedium, { color: active ? theme.onPrimaryContainer : theme.onSurface }]}>{label}</Text>
                {detail ? (
                  <Text style={[typography.bodyMedium, { color: active ? theme.onPrimaryContainerVariant : theme.onSurfaceVariant }]}>{detail}</Text>
                ) : null}
              </View>
              {active ? <Icon color="onPrimaryContainer" colorScheme={colorScheme} name="check" /> : null}
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
}

type FilterPickerProps = { visible: boolean; onClose: () => void; isDark: boolean };

export function MonthPickerModal({ months, selectedMonth, onSelectMonth, formatYearMonth, ...sheet }: FilterPickerProps & {
  months: string[]; selectedMonth: string; onSelectMonth: (month: string) => void; formatYearMonth: (month: string) => string;
}) {
  return (
    <FilterSheet {...sheet} onSelect={onSelectMonth} selected={selectedMonth} title="Mes"
      options={[{ id: 'all', label: 'Todos los meses' }, ...months.map(month => ({ id: month, label: formatYearMonth(month) }))]} />
  );
}

const accountOption = ({ id, name, institutionName, status }: Account): FilterOption => ({
  id, label: name,
  detail: [institutionName !== name && institutionName, status !== 'active' && 'Cerrada'].filter(Boolean).join(' · '),
});

export function AccountPickerModal({ accounts, selectedAccount, onSelectAccount, ...sheet }: FilterPickerProps & {
  accounts: Account[]; selectedAccount: string; onSelectAccount: (accountId: string) => void;
}) {
  return (
    <FilterSheet {...sheet} onSelect={onSelectAccount} selected={selectedAccount} title="Cuenta"
      options={[{ id: 'all', label: 'Todas las cuentas' }, ...accounts.map(accountOption)]} />
  );
}

export function CategoryPickerModal({ categories, selectedCategory, onSelectCategory, ...sheet }: FilterPickerProps & {
  categories: Category[]; selectedCategory: string; onSelectCategory: (categoryId: string) => void;
}) {
  return (
    <FilterSheet {...sheet} onSelect={onSelectCategory} selected={selectedCategory} title="Categoría"
      options={[{ id: 'all', label: 'Todas las categorías' }, ...categories.map(({ id, name }) => ({ id, label: name }))]} />
  );
}

type OperationType = 'Débito' | 'Crédito';

export function InlineOpTypeModal({ tx, operationType = '', onSelectOpType, ...sheet }: Omit<FilterPickerProps, 'visible'> & {
  tx: Transaction | null; operationType?: OperationType | ''; onSelectOpType: (tx: Transaction, operationType: OperationType) => void;
}) {
  if (!tx) return null;
  return (
    <FilterSheet {...sheet} onSelect={id => onSelectOpType(tx, id as OperationType)} selected={operationType} title="Tipo de pago" visible
      options={[{ id: 'Débito', label: 'Débito' }, { id: 'Crédito', label: 'Crédito' }]} />
  );
}

/** A purchase that goes to debit: nothing says which account paid it, so the person does. */
export function DebitAccountModal({ tx, accounts, onSelectAccount, ...sheet }: Omit<FilterPickerProps, 'visible'> & {
  tx: Transaction | null; accounts: Account[]; onSelectAccount: (tx: Transaction, accountId: string) => void;
}) {
  if (!tx) return null;
  return (
    <FilterSheet {...sheet} onSelect={id => onSelectAccount(tx, id)} selected="" title="¿Con qué cuenta pagaste?" visible
      options={accounts.map(accountOption)} />
  );
}

export function InstallmentPickerModal({
  tx, onClose, isDark, onSave, installmentCount, onChangeInstallmentCount, hasInterestFreeInstallments,
  onChangeHasInterestFreeInstallments, interestFreeInstallmentCount, onChangeInterestFreeInstallmentCount,
}: Omit<FilterPickerProps, 'visible'> & {
  tx: Transaction | null; onSave: () => void | Promise<void>;
  installmentCount: string; onChangeInstallmentCount: (value: string) => void;
  hasInterestFreeInstallments: boolean; onChangeHasInterestFreeInstallments: (value: boolean) => void;
  interestFreeInstallmentCount: string; onChangeInterestFreeInstallmentCount: (value: string) => void;
}) {
  if (!tx) return null;
  const colorScheme = isDark ? 'dark' : 'light';
  return (
    <BottomSheet colorScheme={colorScheme} footer={<Button colorScheme={colorScheme} label="Guardar cuotas" onPress={onSave} />}
      onClose={onClose} title="Cuotas de la compra" visible>
      <Text style={[typography.bodyLarge, { color: colors[colorScheme].onSurfaceVariant }]}>{tx.merchantName || tx.description}</Text>
      <MovementInstallments
        colorScheme={colorScheme}
        count={installmentCount}
        hasInterestFree={hasInterestFreeInstallments}
        interestFreeCount={interestFreeInstallmentCount}
        setCount={onChangeInstallmentCount}
        setHasInterestFree={onChangeHasInterestFreeInstallments}
        setInterestFreeCount={onChangeInterestFreeInstallmentCount}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  filterOption: {
    alignItems: 'center', borderRadius: shape.medium, flexDirection: 'row', gap: spacing.md,
    minHeight: minTouchTarget, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
  },
  filterOptionText: { flex: 1 },
  filterOptions: { gap: spacing.xs },
});
