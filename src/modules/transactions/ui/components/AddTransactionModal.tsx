import React, { useMemo } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { Account } from '../../../accounts';
import { isSelectableDebitAccount, isSystemAccount } from '../../../accounts/useCases/systemAccounts';
import type { Category } from '../../../categories';
import { findCreditCardByName } from '../../../creditCards/useCases';
import type { Transaction, TransactionType } from '../../types';
import { categoryFitsMovement } from '../../useCases';
import { BottomSheet, Button, MoneyField, SegmentedControl } from '../../../../shared/components';
import { spacing } from '../../../../shared/theme';
import { formatCopAmountInput, parseCopAmountDraft } from '../../../../shared/utils/copAmountInput';
import { MovementAccountPicker } from './MovementAccountPicker';
import { MovementCategoryPicker } from './MovementCategoryPicker';
import { MovementInstallments } from './MovementInstallments';
import { MovementTextField } from './MovementTextField';

const MOVEMENT_TYPES = [
  { id: 'expense', label: 'Gasto' },
  { id: 'income', label: 'Ingreso' },
  { id: 'internalTransfer', label: 'Transferir' },
] as const;

type ThemeColors = {
  background: string;
  border: string;
  card: string;
  danger: string;
  glassBorder: string;
  muted: string;
  primary: string;
  tertiary: string;
  text: string;
};

type AddTransactionModalProps = {
  visible: boolean;
  onClose: () => void;
  isDark: boolean;
  themeColors: ThemeColors;
  categories: Category[];
  /** Categories in sight without opening «Más»; undefined until the last ones used are read. */
  quickCategoryIds?: string[];
  accounts: Account[];
  newAmount: string;
  setNewAmount: (val: string) => void;
  newMerchant: string;
  setNewMerchant: (val: string) => void;
  newType: TransactionType;
  setNewType: (val: TransactionType) => void;
  newCategory: string;
  setNewCategory: (val: string) => void;
  newAccount: string;
  setNewAccount: (val: string) => void;
  newTargetAccount: string;
  setNewTargetAccount: (val: string) => void;
  transferTaxCharged: boolean;
  setTransferTaxCharged: (val: boolean) => void;
  newCreditCardHint: string;
  setNewCreditCardHint: (val: string) => void;
  newNotes: string;
  newDate: string;
  setNewDate: (value: string) => void;
  newTime: string;
  setNewTime: (value: string) => void;
  hasTime: boolean;
  setHasTime: (value: boolean) => void;
  setNewNotes: (val: string) => void;
  newOperationType: 'Débito' | 'Crédito';
  setNewOperationType: (val: 'Débito' | 'Crédito') => void;
  creditInstallmentCount: string;
  setCreditInstallmentCount: (val: string) => void;
  hasInterestFreeInstallments: boolean;
  setHasInterestFreeInstallments: (val: boolean) => void;
  interestFreeInstallmentCount: string;
  setInterestFreeInstallmentCount: (val: string) => void;
  opTypePickerVisible: boolean;
  setOpTypePickerVisible: (val: boolean) => void;
  onCreateCategory: (name: string, type: 'income' | 'expense') => Promise<Category | null>;
  onCreateAccount: (name: string, type: 'bankAccount' | 'creditCard') => Promise<Account | null>;
  onCreateCreditCard: () => void;
  mode?: 'create' | 'edit';
  editingDirection?: Transaction['direction'];
  /** Name written in the edited purchase while it waits on «Tarjeta por clasificar». */
  pendingCardName?: string;
  /** The edited purchase is on a closed card: the save only takes it to a card or account of the list. */
  onClosedCard?: boolean;
  /** Its promise keeps «Guardar» blocked until the save ends. */
  onSave: () => void | Promise<void>;
};

