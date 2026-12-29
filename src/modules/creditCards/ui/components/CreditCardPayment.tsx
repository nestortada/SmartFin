import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { minTouchTarget } from '../../../../shared/theme';
import { formatCurrency } from '../../../../shared/utils/formatCurrency';
import type { Account } from '../../../accounts';
import type { CreditCardSummary } from '../../types';
import type { CreditCardsPalette } from '../creditCardUiTypes';

export function CreditCardPaymentAction({
  card,
  onPress,
  palette,
  saving,
}: {
  card: CreditCardSummary;
  onPress: () => void;
  palette: CreditCardsPalette;
  saving: boolean;
}) {
  const disabled = saving || card.usedCredit <= 0;

  return (
    <View style={[styles.paymentActionCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
      <View>
        <Text style={[styles.overline, { color: palette.muted }]}>Pago de tarjeta</Text>
        <Text style={[styles.paymentActionBody, { color: palette.text }]}>
          Saldo pendiente: {formatCurrency(card.usedCredit, card.account.currency)}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={disabled}
        onPress={onPress}
        style={[
          styles.paymentActionButton,
          {
            backgroundColor: disabled ? palette.cardStrong : palette.primary,
            opacity: disabled ? 0.62 : 1,
          },
        ]}>
        <Text style={[styles.paymentActionButtonText, { color: disabled ? palette.muted : palette.inverseText }]}>
          Pago de tarjeta de credito
        </Text>
      </Pressable>
    </View>
  );
}

export function CreditCardPaymentModal({
  accounts,
  amount,
  card,
  date,
  fullDebtSelected,
  onAmountChange,
  onClose,
  onDateChange,
  onSave,
  onSelectAccount,
  onSelectFullDebt,
  palette,
  saving,
  selectedAccountId,
  visible,
}: {
  accounts: Account[];
  amount: string;
  card?: CreditCardSummary;
  date: string;
  fullDebtSelected: boolean;
  onAmountChange: (value: string) => void;
  onClose: () => void;
  onDateChange: (value: string) => void;
  onSave: () => void;
  onSelectAccount: (accountId: string) => void;
  onSelectFullDebt: () => void;
  palette: CreditCardsPalette;
  saving: boolean;
  selectedAccountId?: string;
  visible: boolean;
}) {
  if (!card) {
    return null;
  }

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <View style={styles.paymentModalBackdrop}>
        <View style={[styles.paymentModalSheet, { backgroundColor: palette.background, borderColor: palette.border }]}>
          <ScrollView
            contentContainerStyle={styles.paymentModalContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <View style={styles.paymentModalHeader}>
              <View style={styles.paymentModalTitleBlock}>
                <Text style={[styles.paymentModalTitle, { color: palette.text }]}>Pago de tarjeta</Text>
                <Text style={[styles.paymentModalSubtitle, { color: palette.muted }]}>
                  Registra el pago sin sumarlo como gasto del mes.
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Cerrar"
                accessibilityRole="button"
                onPress={onClose}
                style={[styles.closeButton, { borderColor: palette.border }]}>
                <Text style={[styles.closeButtonText, { color: palette.muted }]}>x</Text>
              </Pressable>
            </View>

            <View style={[styles.paymentSummaryCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Text style={[styles.overline, { color: palette.muted }]}>Tarjeta</Text>
              <Text style={[styles.paymentSummaryTitle, { color: palette.text }]}>{card.account.name}</Text>
              <Text style={[styles.paymentSummaryBody, { color: palette.muted }]}>
                Deuda actual: {formatCurrency(card.usedCredit, card.account.currency)}
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: fullDebtSelected }}
              disabled={saving}
              onPress={onSelectFullDebt}
              style={[
                styles.paymentAccountOption,
                {
                  backgroundColor: fullDebtSelected ? palette.cardStrong : palette.card,
                  borderColor: fullDebtSelected ? palette.primary : palette.border,
                },
              ]}>
              <View style={styles.paymentAccountText}>
                <Text style={[styles.paymentAccountName, { color: palette.text }]}>
                  Pagar deuda total: {formatCurrency(card.usedCredit, card.account.currency)}
                </Text>
                <Text style={[styles.paymentAccountBalance, { color: palette.muted }]}>
                  {fullDebtSelected
                    ? 'Se pagará exactamente la deuda actual, incluidos los centavos.'
                    : 'Liquida la deuda completa con centavos exactos.'}
                </Text>
              </View>
              <View
                style={[
                  styles.paymentAccountRadio,
                  { borderColor: fullDebtSelected ? palette.primary : palette.muted },
                  fullDebtSelected ? { backgroundColor: palette.primary } : null,
                ]}
              />
            </Pressable>

            <View style={styles.paymentInputGroup}>
              <Text style={[styles.inputLabel, { color: palette.primary }]}>Monto del pago</Text>
              <View style={[styles.paymentInputShell, { borderColor: palette.border }]}>
                <Text style={[styles.inputPrefix, { color: palette.muted }]}>$</Text>
                <TextInput
                  accessibilityLabel="Monto del pago"
                  keyboardType="decimal-pad"
                  onChangeText={onAmountChange}
                  placeholder="0"
                  placeholderTextColor={palette.muted}
                  style={[styles.paymentInput, { color: palette.text }]}
                  value={amount}
                />
              </View>
            </View>

            <View style={styles.paymentInputGroup}>
              <Text style={[styles.inputLabel, { color: palette.primary }]}>Fecha del pago</Text>
              <View style={[styles.paymentInputShell, { borderColor: palette.border }]}>
                <TextInput
                  accessibilityHint="Hoy o un día anterior, con el formato año, mes y día"
                  accessibilityLabel="Fecha del pago"
                  onChangeText={onDateChange}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={palette.muted}
                  style={[styles.paymentInput, { color: palette.text }]}
                  value={date}
                />
              </View>
              <Text style={[styles.paymentAccountBalance, { color: palette.muted }]}>
                Hoy o un día anterior (YYYY-MM-DD).
              </Text>
            </View>

            <View style={styles.paymentAccountsBlock}>
              <Text style={[styles.inputLabel, { color: palette.primary }]}>Cuenta origen</Text>
              {accounts.map(account => {
                const active = account.id === selectedAccountId;

                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    key={account.id}
                    onPress={() => onSelectAccount(account.id)}
                    style={[
                      styles.paymentAccountOption,
                      {
                        backgroundColor: active ? palette.cardStrong : palette.card,
                        borderColor: active ? palette.primary : palette.border,
                      },
                    ]}>
                    <View style={styles.paymentAccountText}>
                      <Text style={[styles.paymentAccountName, { color: palette.text }]}>{account.name}</Text>
                      <Text style={[styles.paymentAccountBalance, { color: palette.muted }]}>
                        {account.institutionName ? `${account.institutionName} · ` : ''}
                        {formatCurrency(account.balance.amount, account.currency)}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.paymentAccountRadio,
                        { borderColor: active ? palette.primary : palette.muted },
                        active ? { backgroundColor: palette.primary } : null,
                      ]}
                    />
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={onSave}
            style={[styles.paymentSaveButton, { backgroundColor: palette.primary, opacity: saving ? 0.6 : 1 }]}>
            <Text style={[styles.paymentSaveButtonText, { color: palette.inverseText }]}>
              {saving ? 'Registrando...' : 'Registrar pago'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  closeButton: {
    alignItems: 'center',
    borderRadius: minTouchTarget / 2,
    borderWidth: 1,
    height: minTouchTarget,
    justifyContent: 'center',
    width: minTouchTarget,
  },
  closeButtonText: {
    fontSize: 18,
    fontWeight: '900',
    lineHeight: 20,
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
  overline: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  paymentAccountBalance: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
  paymentAccountName: {
    fontSize: 15,
    fontWeight: '900',
  },
  paymentAccountOption: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    padding: 14,
  },
  paymentAccountRadio: {
    borderRadius: 8,
    borderWidth: 2,
    height: 16,
    width: 16,
  },
  paymentAccountText: {
    flex: 1,
    minWidth: 0,
  },
  paymentAccountsBlock: {
    gap: 10,
  },
  paymentActionBody: {
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 21,
    marginTop: 4,
  },
  paymentActionButton: {
    alignItems: 'center',
    borderRadius: 16,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  paymentActionButtonText: {
    fontSize: 14,
    fontWeight: '900',
    textAlign: 'center',
  },
  // Stacked: next to the button, the text was left without width with a large font.
  paymentActionCard: {
    borderRadius: 20,
    borderWidth: 1,
    gap: 14,
    padding: 16,
  },
  paymentInput: {
    flex: 1,
    fontSize: 20,
    fontWeight: '900',
    minWidth: 0,
    paddingVertical: 10,
  },
  paymentInputGroup: {
    gap: 8,
  },
  paymentInputShell: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 54,
    paddingHorizontal: 14,
  },
  paymentModalBackdrop: {
    backgroundColor: 'rgba(0,0,0,0.62)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  paymentModalContent: {
    gap: 18,
  },
  paymentModalHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  paymentModalSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    gap: 18,
    maxHeight: '90%',
    padding: 20,
  },
  paymentModalSubtitle: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    marginTop: 4,
  },
  paymentModalTitle: {
    fontSize: 24,
    fontWeight: '900',
    lineHeight: 30,
  },
  paymentModalTitleBlock: {
    flex: 1,
    paddingRight: 12,
  },
  paymentSaveButton: {
    alignItems: 'center',
    borderRadius: 18,
    justifyContent: 'center',
    minHeight: 56,
  },
  paymentSaveButtonText: {
    fontSize: 18,
    fontWeight: '900',
  },
  paymentSummaryBody: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 4,
  },
  paymentSummaryCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
  },
  paymentSummaryTitle: {
    fontSize: 18,
    fontWeight: '900',
    marginTop: 4,
  },
});
