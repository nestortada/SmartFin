import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { DebitCardIncomeFrequency, DebitCardIncomeType } from '../../useCases';
import type { DebitCardFormState } from '../debitCardForm';
import { useCopAmountEdit } from '../../../../shared/hooks';
import { formatStoredCopBalance } from '../../../../shared/utils/copAmountInput';
import { debitCardsStyles as styles } from '../debitCardsStyles';
import type { DebitCardsPalette } from '../debitCardsPalette';

/** F1 (precision a): shown while the stored income (0 or more than two decimals) has not been typed again. */
export const INVALID_STORED_INCOME_NOTICE =
  'El monto guardado no es válido (0 o más de dos decimales). Escribe el monto esperado.';

type DebitCardFormModalProps = {
  input: DebitCardFormState;
  onChange: (input: DebitCardFormState) => void;
  onClose: () => void;
  onSave: () => void;
  palette: DebitCardsPalette;
  saving: boolean;
  visible: boolean;
};

export function DebitCardFormModal({
  input,
  onChange,
  onClose,
  onSave,
  palette,
  saving,
  visible,
}: DebitCardFormModalProps) {
  const isEdit = input.accountId !== undefined;
  const editBalance = useCopAmountEdit(input.balanceText);
  const editIncome = useCopAmountEdit(input.incomeAmountText);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.formSheet, { backgroundColor: palette.background, borderColor: palette.border }]}>
          <View style={styles.formHeader}>
            <Text style={[styles.formTitle, { color: palette.text }]}>
              {input.accountId ? 'Modificar tarjeta debito' : 'Agregar tarjeta debito'}
            </Text>
            <Pressable accessibilityLabel="Cerrar" accessibilityRole="button" onPress={onClose}>
              <Text style={[styles.formClose, { color: palette.muted }]}>x</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <FormField
              label="Nombre"
              onChangeText={name => onChange({ ...input, name })}
              palette={palette}
              placeholder="Ej: Debito principal"
              value={input.name}
            />
            <FormField
              label="Banco"
              onChangeText={bankName => onChange({ ...input, bankName })}
              palette={palette}
              placeholder="Ej: Bancolombia"
              value={input.bankName ?? ''}
            />
            {isEdit ? (
              <>
                <FormField
                  editable={false}
                  label="Saldo actual"
                  palette={palette}
                  placeholder="0"
                  value={formatStoredCopBalance(input.storedBalance ?? 0)}
                />
                <Text style={[styles.metricLabel, { color: palette.muted }]}>
                  El saldo no se edita aquí. Registra un movimiento para cambiarlo.
                </Text>
              </>
            ) : (
              <FormField
                keyboardType="numeric"
                label="Saldo actual"
                onChangeText={value => onChange({ ...input, balanceText: editBalance(value) })}
                palette={palette}
                placeholder="0"
                value={input.balanceText}
              />
            )}

            <Text style={[styles.formSectionTitle, { color: palette.text }]}>Ingreso programado</Text>
            <SegmentedOptions
              options={[
                { label: 'No', value: 'none' },
                { label: '15 dias', value: 'biweekly' },
                { label: 'Mensual', value: 'monthly' },
                { label: 'Dia fijo', value: 'specificDay' },
              ]}
              onSelect={value => onChange({ ...input, incomeFrequency: value as DebitCardIncomeFrequency })}
              palette={palette}
              selected={input.incomeFrequency}
            />
            {input.incomeFrequency !== 'none' ? (
              <>
                <SegmentedOptions
                  options={[
                    { label: 'Salario', value: 'salary' },
                    { label: 'Mesada', value: 'allowance' },
                    { label: 'Negocio', value: 'business' },
                    { label: 'Otro', value: 'other' },
                  ]}
                  onSelect={value => onChange({ ...input, incomeType: value as DebitCardIncomeType })}
                  palette={palette}
                  selected={input.incomeType}
                />
                <FormField
                  keyboardType="decimal-pad"
                  label="Monto esperado"
                  onChangeText={value => onChange({ ...input, incomeAmountText: editIncome(value) })}
                  palette={palette}
                  placeholder="0"
                  value={input.incomeAmountText}
                />
                {input.invalidStoredIncome && !input.incomeAmountText ? (
                  <Text accessibilityLiveRegion="polite" style={[styles.metricLabel, { color: palette.muted }]}>
                    {INVALID_STORED_INCOME_NOTICE}
                  </Text>
                ) : null}
                {input.incomeFrequency === 'specificDay' ? (
                  <FormField
                    keyboardType="number-pad"
                    label="Dia del mes"
                    onChangeText={value => onChange({ ...input, incomeDayOfMonth: clampDay(Number(value) || 1) })}
                    palette={palette}
                    placeholder="1"
                    value={String(input.incomeDayOfMonth ?? 1)}
                  />
                ) : null}
              </>
            ) : null}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: saving, disabled: saving }}
            disabled={saving}
            onPress={onSave}
            style={[styles.saveButton, { backgroundColor: palette.primary }]}>
            <Text style={[styles.saveButtonText, { color: palette.inverseText }]}>
              {saving ? 'Guardando...' : 'Guardar tarjeta'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function FormField({
  editable = true,
  keyboardType,
  label,
  onChangeText,
  palette,
  placeholder,
  value,
}: {
  editable?: boolean;
  keyboardType?: 'default' | 'number-pad' | 'decimal-pad' | 'numeric';
  label: string;
  onChangeText?: (value: string) => void;
  palette: DebitCardsPalette;
  placeholder: string;
  value: string;
}) {
  return (
    <View style={[styles.formField, { borderColor: palette.border }]}>
      <Text style={[styles.metricLabel, { color: palette.muted }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityState={{ disabled: !editable }}
        editable={editable}
        keyboardType={keyboardType ?? 'default'}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.muted}
        style={[styles.formInput, { color: palette.text }]}
        value={value}
      />
    </View>
  );
}

function SegmentedOptions({
  onSelect,
  options,
  palette,
  selected,
}: {
  onSelect: (value: string) => void;
  options: Array<{ label: string; value: string }>;
  palette: DebitCardsPalette;
  selected: string;
}) {
  return (
    <View style={styles.segmentedRow}>
      {options.map(option => (
        <Pressable
          accessibilityRole="button"
          key={option.value}
          onPress={() => onSelect(option.value)}
          style={[
            styles.segmentedButton,
            {
              backgroundColor: selected === option.value ? palette.primary : palette.card,
              borderColor: selected === option.value ? palette.primary : palette.border,
            },
          ]}>
          <Text
            adjustsFontSizeToFit
            numberOfLines={1}
            style={[
              styles.segmentedText,
              { color: selected === option.value ? palette.inverseText : palette.text },
            ]}>
            {option.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function clampDay(day: number): number {
  return Math.min(31, Math.max(1, day));
}
