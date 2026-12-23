import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { formatPercentageInput } from '../creditCardFormatters';
import { useCopAmountEdit } from '../../../../shared/hooks';
import type {
  CreditCardFormMode,
  CreditCardFormState,
  CreditCardsPalette,
} from '../creditCardUiTypes';
import {
  buildPreviewCardFromForm,
  CreditCardPreview,
  CREDIT_CARD_PREVIEW_DIMENSIONS,
} from './CreditCardPreview';

type CreditCardFormModalProps = {
  form: CreditCardFormState;
  mode: CreditCardFormMode;
  onChange: (form: CreditCardFormState) => void;
  onClose: () => void;
  onDelete: () => void;
  onSave: () => void;
  palette: CreditCardsPalette;
  saving: boolean;
  visible: boolean;
};

export function CreditCardFormModal({
  form,
  mode,
  onChange,
  onClose,
  onDelete,
  onSave,
  palette,
  saving,
  visible,
}: CreditCardFormModalProps) {
  const editLimit = useCopAmountEdit(form.creditLimit);
  const editFee = useCopAmountEdit(form.managementFee);
  const update = (key: keyof CreditCardFormState, value: string) => {
    onChange({
      ...form,
      [key]: value,
    });
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalKeyboard}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: palette.background, borderColor: palette.border }]}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleBlock}>
                <Text style={[styles.modalTitle, { color: palette.text }]}>
                  {mode === 'create' ? 'Gestionar Tarjeta' : 'Modificar Tarjeta'}
                </Text>
                <Text style={[styles.modalSubtitle, { color: palette.muted }]}>
                  Configura tu medio de pago localmente.
                </Text>
              </View>
              <Pressable accessibilityLabel="Cerrar" accessibilityRole="button" onPress={onClose} style={[styles.closeButton, { borderColor: palette.border }]}>
                <Text style={[styles.closeButtonText, { color: palette.muted }]}>x</Text>
              </Pressable>
            </View>

            <View style={[styles.formPreviewCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <CreditCardPreview
                card={buildPreviewCardFromForm(form)}
                isPrimary
                palette={palette}
                variant="form"
              />
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <View style={styles.formGrid}>
                <LiquidInput
                  label="Nombre de la Tarjeta"
                  onChangeText={value => update('name', value)}
                  palette={palette}
                  placeholder="Ej: Gastos Personales"
                  value={form.name}
                />
                <LiquidInput
                  label="Banco de la Tarjeta"
                  onChangeText={value => update('bankName', value)}
                  palette={palette}
                  placeholder="Selecciona Banco"
                  rightIcon="bank"
                  value={form.bankName}
                />
                <View style={styles.formTwoColumns}>
                  <LiquidInput
                    keyboardType="number-pad"
                    label="Ultimos 4 numeros"
                    maxLength={4}
                    onChangeText={value => update('lastFourDigits', value.replace(/\D/g, '').slice(0, 4))}
                    palette={palette}
                    placeholder="0000"
                    value={form.lastFourDigits}
                  />
                  <LiquidInput
                    keyboardType="decimal-pad"
                    label="Cupo Total"
                    onChangeText={value => update('creditLimit', editLimit(value))}
                    palette={palette}
                    placeholder="0"
                    prefix="$"
                    value={form.creditLimit}
                  />
                </View>
                <View style={styles.formTwoColumns}>
                  <LiquidInput
                    keyboardType="number-pad"
                    label="Fecha de Corte"
                    maxLength={2}
                    onChangeText={value => update('closingDay', value.replace(/\D/g, '').slice(0, 2))}
                    palette={palette}
                    placeholder="Dia"
                    rightIcon="cal"
                    value={form.closingDay}
                  />
                  <LiquidInput
                    keyboardType="number-pad"
                    label="Fecha de Pago"
                    maxLength={2}
                    onChangeText={value => update('paymentDay', value.replace(/\D/g, '').slice(0, 2))}
                    palette={palette}
                    placeholder="Dia"
                    rightIcon="pay"
                    value={form.paymentDay}
                  />
                </View>
                <View style={styles.formTwoColumns}>
                  <LiquidInput
                    keyboardType="decimal-pad"
                    label="Tasa E.A."
                    onChangeText={value => update('annualEffectiveInterestRate', formatPercentageInput(value))}
                    palette={palette}
                    placeholder="Ej: 34,40"
                    suffix="%"
                    value={form.annualEffectiveInterestRate}
                  />
                  <LiquidInput
                    keyboardType="decimal-pad"
                    label="Cuota de manejo"
                    onChangeText={value => update('managementFee', editFee(value))}
                    palette={palette}
                    placeholder="0"
                    prefix="$"
                    value={form.managementFee}
                  />
                </View>
                {storedAmountNotice(form) ? (
                  <Text accessibilityLiveRegion="polite" style={[styles.modalSubtitle, { color: palette.danger }]}>
                    {storedAmountNotice(form)}
                  </Text>
                ) : null}
              </View>
            </ScrollView>

            <View style={styles.formActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ busy: saving, disabled: saving }}
                disabled={saving}
                onPress={onSave}
                style={[styles.saveButton, { backgroundColor: palette.primary, opacity: saving ? 0.6 : 1 }]}>
                <Text style={[styles.actionIcon, { color: palette.inverseText }]}>[]</Text>
                <Text style={[styles.saveButtonText, { color: palette.inverseText }]}>
                  {saving ? 'Guardando...' : 'Guardar Tarjeta'}
                </Text>
              </Pressable>
              {mode === 'edit' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: saving }}
                  disabled={saving}
                  onPress={onDelete}
                  style={[styles.deleteButton, { backgroundColor: palette.dangerSoft, borderColor: palette.danger }]}>
                  <Text style={[styles.actionIcon, { color: palette.danger }]}>del</Text>
                  <Text style={[styles.deleteButtonText, { color: palette.danger }]}>Eliminar Tarjeta</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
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