export function AddTransactionModal({
  visible,
  onClose,
  isDark,
  themeColors,
  categories,
  quickCategoryIds = [],
  accounts,
  newAmount,
  setNewAmount,
  newMerchant,
  setNewMerchant,
  newType,
  setNewType,
  newCategory,
  setNewCategory,
  newAccount,
  setNewAccount,
  newTargetAccount,
  setNewTargetAccount,
  transferTaxCharged,
  setTransferTaxCharged,
  newCreditCardHint,
  setNewCreditCardHint,
  newNotes,
  newDate,
  setNewDate,
  newTime,
  setNewTime,
  hasTime,
  setHasTime,
  setNewNotes,
  newOperationType,
  setNewOperationType,
  creditInstallmentCount,
  setCreditInstallmentCount,
  hasInterestFreeInstallments,
  setHasInterestFreeInstallments,
  interestFreeInstallmentCount,
  setInterestFreeInstallmentCount,
  onCreateCategory,
  onCreateAccount,
  onCreateCreditCard,
  mode = 'create',
  editingDirection,
  pendingCardName,
  onClosedCard = false,
  onSave,
}: AddTransactionModalProps) {
  const colorScheme = isDark ? 'dark' : 'light';
  const isIncome = newType === 'income' || (newType === 'refund' && editingDirection === 'inflow');
  const isTransfer = newType === 'internalTransfer';
  const isCardPayment = newType === 'creditCardPayment';
  const movementName = newType === 'refund' ? (isIncome ? 'reembolso' : 'devolución')
    : isCardPayment ? 'pago de tarjeta' : isTransfer ? 'transferencia' : isIncome ? 'ingreso' : 'gasto';
  const title = `${mode === 'edit' ? 'Modificar' : 'Agregar'} ${movementName}`;
  const selectedCategory = categories.find(category => category.id === newCategory);
  const isCreditPayment = !isCardPayment && !isIncome && !isTransfer && isCreditOperation(newOperationType);
  const visibleCategories = useMemo(
    () => categories.filter(category => categoryFitsMovement(category, isIncome ? 'income' : 'expense')),
    [categories, isIncome],
  );
  // Only an expense adds debt to a card: a refund moved to one would raise the balance and no debt.
  const offersCards = newType === 'expense';
  const visibleAccounts = useMemo(() => {
    const active = accounts.filter(account => account.status === 'active');
    return [...active.filter(isSelectableDebitAccount),
      ...(offersCards ? active.filter(account => account.type === 'creditCard') : [])];
  }, [accounts, offersCards]);
  const targetAccounts = useMemo(
    () =>
      accounts
        .filter(account => account.status === 'active')
        .filter(isSelectableDebitAccount)
        .filter(account => account.id !== newAccount),
    [accounts, newAccount],
  );
  const selectedAccount = accounts.find(account => account.id === newAccount);
  const selectedTargetAccount = targetAccounts.find(account => account.id === newTargetAccount);
  // What the save does with a credit purchase that has no card: the only one with the written name, or «Tarjeta por
  // clasificar», where an edit that keeps the name leaves the purchase even if a card has it.
  const staysPending = pendingCardName !== undefined && newCreditCardHint.trim() === pendingCardName.trim()
    && (!selectedAccount || isSystemAccount(selectedAccount));
  const otherCard = isCreditPayment && selectedAccount?.type !== 'creditCard'
    ? { name: newCreditCardHint, match: staysPending ? undefined : findCreditCardByName(accounts, newCreditCardHint) } : undefined;

  const clearInstallments = () => {
    setCreditInstallmentCount('1');
    setHasInterestFreeInstallments(false);
    setInterestFreeInstallmentCount('');
  };

  const selectType = (type: TransactionType) => {
    // Only an expense can be credit.
    if (type !== 'expense') {
      setNewOperationType('Débito');
      clearInstallments();
    }
    setNewCategory('');
    setNewAccount('');
    setNewTargetAccount('');
    setNewCreditCardHint('');
    // Last: with the type, the screen forgets what was chosen for the previous one and proposes again.
    setNewType(type);
  };

  const createCategory = async (name: string) => {
    const category = await onCreateCategory(name, isIncome ? 'income' : 'expense');
    if (category) setNewCategory(category.id);
    return category !== null;
  };

  /** Account and kind of operation change together: the account decides whether it is credit. */
  const selectAccount = (account: Account) => {
    const isCard = account.type === 'creditCard';
    setNewAccount(account.id);
    // The marked one is confirmed: what was saved with it (kind of operation, card name, installments) stays.
    if (account.id === newAccount && !otherCard) return;
    setNewOperationType(isCard ? 'Crédito' : 'Débito');
    setNewCreditCardHint(isCard ? account.name : '');
    if (!isCard) clearInstallments();
  };

  const writeOtherCard = (name: string) => {
    // The card chosen before no longer pays.
    setNewAccount('');
    setNewOperationType('Crédito');
    setNewCreditCardHint(name);
  };

  const createBank = async (name: string) => {
    const account = await onCreateAccount(name, 'bankAccount');
    if (account) selectAccount(account);
    return account !== null;
  };

  return (
    <BottomSheet
      colorScheme={colorScheme}
      footer={
        <Button
          colorScheme={colorScheme}
          label={mode === 'edit' ? 'Guardar cambios' : `Guardar ${movementName}`}
          onPress={onSave}
        />
      }
      onClose={onClose}
      title={title}
      visible={visible}>
      {/* The type already marked does not answer, so a refund keeps its type, account and category. */}
      {!isCardPayment ? (
        <SegmentedControl
          colorScheme={colorScheme}
          onSelect={selectType}
          options={MOVEMENT_TYPES}
          selected={isTransfer ? 'internalTransfer' : isIncome ? 'income' : 'expense'}
        />
      ) : null}

      <MoneyField
        colorScheme={colorScheme}
        label="Importe en pesos"
        onChangeText={setNewAmount}
        value={formatCopAmountInput(newAmount)}
      />

      <MovementTextField
        colorScheme={colorScheme}
        label="Descripción"
        onChangeText={setNewMerchant}
        placeholder={isIncome ? 'Ej: Pago de consultoria' : 'Ej: Cena con amigos'}
        value={newMerchant}
      />

      {!isTransfer ? (
        <MovementCategoryPicker
          key={`category-${newType}`}
          categories={visibleCategories}
          colorScheme={colorScheme}
          onCreate={createCategory}
          onSelect={setNewCategory}
          quickIds={quickCategoryIds}
          selected={selectedCategory}
        />
      ) : null}

      <MovementAccountPicker
        key={`account-${newType}`}
        accounts={visibleAccounts}
        colorScheme={colorScheme}
        label={isIncome ? 'Cuenta de destino' : isTransfer || isCardPayment ? 'Cuenta de origen' : 'Pagas con'}
        onCreateBank={createBank}
        onCreateCreditCard={offersCards ? onCreateCreditCard : undefined}
        onOtherCard={offersCards && !onClosedCard ? writeOtherCard : undefined}
        onSelect={selectAccount}
        otherCard={otherCard}
        selected={selectedAccount}
      />

      {isCreditPayment ? (
        <MovementInstallments
          colorScheme={colorScheme}
          count={creditInstallmentCount}
          hasInterestFree={hasInterestFreeInstallments}
          interestFreeCount={interestFreeInstallmentCount}
          setCount={setCreditInstallmentCount}
          setHasInterestFree={setHasInterestFreeInstallments}
          setInterestFreeCount={setInterestFreeInstallmentCount}
        />
      ) : null}

      {isTransfer ? (
        <>
          <Pressable
            onPress={() => setTransferTaxCharged(!transferTaxCharged)}
            style={[styles.taxPrompt, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <View style={styles.fieldContent}>
              <Text style={[styles.fieldLabel, { color: themeColors.muted }]}>Cobro 4x1000</Text>
              <Text style={[styles.fieldSubtitle, { color: themeColors.text }]}>
                {transferTaxCharged ? 'Si, descontar 0,4% adicional' : 'No se cobro en esta transferencia'}
              </Text>
            </View>
            <View
              style={[
                styles.switchPill,
                { backgroundColor: transferTaxCharged ? themeColors.primary : themeColors.border },
              ]}>
              <View
                style={[
                  styles.switchKnob,
                  { backgroundColor: transferTaxCharged ? themeColors.background : themeColors.muted },
                  transferTaxCharged && styles.switchKnobOn,
                ]}
              />
            </View>
          </Pressable>
          <PickerField
            icon="TD"
            label="Cuenta de destino"
            onPress={() => undefined}
            palette={themeColors}
            subtitle={selectedTargetAccount?.institutionName ?? 'Tarjeta debito'}
            title={selectedTargetAccount?.name ?? 'Selecciona destino'}
          />
          <PickerPanel palette={themeColors}>
            {targetAccounts.map(account => (
              <PickerOption
                key={account.id}
                active={account.id === newTargetAccount}
                label={account.name}
                onPress={() => setNewTargetAccount(account.id)}
                palette={themeColors}
                subtitle={account.institutionName}
              />
            ))}
          </PickerPanel>
        </>
      ) : null}

      <MovementTextField
        colorScheme={colorScheme}
        label="Fecha"
        onChangeText={setNewDate}
        placeholder="YYYY-MM-DD"
        value={newDate}
      />
      <Pressable accessibilityRole="switch" accessibilityLabel="Agregar hora"
        accessibilityState={{ checked: hasTime }} onPress={() => setHasTime(!hasTime)}
        style={[styles.receiptButton, { borderColor: themeColors.border }]}>
        <Text style={[styles.receiptText, { color: themeColors.text }]}>{hasTime ? 'Quitar hora' : 'Agregar hora (opcional)'}</Text>
      </Pressable>
      {hasTime ? <MovementTextField colorScheme={colorScheme} label="Hora en Colombia" onChangeText={setNewTime}
        placeholder="HH:mm (24 horas)" value={newTime} /> : null}

      <MovementTextField
        colorScheme={colorScheme}
        label="Nota (Opcional)"
        onChangeText={setNewNotes}
        placeholder={isIncome ? 'Anade un comentario...' : 'Ej: Almuerzo de trabajo'}
        value={newNotes}
      />

      {!isIncome && !isTransfer && !isCardPayment ? (
        <Pressable style={[styles.receiptButton, { borderColor: themeColors.border }]}>
          <Text style={[styles.receiptText, { color: themeColors.muted }]}>Adjuntar Recibo</Text>
        </Pressable>
      ) : (
        <View style={styles.suggestionRow}>
          {['Venta', 'Intereses', 'Regalo'].map(label => (
            <Pressable
              key={label}
              onPress={() => setNewMerchant(label)}
              style={[styles.suggestionChip, { backgroundColor: label === 'Venta' ? 'rgba(0, 228, 117, 0.12)' : themeColors.card }]}>
              <Text style={[styles.suggestionText, { color: label === 'Venta' ? themeColors.text : themeColors.muted }]}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </BottomSheet>
  );
}

function PickerField({
  icon,
  label,
  onPress,
  palette,
  rightIcon = '›',
  subtitle,
  title,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  palette: ThemeColors;
  rightIcon?: string;
  subtitle?: string;
  title: string;
}) {
  return (
    <Pressable onPress={onPress}>
      <GlassCard palette={palette}>
        <View style={styles.pickerRow}>
          <View style={[styles.rowHeader, styles.fieldContent]}>
            <IconBubble label={icon} palette={palette} />
            <View style={styles.fieldContent}>
              <Text style={[styles.fieldLabel, { color: palette.muted }]}>{label}</Text>
              <Text style={[styles.fieldValue, { color: palette.text }]}>{title}</Text>
              {subtitle ? <Text style={[styles.fieldSubtitle, { color: palette.muted }]}>{subtitle}</Text> : null}
            </View>
          </View>
          <Text style={[styles.pickerArrow, { color: palette.muted }]}>{rightIcon}</Text>
        </View>
      </GlassCard>
    </Pressable>
  );
}

function GlassCard({
  children,
  palette,
}: {
  children: React.ReactNode;
  palette: ThemeColors;
}) {
  return (
    <View style={[styles.glassCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
      {children}
    </View>
  );
}

function IconBubble({ label, palette }: { label: string; palette: ThemeColors }) {
  return (
    <View style={[styles.iconBubble, { backgroundColor: 'rgba(187, 195, 255, 0.12)' }]}>
      <Text style={[styles.iconBubbleText, { color: palette.primary }]}>{label}</Text>
    </View>
  );
}

function PickerPanel({
  children,
  palette,
}: {
  children: React.ReactNode;
  palette: ThemeColors;
}) {
  return (
    <View style={[styles.pickerPanel, { backgroundColor: palette.card, borderColor: palette.border }]}>
      {children}
    </View>
  );
}

function PickerOption({
  active,
  label,
  onPress,
  palette,
  subtitle,
  tone,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
  palette: ThemeColors;
  subtitle?: string;
  tone?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.pickerOption,
        active && { borderColor: palette.primary, backgroundColor: 'rgba(61, 90, 254, 0.16)' },
      ]}>
      <View style={[styles.optionDot, { backgroundColor: tone ?? palette.primary }]} />
      <View style={styles.optionTextBlock}>
        <Text style={[styles.optionLabel, { color: palette.text }]}>{label}</Text>
        {subtitle ? <Text style={[styles.optionSubtitle, { color: palette.muted }]}>{subtitle}</Text> : null}
      </View>
    </Pressable>
  );
}

function isCreditOperation(operationType: AddTransactionModalProps['newOperationType']): boolean {
  return operationType.toLowerCase().includes('cr');
}

export function parseAmountInput(value: string): number {
  return parseCopAmountDraft(value);
}

const styles = StyleSheet.create({
  fieldContent: {
    flex: 1,
    minWidth: 0,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  fieldSubtitle: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  fieldValue: {
    fontSize: 22,
    fontWeight: '900',
    lineHeight: 28,
    marginTop: 2,
  },
  glassCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
  },
  iconBubble: {
    alignItems: 'center',
    borderRadius: 24,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  iconBubbleText: {
    fontSize: 12,
    fontWeight: '900',
  },
  optionDot: {
    borderRadius: 8,
    height: 16,
    width: 16,
  },
  optionLabel: {
    fontSize: 15,
    fontWeight: '800',
  },
  optionSubtitle: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  optionTextBlock: {
    flex: 1,
  },
  pickerArrow: {
    fontSize: 24,
    fontWeight: '700',
  },
  pickerOption: {
    alignItems: 'center',
    borderColor: 'transparent',
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 12,
    padding: 12,
  },
  pickerPanel: {
    borderRadius: 18,
    borderWidth: 1,
    gap: 4,
    padding: 8,
  },
  pickerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  receiptButton: {
    alignItems: 'center',
    alignSelf: 'center',
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  receiptText: {
    fontSize: 14,
    fontWeight: '900',
  },
  rowHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 14,
  },
  suggestionChip: {
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  suggestionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  suggestionText: {
    fontSize: 13,
    fontWeight: '900',
  },
  switchKnob: {
    borderRadius: 9,
    height: 18,
    width: 18,
  },
  switchKnobOn: {
    transform: [{ translateX: 18 }],
  },
  switchPill: {
    borderRadius: 999,
    justifyContent: 'center',
    minWidth: 42,
    padding: 3,
  },
  taxPrompt: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 12,
    padding: 16,
  },
});
