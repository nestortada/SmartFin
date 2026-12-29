import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { Account } from '../../../accounts';
import type { Category } from '../../../categories';
import { BottomSheet, Icon } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography } from '../../../../shared/theme';
import type { Transaction } from '../../types';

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

export function AccountPickerModal({ accounts, selectedAccount, onSelectAccount, ...sheet }: FilterPickerProps & {
  accounts: Account[]; selectedAccount: string; onSelectAccount: (accountId: string) => void;
}) {
  return (
    <FilterSheet {...sheet} onSelect={onSelectAccount} selected={selectedAccount} title="Cuenta"
      options={[{ id: 'all', label: 'Todas las cuentas' }, ...accounts.map(({ id, name, institutionName, status }) => ({
        id, label: name,
        detail: [institutionName !== name && institutionName, status !== 'active' && 'Cerrada'].filter(Boolean).join(' · '),
      }))]} />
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

// ==========================================
// 4. OpTypePickerModal
// ==========================================
type OpTypePickerModalProps = {
  visible: boolean;
  onClose: () => void;
  isDark: boolean;
  themeColors: any;
  newOperationType: 'Débito' | 'Crédito';
  onSelectOpType: (op: 'Débito' | 'Crédito') => void;
};

export const OpTypePickerModal: React.FC<OpTypePickerModalProps> = ({
  visible,
  onClose,
  isDark,
  themeColors,
  newOperationType,
  onSelectOpType,
}) => {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <View style={[styles.glassModal, { backgroundColor: isDark ? '#161420' : '#fff', borderColor: themeColors.border }]}>
          <Text style={[styles.modalTitle, { color: themeColors.text, marginBottom: 12 }]}>Selecciona Tipo de Operación</Text>
          <Pressable
            onPress={() => {
              onSelectOpType('Débito');
              onClose();
            }}
            style={styles.modalOption}>
            <Text style={[styles.modalOptionText, newOperationType === 'Débito' && styles.modalOptionActive, { color: themeColors.text }]}>
              💳 Débito
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              onSelectOpType('Crédito');
              onClose();
            }}
            style={styles.modalOption}>
            <Text style={[styles.modalOptionText, newOperationType === 'Crédito' && styles.modalOptionActive, { color: themeColors.text }]}>
              💳 Crédito
            </Text>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
};

// ==========================================
// 5. InlineOpTypeModal
// ==========================================
type InlineOpTypeModalProps = {
  tx: Transaction | null;
  operationType?: 'Débito' | 'Crédito';
  onClose: () => void;
  isDark: boolean;
  themeColors: any;
  onSelectOpType: (tx: Transaction, op: 'Débito' | 'Crédito') => void;
};

export const InlineOpTypeModal: React.FC<InlineOpTypeModalProps> = ({
  tx,
  operationType,
  onClose,
  isDark,
  themeColors,
  onSelectOpType,
}) => {
  if (!tx) return null;

  return (
    <Modal visible={tx !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <View style={[styles.glassModal, { backgroundColor: isDark ? '#161420' : '#fff', borderColor: themeColors.border }]}>
          <Text style={[styles.modalTitle, { color: themeColors.text, marginBottom: 12 }]}>Tipo de Operación</Text>
          
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: operationType === 'Débito' }}
            onPress={() => {
              onSelectOpType(tx, 'Débito');
              onClose();
            }}
            style={styles.modalOption}>
            <Text style={[
              styles.modalOptionText, 
              operationType === 'Débito' && styles.modalOptionActive,
              { color: themeColors.text }
            ]}>
              💳 Débito
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: operationType === 'Crédito' }}
            onPress={() => {
              onSelectOpType(tx, 'Crédito');
              onClose();
            }}
            style={styles.modalOption}>
            <Text style={[
              styles.modalOptionText, 
              operationType === 'Crédito' && styles.modalOptionActive,
              { color: themeColors.text }
            ]}>
              💳 Crédito
            </Text>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
};

// ==========================================
// 6. InstallmentPickerModal
// ==========================================
type InstallmentPickerModalProps = {
  tx: Transaction | null;
  onClose: () => void;
  isDark: boolean;
  themeColors: any;
  installmentCount: string;
  onChangeInstallmentCount: (value: string) => void;
  hasInterestFreeInstallments: boolean;
  onChangeHasInterestFreeInstallments: (value: boolean) => void;
  interestFreeInstallmentCount: string;
  onChangeInterestFreeInstallmentCount: (value: string) => void;
  onSave: () => void;
};