function LiquidInput({
  keyboardType,
  label,
  maxLength,
  onChangeText,
  palette,
  placeholder,
  prefix,
  rightIcon,
  suffix,
  value,
}: {
  keyboardType?: 'default' | 'number-pad' | 'decimal-pad';
  label: string;
  maxLength?: number;
  onChangeText: (value: string) => void;
  palette: CreditCardsPalette;
  placeholder: string;
  prefix?: string;
  rightIcon?: string;
  suffix?: string;
  value: string;
}) {
  return (
    <View style={styles.inputGroup}>
      <Text style={[styles.inputLabel, { color: palette.primary }]}>{label}</Text>
      <View style={[styles.inputShell, { borderBottomColor: palette.border }]}>
        {prefix ? <Text style={[styles.inputPrefix, { color: palette.muted }]}>{prefix}</Text> : null}
        <TextInput
          accessibilityLabel={label}
          keyboardType={keyboardType}
          maxLength={maxLength}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={palette.muted}
          style={[styles.liquidInput, { color: palette.text }]}
          value={value}
        />
        {rightIcon ? <Text style={[styles.inputIcon, { color: palette.muted }]}>{rightIcon}</Text> : null}
        {suffix ? <Text style={[styles.inputSuffix, { color: palette.muted }]}>{suffix}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actionIcon: {
    fontSize: 14,
    fontWeight: '900',
    textTransform: 'uppercase',
  },
  closeButton: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  closeButtonText: {
    fontSize: 18,
    fontWeight: '900',
    lineHeight: 20,
  },
  deleteButton: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'center',
    minHeight: 58,
  },
  deleteButtonText: {
    fontSize: 18,
    fontWeight: '800',
  },
  formActions: {
    gap: 14,
    paddingTop: 8,
  },
  formGrid: {
    gap: 20,
    paddingBottom: 18,
  },
  formPreviewCard: {
    borderRadius: 22,
    borderWidth: 1,
    height: CREDIT_CARD_PREVIEW_DIMENSIONS.formHeight,
    justifyContent: 'space-between',
    marginBottom: 24,
    overflow: 'hidden',
    padding: 18,
  },
  formTwoColumns: {
    flexDirection: 'row',
    gap: 14,
  },
  inputGroup: {
    flex: 1,
    gap: 8,
  },
  inputIcon: {
    fontSize: 12,
    fontWeight: '900',
    paddingLeft: 8,
    textTransform: 'uppercase',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  inputPrefix: {
    fontSize: 18,
    fontWeight: '800',
    paddingRight: 8,
  },
  inputShell: {
    alignItems: 'center',
    borderBottomWidth: 2,
    flexDirection: 'row',
    minHeight: 52,
  },
  inputSuffix: {
    fontSize: 18,
    fontWeight: '800',
    paddingLeft: 8,
  },
  liquidInput: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
    minWidth: 0,
    paddingVertical: 10,
  },
  modalBackdrop: {
    backgroundColor: 'rgba(0,0,0,0.62)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalHandle: {
    alignSelf: 'center',
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderRadius: 3,
    height: 5,
    marginBottom: 18,
    width: 48,
  },
  modalHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  modalKeyboard: {
    flex: 1,
  },
  modalSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    maxHeight: '94%',
    padding: 20,
  },
  modalSubtitle: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
    marginTop: 6,
  },
  modalTitle: {
    fontSize: 28,
    fontWeight: '900',
    lineHeight: 34,
  },
  modalTitleBlock: {
    flex: 1,
    paddingRight: 12,
  },
  saveButton: {
    alignItems: 'center',
    borderRadius: 18,
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'center',
    minHeight: 58,
  },
  saveButtonText: {
    fontSize: 18,
    fontWeight: '800',
  },
});
