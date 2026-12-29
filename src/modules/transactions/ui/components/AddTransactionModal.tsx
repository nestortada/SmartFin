import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Account } from '../../../accounts';
import { isSelectableDebitAccount, isSystemAccount } from '../../../accounts/useCases/systemAccounts';
import type { Category } from '../../../categories';
import { findCreditCardByName } from '../../../creditCards/useCases';
import type { Transaction, TransactionType } from '../../types';
import { categoryFitsMovement } from '../../useCases';
import { BottomSheet, Button, MoneyField, SegmentedControl } from '../../../../shared/components';
import { colors, spacing, typography } from '../../../../shared/theme';
import { formatCopAmountInput, parseCopAmountDraft } from '../../../../shared/utils/copAmountInput';
import { MovementAccountPicker } from './MovementAccountPicker';
import { MovementCategoryPicker } from './MovementCategoryPicker';
import { MovementDateField } from './MovementDateField';
import { MovementDetails } from './MovementDetails';
import { MovementInstallments } from './MovementInstallments';
import { MovementSwitch } from './MovementSwitch';
import { MovementTextField } from './MovementTextField';
import { formatCOP } from '../transactionsScreenFormatters';

const MOVEMENT_TYPES = [
  { id: 'expense', label: 'Gasto' },
  { id: 'income', label: 'Ingreso' },
  { id: 'internalTransfer', label: 'Transferir' },
] as const;

/** Common descriptions of an income. */
const INCOME_SUGGESTIONS = ['Venta', 'Intereses', 'Regalo'];

type AddTransactionModalProps = {
  visible: boolean;
  onClose: () => void;
  isDark: boolean;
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
  /** What the 4x1000 will deduct; undefined without a valid amount. */
  transferTax?: number;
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
  transferTax,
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
    // The account decides whether it is credit, and it is chosen again: a refund of a card must not become a debt alone.
    setNewOperationType('Débito');
    clearInstallments();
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
    // A transfer never has the same account on both sides: the destination is chosen again.
    if (account.id === newTargetAccount) setNewTargetAccount('');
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

  const createTargetBank = async (name: string) => {
    const account = await onCreateAccount(name, 'bankAccount');
    if (account) setNewTargetAccount(account.id);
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
        placeholder={isIncome ? 'Ej: Pago de consultoría' : 'Ej: Cena con amigos'}
        value={newMerchant}
      />
      {newType === 'income' ? (
        <View style={styles.suggestions}>
          <Text style={[styles.suggestionsTitle, { color: colors[colorScheme].onSurfaceVariant }]}>Sugerencias</Text>
          {INCOME_SUGGESTIONS.map(label => (
            <Button key={label} colorScheme={colorScheme} label={label} onPress={() => setNewMerchant(label)} variant="secondary" />
          ))}
        </View>
      ) : null}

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
          <MovementAccountPicker
            // Another source can empty the destination: its options are shown again.
            key={`target-${newAccount}`}
            accounts={targetAccounts}
            colorScheme={colorScheme}
            label="Cuenta de destino"
            onCreateBank={createTargetBank}
            onSelect={account => setNewTargetAccount(account.id)}
            selected={accounts.find(account => account.id === newTargetAccount)}
            isDestination
          />
          <MovementSwitch
            checked={transferTaxCharged}
            colorScheme={colorScheme}
            detail={!transferTaxCharged ? 'No se descuenta en esta transferencia'
              : transferTax === undefined ? 'Se descontará el 0,4 % además del importe'
                : `Se descontarán ${formatCOP(transferTax)} además del importe`}
            label="Cobro 4x1000"
            onChange={setTransferTaxCharged}
          />
        </>
      ) : null}

      <MovementDateField colorScheme={colorScheme} onChange={setNewDate} value={newDate} />
      <MovementDetails
        colorScheme={colorScheme}
        hasTime={hasTime}
        notes={newNotes}
        setHasTime={setHasTime}
        setNotes={setNewNotes}
        setTime={setNewTime}
        time={newTime}
      />
    </BottomSheet>
  );
}

function isCreditOperation(operationType: AddTransactionModalProps['newOperationType']): boolean {
  return operationType.toLowerCase().includes('cr');
}

export function parseAmountInput(value: string): number {
  return parseCopAmountDraft(value);
}

const styles = StyleSheet.create({
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  suggestionsTitle: { ...typography.labelLarge, width: '100%' },
});
