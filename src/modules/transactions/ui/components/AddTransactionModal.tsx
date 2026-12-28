import React, { useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type { Account } from '../../../accounts';
import { isSelectableDebitAccount } from '../../../accounts/useCases/systemAccounts';
import type { Category } from '../../../categories';
import type { Transaction, TransactionType } from '../../types';
import { BottomSheet, Button, MoneyField, SegmentedControl } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { formatCopAmountInput, parseCopAmountDraft } from '../../../../shared/utils/copAmountInput';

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
  /** Its promise keeps «Guardar» blocked until the save ends. */
  onSave: () => void | Promise<void>;
};

export function AddTransactionModal({
  visible,
  onClose,
  isDark,
  themeColors,
  categories,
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
  onSave,
}: AddTransactionModalProps) {
  const colorScheme = isDark ? 'dark' : 'light';
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [installmentPickerOpen, setInstallmentPickerOpen] = useState(false);
  const [customCategoryName, setCustomCategoryName] = useState('');
  const [customAccountName, setCustomAccountName] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);

  const isIncome = newType === 'income' || (newType === 'refund' && editingDirection === 'inflow');
  const isTransfer = newType === 'internalTransfer';
  const isCardPayment = newType === 'creditCardPayment';
  const movementName = newType === 'refund' ? (isIncome ? 'reembolso' : 'devolución')
    : isCardPayment ? 'pago de tarjeta' : isTransfer ? 'transferencia' : isIncome ? 'ingreso' : 'gasto';
  const title = `${mode === 'edit' ? 'Modificar' : 'Agregar'} ${movementName}`;
  const selectedCategory = categories.find(category => category.id === newCategory);
  const visibleCategories = useMemo(
    () =>
      categories.filter(category =>
        isIncome || isTransfer
          ? category.type === 'income'
          : category.type === 'expense' || category.type === 'debt',
      ),
    [categories, isIncome, isTransfer],
  );
  const visibleAccounts = useMemo(
    () =>
      accounts
        .filter(account => account.status === 'active')
        .filter(account => {
          if (isIncome || isTransfer) {
            return isSelectableDebitAccount(account);
          }

          return isCreditOperation(newOperationType)
            ? account.type === 'creditCard'
            : isSelectableDebitAccount(account);
        }),
    [accounts, isIncome, isTransfer, newOperationType],
  );
  const targetAccounts = useMemo(
    () =>
      accounts
        .filter(account => account.status === 'active')
        .filter(isSelectableDebitAccount)
        .filter(account => account.id !== newAccount),
    [accounts, newAccount],
  );
  const selectedAccount = visibleAccounts.find(account => account.id === newAccount);
  const selectedTargetAccount = targetAccounts.find(account => account.id === newTargetAccount);
  const isCreditPayment = !isCardPayment && !isIncome && !isTransfer && isCreditOperation(newOperationType);

  const selectType = (type: TransactionType) => {
    // Only an expense can be credit.
    if (type !== 'expense') setNewOperationType('Débito');
    setNewCategory('');
    setNewAccount('');
    setNewTargetAccount('');
    setNewCreditCardHint('');
    // Last: with the type, the screen forgets what was chosen for the previous one and proposes again.
    setNewType(type);
    setCategoryPickerOpen(false);
    setAccountPickerOpen(false);
  };

  const createCategory = async () => {
    const name = customCategoryName.trim();
    if (!name) {
      return;
    }

    setCreatingCategory(true);
    try {
      const category = await onCreateCategory(name, isIncome ? 'income' : 'expense');
      if (category) {
        setNewCategory(category.id);
        setCustomCategoryName('');
        setCategoryPickerOpen(false);
      }
    } finally {
      setCreatingCategory(false);
    }
  };

  const createAccount = async () => {
    if (!isIncome && isCreditOperation(newOperationType)) {
      openCreditCardForm();
      setAccountPickerOpen(false);
      return;
    }

    const name = customAccountName.trim();
    if (!name) {
      return;
    }

    setCreatingAccount(true);
    try {
      const account = await onCreateAccount(
        name,
        !isIncome && isCreditOperation(newOperationType) ? 'creditCard' : 'bankAccount',
      );
      if (account) {
        setNewAccount(account.id);
        setCustomAccountName('');
        setAccountPickerOpen(false);
      }
    } finally {
      setCreatingAccount(false);
    }
  };

  const openCreditCardForm = () => {
    onCreateCreditCard();
    setAccountPickerOpen(false);
  };

  const selectInstallmentCount = (value: string) => {
    setCreditInstallmentCount(value);
    const count = Number(value);
    if (count <= 1) {
      setHasInterestFreeInstallments(false);
      setInterestFreeInstallmentCount('');
      return;
    }

    if (hasInterestFreeInstallments) {
      const currentInterestFreeCount = Number(interestFreeInstallmentCount) || 0;
      if (currentInterestFreeCount > count) {
        setInterestFreeInstallmentCount(value);
      }
    }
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
        <PickerField
          icon={isIncome ? '$' : 'CT'}
          label="Categoria"
          onPress={() => setCategoryPickerOpen(current => !current)}
          palette={themeColors}
          subtitle={visibleCategories.length === 0 ? 'Crea una categoria local' : undefined}
          title={selectedCategory?.name ?? (mode === 'edit' || isCardPayment ? 'Otro' : 'Elige una categoría')}
        />
      ) : null}
      {!isTransfer && categoryPickerOpen ? (
        <PickerPanel palette={themeColors}>
          {visibleCategories.map(category => (
            <PickerOption
              key={category.id}
              active={category.id === newCategory}
              label={category.name}
              onPress={() => {
                setNewCategory(category.id);
                setCategoryPickerOpen(false);
              }}
              palette={themeColors}
              tone={category.color}
            />
          ))}
          <CreateInline
            buttonLabel={creatingCategory ? 'Creando...' : 'Crear categoria'}
            onChangeText={setCustomCategoryName}
            onSubmit={createCategory}
            palette={themeColors}
            placeholder="Nueva categoria"
            value={customCategoryName}
          />
        </PickerPanel>
      ) : null}

      {!isIncome && !isTransfer && !isCardPayment ? (
        <GlassCard palette={themeColors}>
          <View style={styles.rowHeader}>
            <IconBubble label="$" palette={themeColors} />
            <View style={styles.fieldContent}>
              <Text style={[styles.fieldLabel, { color: themeColors.muted }]}>Tipo de Pago</Text>
              <View style={[styles.paymentSwitch, { backgroundColor: 'rgba(255,255,255,0.05)' }]}>
                {(['Débito', 'Crédito'] as const).map(option => (
                  <Pressable
                    key={option}
                    onPress={() => {
                      setNewOperationType(option);
                      setNewAccount('');
                      setNewCreditCardHint('');
                      if (!isCreditOperation(option)) {
                        setCreditInstallmentCount('1');
                        setHasInterestFreeInstallments(false);
                        setInterestFreeInstallmentCount('');
                      }
                      setInstallmentPickerOpen(false);
                      setAccountPickerOpen(false);
                    }}
                    style={[
                      styles.paymentOption,
                      newOperationType === option && { backgroundColor: themeColors.primary },
                    ]}>
                    <Text style={[
                      styles.paymentText,
                      { color: newOperationType === option ? themeColors.background : themeColors.muted },
                    ]}>
                      {option}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>
        </GlassCard>
      ) : null}

      {isCreditPayment && !isTransfer ? (
        <>
          <PickerField
            icon="CQ"
            label="Numero de cuotas"
            onPress={() => setInstallmentPickerOpen(current => !current)}
            palette={themeColors}
            subtitle={
              hasInterestFreeInstallments && interestFreeInstallmentCount
                ? `${interestFreeInstallmentCount} sin intereses`
                : 'Compra financiada con tarjeta'
            }
            title={`${creditInstallmentCount || '1'} cuota${creditInstallmentCount === '1' ? '' : 's'}`}
          />
          {installmentPickerOpen ? (
            <PickerPanel palette={themeColors}>
              <View style={styles.installmentGrid}>
                {['1', '3', '6', '12', '18', '24', '36'].map(option => (
                  <Pressable
                    key={option}
                    onPress={() => selectInstallmentCount(option)}
                    style={[
                      styles.installmentChip,
                      {
                        backgroundColor:
                          creditInstallmentCount === option
                            ? themeColors.primary
                            : 'rgba(255,255,255,0.04)',
                        borderColor:
                          creditInstallmentCount === option
                            ? themeColors.primary
                            : themeColors.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.installmentChipText,
                        {
                          color:
                            creditInstallmentCount === option
                              ? themeColors.background
                              : themeColors.text,
                        },
                      ]}>
                      {option}
                    </Text>
                  </Pressable>
                ))}
              </View>

              {Number(creditInstallmentCount) > 1 ? (
                <View style={[styles.interestFreeCard, { borderColor: themeColors.border }]}>
                  <Pressable
                    onPress={() => {
                      const nextValue = !hasInterestFreeInstallments;
                      setHasInterestFreeInstallments(nextValue);
                      setInterestFreeInstallmentCount(nextValue ? creditInstallmentCount : '');
                    }}
                    style={styles.interestFreeHeader}>
                    <View style={styles.fieldContent}>
                      <Text style={[styles.fieldLabel, { color: themeColors.muted }]}>
                        Cuotas sin intereses
                      </Text>
                      <Text style={[styles.fieldSubtitle, { color: themeColors.text }]}>
                        Activa si una parte del plan no genera intereses
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.switchPill,
                        {
                          backgroundColor: hasInterestFreeInstallments
                            ? themeColors.primary
                            : themeColors.border,
                        },
                      ]}>
                      <View
                        style={[
                          styles.switchKnob,
                          { backgroundColor: hasInterestFreeInstallments ? themeColors.background : themeColors.muted },
                          hasInterestFreeInstallments && styles.switchKnobOn,
                        ]}
                      />
                    </View>
                  </Pressable>

                  {hasInterestFreeInstallments ? (
                    <View style={styles.installmentGrid}>
                      {Array.from(
                        { length: Math.max(Number(creditInstallmentCount) || 1, 1) },
                        (_, index) => String(index + 1),
                      ).map(option => (
                        <Pressable
                          key={option}
                          onPress={() => setInterestFreeInstallmentCount(option)}
                          style={[
                            styles.installmentChip,
                            {
                              backgroundColor:
                                interestFreeInstallmentCount === option
                                  ? themeColors.primary
                                  : 'rgba(255,255,255,0.04)',
                              borderColor:
                                interestFreeInstallmentCount === option
                                  ? themeColors.primary
                                  : themeColors.border,
                            },
                          ]}>
                          <Text
                            style={[
                              styles.installmentChipText,
                              {
                                color:
                                  interestFreeInstallmentCount === option
                                    ? themeColors.background
                                    : themeColors.text,
                              },
                            ]}>
                            {option}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </PickerPanel>
          ) : null}
        </>
      ) : null}

      <PickerField
        icon="BK"
        label={isIncome ? 'Cuenta de Destino' : 'Cuenta de origen'}
        onPress={() => setAccountPickerOpen(current => !current)}
        palette={themeColors}
        subtitle={
          selectedAccount?.institutionName ??
          (!isIncome && !isTransfer && isCreditOperation(newOperationType) ? 'Tarjetas de credito' : 'Cuentas debito')
        }
        title={selectedAccount?.name ?? (isCreditPayment && newCreditCardHint ? newCreditCardHint : 'Otro')}
      />
      {accountPickerOpen ? (
        <PickerPanel palette={themeColors}>
          {visibleAccounts.map(account => (
              <PickerOption
                key={account.id}
                active={account.id === newAccount}
                label={account.name}
                onPress={() => {
                  setNewAccount(account.id);
                  setNewCreditCardHint(account.name);
                  setAccountPickerOpen(false);
                }}
                palette={themeColors}
                subtitle={account.institutionName}
              />
            ))}
          {!isIncome && !isTransfer && isCreditOperation(newOperationType) ? (
            <>
              <CreateCreditCardButton onPress={openCreditCardForm} palette={themeColors} />
              <CreateInline
                buttonLabel="Usar pendiente"
                onChangeText={name => {
                  // Another card: the chosen one no longer pays, also without «Usar pendiente».
                  setNewAccount('');
                  setNewCreditCardHint(name);
                }}
                onSubmit={() => {
                  setNewAccount('');
                  setAccountPickerOpen(false);
                }}
                palette={themeColors}
                placeholder="Tarjeta no creada"
                value={newCreditCardHint}
              />
            </>
          ) : (
            <CreateInline
              buttonLabel={creatingAccount ? 'Creando...' : 'Crear banco'}
              onChangeText={setCustomAccountName}
              onSubmit={createAccount}
              palette={themeColors}
              placeholder="Nuevo banco o cuenta"
              value={customAccountName}
            />
          )}
        </PickerPanel>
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

      {false ? (
        <GlassCard palette={themeColors}>
          <View style={styles.rowHeader}>
            <IconBubble label="$" palette={themeColors} />
            <View style={styles.fieldContent}>
              <Text style={[styles.fieldLabel, { color: themeColors.muted }]}>Tipo de Pago</Text>
              <View style={[styles.paymentSwitch, { backgroundColor: 'rgba(255,255,255,0.05)' }]}>
                {(['Débito', 'Crédito'] as const).map(option => (
                  <Pressable
                    key={option}
                    onPress={() => setNewOperationType(option)}
                    style={[
                      styles.paymentOption,
                      newOperationType === option && { backgroundColor: themeColors.primary },
                    ]}>
                    <Text style={[
                      styles.paymentText,
                      { color: newOperationType === option ? themeColors.background : themeColors.muted },
                    ]}>
                      {option}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>
        </GlassCard>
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

function MovementTextField({
  colorScheme,
  label,
  onChangeText,
  placeholder,
  value,
}: {
  colorScheme: ColorScheme;
  label: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  value: string;
}) {
  const theme = colors[colorScheme];
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.textField}>
      <Text accessible={false} importantForAccessibility="no" style={[typography.labelLarge, { color: theme.onSurfaceVariant }]}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        onBlur={() => setFocused(false)}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        placeholder={placeholder}
        placeholderTextColor={theme.onSurfaceVariant}
        style={[styles.textInput, { borderColor: theme[focused ? 'primary' : 'outline'], color: theme.onSurface }]}
        value={value}
      />
    </View>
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

function CreateInline({
  buttonLabel,
  onChangeText,
  onSubmit,
  palette,
  placeholder,
  value,
}: {
  buttonLabel: string;
  onChangeText: (value: string) => void;
  onSubmit: () => void;
  palette: ThemeColors;
  placeholder: string;
  value: string;
}) {
  return (
    <View style={[styles.createInline, { borderColor: palette.border }]}>
      <TextInput
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.muted}
        style={[styles.createInput, { color: palette.text }]}
        value={value}
      />
      <Pressable onPress={onSubmit} style={[styles.createButton, { backgroundColor: palette.primary }]}>
        <Text style={[styles.createButtonText, { color: palette.background }]}>{buttonLabel}</Text>
      </Pressable>
    </View>
  );
}

function CreateCreditCardButton({
  onPress,
  palette,
}: {
  onPress: () => void;
  palette: ThemeColors;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.createCreditCardButton, { backgroundColor: palette.primary }]}>
      <Text style={[styles.createButtonText, { color: palette.background }]}>Crear tarjeta</Text>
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
  createButton: {
    alignItems: 'center',
    borderRadius: 12,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  createButtonText: {
    fontSize: 12,
    fontWeight: '900',
  },
  createInline: {
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
    paddingTop: 10,
  },
  createInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    minHeight: 42,
    padding: 0,
  },
  createCreditCardButton: {
    alignItems: 'center',
    borderRadius: 14,
    justifyContent: 'center',
    marginTop: 6,
    minHeight: 46,
  },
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
  installmentChip: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    flexGrow: 1,
    minHeight: 44,
    minWidth: 58,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  installmentChipText: {
    fontSize: 15,
    fontWeight: '900',
  },
  installmentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  interestFreeCard: {
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
    marginTop: 8,
    padding: 12,
  },
  interestFreeHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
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
  paymentOption: {
    alignItems: 'center',
    borderRadius: 16,
    flex: 1,
    paddingVertical: 9,
  },
  paymentSwitch: {
    borderRadius: 20,
    flexDirection: 'row',
    marginTop: 8,
    padding: 4,
  },
  paymentText: {
    fontSize: 14,
    fontWeight: '900',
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
  textField: {
    gap: spacing.xs,
  },
  // No line height: on Android it would clip the enlarged text of a TextInput.
  textInput: {
    borderRadius: shape.medium,
    borderWidth: 1,
    fontFamily: typography.bodyLarge.fontFamily,
    fontSize: typography.bodyLarge.fontSize,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
});
