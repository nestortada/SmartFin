import React from 'react';

import { BottomSheet, Button, MoneyField, TextField } from '../../../../shared/components';
import type { ColorScheme } from '../../../../shared/theme';
import { formatPercentageInput } from '../creditCardFormatters';
import type { CreditCardFormMode, CreditCardFormState } from '../creditCardUiTypes';

type CreditCardFormModalProps = {
  colorScheme: ColorScheme;
  form: CreditCardFormState;
  mode: CreditCardFormMode;
  onChange: (form: CreditCardFormState) => void;
  onClose: () => void;
  onDelete: () => void;
  onSave: () => void;
  saving: boolean;
  visible: boolean;
};

export function CreditCardFormModal({
  colorScheme,
  form,
  mode,
  onChange,
  onClose,
  onDelete,
  onSave,
  saving,
  visible,
}: CreditCardFormModalProps) {
  const update = (key: keyof CreditCardFormState, value: string) => onChange({ ...form, [key]: value });
  const digits = (key: keyof CreditCardFormState, length: number) => (value: string) =>
    update(key, value.replace(/\D/g, '').slice(0, length));
  const notice = storedAmountNotice(form);
  const feeNotice = notice === STORED_AMOUNT_NOTICES.fee;
  const field = { colorScheme, disabled: saving };

  return (
    <BottomSheet
      busy={saving}
      colorScheme={colorScheme}
      // `disabled` and not `busy`: deleting also sets `saving`, and only the button that was pressed shows progress.
      footer={<Button disabled={saving} colorScheme={colorScheme} label="Guardar tarjeta" onPress={onSave} />}
      onClose={onClose}
      title={mode === 'create' ? 'Nueva tarjeta de crédito' : 'Editar tarjeta de crédito'}
      visible={visible}>
      <TextField
        {...field}
        label="Nombre de la Tarjeta"
        onChangeText={value => update('name', value)}
        placeholder="Ej: Gastos personales"
        value={form.name}
      />
      <TextField
        {...field}
        label="Banco"
        onChangeText={value => update('bankName', value)}
        placeholder="Ej: Banco de Bogotá"
        value={form.bankName}
      />
      <TextField
        {...field}
        keyboardType="number-pad"
        label="Últimos 4 números"
        maxLength={4}
        onChangeText={digits('lastFourDigits', 4)}
        placeholder="0000"
        value={form.lastFourDigits}
      />
      <MoneyField
        {...field}
        error={feeNotice ? undefined : notice}
        label="Cupo Total"
        onChangeText={value => update('creditLimit', value)}
        value={form.creditLimit}
      />
      <MoneyField
        {...field}
        error={feeNotice ? notice : undefined}
        label="Cuota de manejo"
        onChangeText={value => update('managementFee', value)}
        value={form.managementFee}
      />
      <TextField
        {...field}
        hint="Un día del 1 al 31."
        keyboardType="number-pad"
        label="Día de corte"
        maxLength={2}
        onChangeText={digits('closingDay', 2)}
        placeholder="Día"
        value={form.closingDay}
      />
      <TextField
        {...field}
        hint="Un día del 1 al 31."
        keyboardType="number-pad"
        label="Día de pago"
        maxLength={2}
        onChangeText={digits('paymentDay', 2)}
        placeholder="Día"
        value={form.paymentDay}
      />
      <TextField
        {...field}
        hint="Porcentaje efectivo anual, con dos decimales como máximo."
        keyboardType="decimal-pad"
        label="Tasa E.A."
        onChangeText={value => update('annualEffectiveInterestRate', formatPercentageInput(value))}
        placeholder="Ej: 34,40"
        value={form.annualEffectiveInterestRate}
      />
      {mode === 'edit' ? (
        <Button colorScheme={colorScheme} disabled={saving} icon="delete" label="Eliminar tarjeta" onPress={onDelete} variant="text" />
      ) : null}
    </BottomSheet>
  );
}

/** F3 and F1 (precision b): stored amounts that cannot be shown exactly are asked for again, never rounded. */
export const STORED_AMOUNT_NOTICES = {
  both: 'El cupo y la cuota de manejo guardados no son válidos (cupo 0 o más de dos decimales). Escríbelos de nuevo; para quitar la cuota, escribe 0.',
  fee: 'La cuota de manejo guardada tiene más de dos decimales. Escríbela de nuevo; para quitarla, escribe 0.',
  limit: 'El cupo guardado no es válido (0 o más de dos decimales). Escribe un cupo mayor que cero.',
} as const;

function storedAmountNotice(form: CreditCardFormState): string | undefined {
  const limit = form.invalidStoredLimit && !form.creditLimit.trim();
  const fee = form.invalidStoredManagementFee && !form.managementFee.trim();
  if (limit && fee) return STORED_AMOUNT_NOTICES.both;
  if (limit) return STORED_AMOUNT_NOTICES.limit;
  if (fee) return STORED_AMOUNT_NOTICES.fee;
  return undefined;
}