export const InstallmentPickerModal: React.FC<InstallmentPickerModalProps> = ({
  tx,
  onClose,
  isDark,
  themeColors,
  installmentCount,
  onChangeInstallmentCount,
  hasInterestFreeInstallments,
  onChangeHasInterestFreeInstallments,
  interestFreeInstallmentCount,
  onChangeInterestFreeInstallmentCount,
  onSave,
}) => {
  if (!tx) return null;

  const selectedInstallmentCount = Math.max(Number(installmentCount) || 1, 1);
  const installmentOptions = ['1', '3', '6', '12', '18', '24', '36'];
  const interestFreeOptions = Array.from({ length: selectedInstallmentCount }, (_, index) => String(index + 1));

  const selectInstallmentCount = (value: string) => {
    onChangeInstallmentCount(value);
    const nextCount = Number(value) || 1;
    if (nextCount <= 1) {
      onChangeHasInterestFreeInstallments(false);
      onChangeInterestFreeInstallmentCount('');
      return;
    }

    const currentInterestFreeCount = Number(interestFreeInstallmentCount) || 0;
    if (currentInterestFreeCount > nextCount) {
      onChangeInterestFreeInstallmentCount(value);
    }
  };

  return (
    <Modal visible={tx !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable
          onPress={event => event.stopPropagation()}
          style={[styles.glassModal, { backgroundColor: isDark ? '#161420' : '#fff', borderColor: themeColors.border }]}>
          <Text style={[styles.modalTitle, { color: themeColors.text, marginBottom: 6 }]}>Cuotas de la compra</Text>
          <Text style={[styles.installmentMerchant, { color: themeColors.muted }]} numberOfLines={1}>
            {tx.merchantName || tx.description}
          </Text>

          <Text style={[styles.installmentSectionTitle, { color: themeColors.text }]}>Numero de cuotas</Text>
          <View style={styles.installmentGrid}>
            {installmentOptions.map(option => (
              <Pressable
                key={option}
                onPress={() => selectInstallmentCount(option)}
                style={[
                  styles.installmentChip,
                  {
                    backgroundColor: installmentCount === option ? themeColors.primary : themeColors.card,
                    borderColor: installmentCount === option ? themeColors.primary : themeColors.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.installmentChipText,
                    { color: installmentCount === option ? themeColors.background : themeColors.text },
                  ]}>
                  {option}x
                </Text>
              </Pressable>
            ))}
          </View>

          {selectedInstallmentCount > 1 ? (
            <>
              <Pressable
                onPress={() => {
                  const nextValue = !hasInterestFreeInstallments;
                  onChangeHasInterestFreeInstallments(nextValue);
                  onChangeInterestFreeInstallmentCount(nextValue ? installmentCount : '');
                }}
                style={[styles.interestFreeToggle, { borderColor: themeColors.border }]}>
                <View>
                  <Text style={[styles.interestFreeTitle, { color: themeColors.text }]}>Cuotas sin intereses</Text>
                  <Text style={[styles.interestFreeSubtitle, { color: themeColors.muted }]}>
                    Indica cuantas cuotas no generan intereses
                  </Text>
                </View>
                <Text style={[styles.interestFreeState, { color: hasInterestFreeInstallments ? themeColors.primary : themeColors.muted }]}>
                  {hasInterestFreeInstallments ? 'Si' : 'No'}
                </Text>
              </Pressable>

              {hasInterestFreeInstallments ? (
                <View style={styles.installmentGrid}>
                  {interestFreeOptions.map(option => (
                    <Pressable
                      key={option}
                      onPress={() => onChangeInterestFreeInstallmentCount(option)}
                      style={[
                        styles.installmentChip,
                        {
                          backgroundColor:
                            interestFreeInstallmentCount === option ? themeColors.primary : themeColors.card,
                          borderColor:
                            interestFreeInstallmentCount === option ? themeColors.primary : themeColors.border,
                        },
                      ]}>
                      <Text
                        style={[
                          styles.installmentChipText,
                          { color: interestFreeInstallmentCount === option ? themeColors.background : themeColors.text },
                        ]}>
                        {option}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </>
          ) : null}

          <Pressable onPress={onSave} style={[styles.installmentSaveButton, { backgroundColor: themeColors.primary }]}>
            <Text style={[styles.installmentSaveText, { color: themeColors.background }]}>Guardar cuotas</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  filterOption: {
    alignItems: 'center', borderRadius: shape.medium, flexDirection: 'row', gap: spacing.md,
    minHeight: minTouchTarget, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
  },
  filterOptionText: { flex: 1 },
  filterOptions: { gap: spacing.xs },
  modalOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(5, 4, 8, 0.72)',
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  glassModal: {
    borderRadius: 24,
    borderWidth: 1,
    maxHeight: '60%',
    padding: 20,
    shadowColor: '#000',
    shadowOffset: {
      height: 8,
      width: 0,
    },
    shadowOpacity: 0.44,
    shadowRadius: 10.32,
    width: '85%',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 16,
    textAlign: 'center',
  },
  modalOption: {
    borderRadius: 12,
    marginVertical: 4,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  modalOptionText: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  modalOptionActive: {
    color: '#00e475',
  },
  installmentChip: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flexGrow: 1,
    justifyContent: 'center',
    minHeight: 42,
    minWidth: 58,
    paddingHorizontal: 10,
  },
  installmentChipText: {
    fontSize: 14,
    fontWeight: '900',
  },
  installmentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  installmentMerchant: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 14,
    textAlign: 'center',
  },
  installmentSaveButton: {
    alignItems: 'center',
    borderRadius: 14,
    justifyContent: 'center',
    marginTop: 18,
    minHeight: 48,
  },
  installmentSaveText: {
    fontSize: 15,
    fontWeight: '900',
  },
  installmentSectionTitle: {
    fontSize: 13,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  interestFreeState: {
    fontSize: 14,
    fontWeight: '900',
  },
  interestFreeSubtitle: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  interestFreeTitle: {
    fontSize: 14,
    fontWeight: '900',
  },
  interestFreeToggle: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    padding: 12,
  },
});
