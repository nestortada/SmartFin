import React from 'react';
import { StyleSheet, View } from 'react-native';

import { BottomSheet, Button, ChoiceChip, MoneyField, Text, TextField } from '../../../../shared/components';
import { colors, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { formatStoredCopBalance } from '../../../../shared/utils/copAmountInput';
import type { DebitCardIncomeFrequency, DebitCardIncomeType } from '../../useCases';
import type { DebitCardFormState } from '../debitCardForm';

/** F1 (precision a): shown while the stored income (0 or more than two decimals) has not been typed again. */
export const INVALID_STORED_INCOME_NOTICE =
  'El monto guardado no es válido (0 o más de dos decimales). Escribe el monto esperado.';

const FREQUENCIES: { id: DebitCardIncomeFrequency; label: string }[] = [
  { id: 'none', label: 'No' },
  { id: 'biweekly', label: '15 días' },
  { id: 'monthly', label: 'Mensual' },
  { id: 'specificDay', label: 'Día fijo' },
];

const INCOME_TYPES: { id: DebitCardIncomeType; label: string }[] = [
  { id: 'salary', label: 'Salario' },
  { id: 'allowance', label: 'Mesada' },
  { id: 'business', label: 'Negocio' },
  { id: 'other', label: 'Otro' },
];

type DebitCardFormModalProps = {
  colorScheme: ColorScheme;
  input: DebitCardFormState;
  onChange: (input: DebitCardFormState) => void;
  onClose: () => void;
  onSave: () => void | Promise<void>;
  saving: boolean;
  visible: boolean;
};

export function DebitCardFormModal({ colorScheme, input, onChange, onClose, onSave, saving, visible }: DebitCardFormModalProps) {
  const isEdit = input.accountId !== undefined;
  const update = (changes: Partial<DebitCardFormState>) => onChange({ ...input, ...changes });
  const field = { colorScheme, disabled: saving };
  return (
    <BottomSheet
      busy={saving}
      colorScheme={colorScheme}
      footer={<Button busy={saving} colorScheme={colorScheme} label="Guardar cuenta" onPress={onSave} />}
      onClose={onClose}
      title={isEdit ? 'Editar cuenta' : 'Nueva cuenta'}
      visible={visible}>
      <TextField {...field} label="Nombre" onChangeText={name => update({ name })} placeholder="Ej: Cuenta de nómina" value={input.name} />
      <TextField {...field} label="Banco" onChangeText={bankName => update({ bankName })} placeholder="Ej: Bancolombia" value={input.bankName} />
      {isEdit ? (
        <TextField
          colorScheme={colorScheme}
          disabled
          hint="El saldo no se edita aquí. Registra un movimiento para cambiarlo."
          label="Saldo actual"
          value={formatStoredCopBalance(input.storedBalance ?? 0)}
        />
      ) : (
        <MoneyField
          {...field}
          allowNegative
          label="Saldo actual"
          onChangeText={balanceText => update({ balanceText })}
          value={input.balanceText}
        />
      )}
      <Choices
        {...field}
        label="Ingreso programado"
        onSelect={incomeFrequency => update({ incomeFrequency })}
        options={FREQUENCIES}
        selected={input.incomeFrequency}
      />
      {input.incomeFrequency !== 'none' ? (
        <>
          <Choices
            {...field}
            label="Tipo de ingreso"
            onSelect={incomeType => update({ incomeType })}
            options={INCOME_TYPES}
            selected={input.incomeType}
          />
          <MoneyField
            {...field}
            error={input.invalidStoredIncome && !input.incomeAmountText ? INVALID_STORED_INCOME_NOTICE : undefined}
            label="Monto esperado"
            onChangeText={incomeAmountText => update({ incomeAmountText })}
            value={input.incomeAmountText}
          />
          {input.incomeFrequency === 'specificDay' ? (
            <TextField
              {...field}
              hint="Un día del 1 al 31."
              keyboardType="number-pad"
              label="Día del mes"
              onChangeText={value => update({ incomeDayOfMonth: clampDay(Number(value) || 1) })}
              selectTextOnFocus
              value={String(input.incomeDayOfMonth ?? 1)}
            />
          ) : null}
        </>
      ) : null}
    </BottomSheet>
  );
}

function Choices<T extends string>({ colorScheme, disabled, label, onSelect, options, selected }: {
  colorScheme: ColorScheme;
  disabled: boolean;
  label: string;
  onSelect: (id: T) => void;
  options: { id: T; label: string }[];
  selected: T;
}) {
  return (
    <View style={styles.choices}>
      <Text style={[typography.labelLarge, { color: colors[colorScheme].onSurfaceVariant }]}>{label}</Text>
      <View style={styles.chips}>
        {options.map(option => (
          <ChoiceChip
            colorScheme={colorScheme}
            disabled={disabled}
            key={option.id}
            label={option.label}
            onPress={() => onSelect(option.id)}
            selected={option.id === selected}
          />
        ))}
      </View>
    </View>
  );
}

function clampDay(day: number): number {
  return Math.min(31, Math.max(1, day));
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choices: { gap: spacing.xs },
});
