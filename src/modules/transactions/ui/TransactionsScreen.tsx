import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  SectionList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Alert,
  Dimensions,
  Modal,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';

import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import type { AppTheme } from '../../settings';
import { useQuickCategories } from '../hooks/useQuickCategories';
import { useTransactionsList, formatYearMonth } from '../hooks/useTransactionsList';
import { deleteManualTransactionSafely, categoryFitsMovement, getManualTransactionFormOptions, previewTransferTax, proposeLastAccount, proposeMerchantCategory, readTransferOrigin, saveManualTransaction, TransferEditError, updateTransactionQuickly } from '../useCases';
import { SQLiteCommandFailure } from '../../../database/atomicSQLite';
import { ManualTransactionConflict } from '../useCases/manualTransactionScope';
import { EmptyState, ErrorState } from '../../../shared/components';
import { UncertainWriteError, useHasDraft, useWriteGuard } from '../../../shared/hooks';
import { hasTooManyCopDecimals } from '../../../shared/utils/copAmountInput';
import { CopAmountValidationError, TOO_MANY_DECIMALS_MESSAGE } from '../../../shared/utils/copAmountValidation';
import type { Transaction, TransactionType } from '../types';
import { bogotaToday, FutureDateError, transactionDateKey, TRANSACTION_TIME_ZONE } from '../../../shared/utils/transactionDate';
import { sumCopAmounts } from '../../../shared/utils/exactCopCents';
import { createSqliteTransactionRepository, type AccountUse } from '../repositories/sqliteTransactionRepository';
import { createSqliteAccountRepository } from '../../accounts/repositories/sqliteAccountRepository';
import { createSqliteCategoryRepository } from '../../categories/repositories/sqliteCategoryRepository';
import {
  createSqliteCreditCardAlertRepository,
  createSqliteCreditCardRepository,
  type MissingCreditCardAlert,
} from '../../creditCards/repositories';
import {
  closeSettledCardNotices,
  readMissingCardNotice,
  saveCreditCardWithAssociations,
} from '../../creditCards/useCases';
import { CreditCardFormModal } from '../../creditCards/ui/components/CreditCardFormModal';
import { PendingPurchasesSheet, type PendingPurchasesRequest } from '../../creditCards/ui/components/PendingPurchasesSheet';
import {
  EMPTY_FORM_STATE,
  type CreditCardFormState,
} from '../../creditCards/ui/creditCardUiTypes';
import { toFormInput } from '../../creditCards/ui/creditCardFormatters';
import type { Account } from '../../accounts';
import { isSelectableDebitAccount, isSystemAccount } from '../../accounts/useCases/systemAccounts';
import type { Category } from '../../categories';

import { TransactionCard } from './components/TransactionCard';
import { AddTransactionModal, parseAmountInput } from './components/AddTransactionModal';
import { CategorizationModal } from './components/CategorizationModal';
import {
  MonthPickerModal,
  AccountPickerModal,
  CategoryPickerModal,
  OpTypePickerModal,
  InlineOpTypeModal,
  InstallmentPickerModal,
} from './components/FilterModals';
import {
  formatAmountInputForForm,
  formatCOP,
  formatTransactionDateHeader,
  getOperationType,
  groupTransactionsByDate,
  type TransactionDateGroup,
} from './transactionsScreenFormatters';
import {
  getCreditCardPaletteForTransactions,
  getTransactionsThemeColors,
} from './transactionsTheme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

type TransactionsScreenProps = {
  activeTheme: AppTheme;
  database?: SmartFinSQLiteDatabase;
  databaseFailed?: boolean;
  initialDraft?: TransactionsInitialDraft;
  refreshKey?: number;
  onForceRefresh: () => void;
  onInitialDraftConsumed?: () => void;
  /** The form opened by `initialDraft` was saved or closed: the app goes back to where it was asked for. */
  onDraftClosed?: () => void;
};

export type TransactionsInitialDraft = {
  accountId: string;
  /** `create` opens an empty form; the others start from an account or a charge. */
  action: 'create' | 'movements' | 'payment' | 'topUp' | 'transferOut' | 'subscriptionExpense';
  amount?: string;
  merchantName?: string;
  categoryId?: string;
  subcategoryId?: string;
  /** Asked for in Movements itself: closing the form stays there. */
  stay?: boolean;
};

function TransactionSeparator() {
  return <View style={styles.transactionSeparator} />;
}

export function TransactionsScreen({
  activeTheme,
  database,
  databaseFailed = false,
  initialDraft,
  refreshKey = 0,
  onForceRefresh,
  onInitialDraftConsumed,
  onDraftClosed,
}: TransactionsScreenProps) {
  const subscriptionDraft = useRef<TransactionsInitialDraft | undefined>(undefined);
  const returnsOnClose = useRef(false);
  const savingTransaction = useRef(false);
  const guard = useWriteGuard();
  const insets = useSafeAreaInsets();
  const isDark = activeTheme === 'dark';

  // State for picker modals
  const [monthModalVisible, setMonthModalVisible] = useState(false);
  const [accountModalVisible, setAccountModalVisible] = useState(false);
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);
  const [addTxModalVisible, setAddTxModalVisible] = useState(false);
  const formOpen = useRef(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [missingCardAlerts, setMissingCardAlerts] = useState<MissingCreditCardAlert[]>([]);

  // Form states for adding manual transaction
  const [newAmount, setNewAmount] = useState('');
  const [amountTouched, setAmountTouched] = useState(false);
  const [newMerchant, setNewMerchant] = useState('');
  const [newType, setNewType] = useState<TransactionType>('expense');
  const [newCategory, setNewCategory] = useState('');
  const [newAccount, setNewAccount] = useState('');
  const [newTargetAccount, setNewTargetAccount] = useState('');
  const [transferTaxCharged, setTransferTaxCharged] = useState(false);
  /** The one saved with the edited transfer. */
  const [savedTransferTax, setSavedTransferTax] = useState<number>();
  const [newCreditCardHint, setNewCreditCardHint] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newDate, setNewDate] = useState(() => bogotaToday());
  const [newTime, setNewTime] = useState('');
  const [hasTime, setHasTime] = useState(false);
  const [dateTouched, setDateTouched] = useState(false);
  const [newOperationType, setNewOperationType] = useState<'Débito' | 'Crédito'>('Débito');
  const [creditInstallmentCount, setCreditInstallmentCount] = useState('1');
  const [hasInterestFreeInstallments, setHasInterestFreeInstallments] = useState(false);
  const [interestFreeInstallmentCount, setInterestFreeInstallmentCount] = useState('');
  const [creditCardFormState, setCreditCardFormState] = useState<CreditCardFormState>(EMPTY_FORM_STATE);
  const [creditCardFormVisible, setCreditCardFormVisible] = useState(false);
  const [creditCardFormReturnsToTransaction, setCreditCardFormReturnsToTransaction] = useState(true);
  const [toConfirm, setToConfirm] = useState<PendingPurchasesRequest & { returnsToTransaction: boolean }>();
  const [pendingNotificationCardName, setPendingNotificationCardName] = useState<string>();
  const [savingCreditCard, setSavingCreditCard] = useState(false);
  const creditCardSubmission = useRef<'idle' | 'running' | 'confirmed' | 'unknown'>('idle');
  const [opTypePickerVisible, setOpTypePickerVisible] = useState(false);
  const [selectedTxForOpType, setSelectedTxForOpType] = useState<Transaction | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  // Creating a card hides the movement form for a while; the movement is still being written.
  const movementOpen = addTxModalVisible || (creditCardFormVisible && creditCardFormReturnsToTransaction)
    || Boolean(toConfirm?.returnsToTransaction);
  formOpen.current = movementOpen;
  useEffect(() => {
    if (movementOpen && !editingTransaction) {
      setNewDate(bogotaToday()); setNewTime(''); setHasTime(false); setDateTouched(false);
    }
  }, [movementOpen, editingTransaction]);
  const [selectedTxForInstallments, setSelectedTxForInstallments] = useState<Transaction | null>(null);

  // Categorization Modal States
  const [categorizationModalVisible, setCategorizationModalVisible] = useState(false);
  const [selectedTxForCategorization, setSelectedTxForCategorization] = useState<Transaction | null>(null);

  // Fetch live hook data
  const {
    filteredTransactions,
    accounts,
    catalogLoaded,
    categories,
    installmentCounts,
    months,
    loading,
    loadMore,
    error,
    retry,
    hasFilters,
    clearFilters,
    selectedMonth,
    setSelectedMonth,
    selectedAccount,
    setSelectedAccount,
    selectedCategory,
    setSelectedCategory,
    searchQuery,
    setSearchQuery,
    sortOrder,
    setSortOrder,
  } = useTransactionsList(database, refreshKey);

  const transactionSections = groupTransactionsByDate(filteredTransactions).map(group => ({
    ...group,
    key: group.date,
  }));

  // D-U11: a saved rule fills the category of a new movement only while the person has not chosen one.
  const categoryChosen = useRef(false);
  const categoryBeforeProposal = useRef<string | undefined>(undefined);
  const resetCategoryProposal = (chosen: boolean) => {
    categoryChosen.current = chosen;
    categoryBeforeProposal.current = undefined;
  };
  // D-U10: the last account used is proposed only while the person has not chosen one, or whether it is credit.
  const accountChosen = useRef(false);
  // Undefined until they are read.
  const [accountUses, setAccountUses] = useState<AccountUse[]>();
  // Without the category that a rule proposes, the account that the app proposes nor today's date: nobody typed them.
  const movementHasDraft = useHasDraft(movementOpen, [
    newAmount, newMerchant, newType, categoryChosen.current ? newCategory : '',
    editingTransaction || accountChosen.current ? [newAccount, newOperationType, newCreditCardHint] : undefined,
    newTargetAccount, transferTaxCharged, newNotes, creditInstallmentCount, hasInterestFreeInstallments, interestFreeInstallmentCount,
    dateTouched ? [newDate, hasTime, newTime] : undefined,
  ]);
  const cardHasDraft = useHasDraft(creditCardFormVisible, creditCardFormState);
  const installmentsHaveDraft = useHasDraft(selectedTxForInstallments !== null,
    [creditInstallmentCount, hasInterestFreeInstallments, interestFreeInstallmentCount]);

  useEffect(() => {
    if (!database || !addTxModalVisible || editingTransaction || categoryChosen.current
      || (newType !== 'income' && newType !== 'expense')) return undefined;
    let current = true;
    proposeMerchantCategory(createSqliteTransactionRepository(database), newMerchant, newType, categories)
      .then(proposed => {
        if (!current || categoryChosen.current) return;
        if (proposed) {
          categoryBeforeProposal.current ??= newCategory;
          setNewCategory(proposed);
        } else if (categoryBeforeProposal.current !== undefined) {
          setNewCategory(categoryBeforeProposal.current);
          categoryBeforeProposal.current = undefined;
        }
      })
      // Without a proposal the person chooses the category, as always.
      .catch(ruleError => console.error('Error reading the merchant rule:', ruleError));
    return () => { current = false; };
  }, [addTxModalVisible, categories, database, editingTransaction, newCategory, newMerchant, newType]);

  useEffect(() => {
    if (!database) return undefined;
    let current = true;
    createSqliteTransactionRepository(database).getAccountUses()
      .then(uses => { if (current) setAccountUses(uses); })
      // Without them the form opens with the account it always had, and the first categories.
      .catch(usesError => {
        console.error('Error reading the last accounts used:', usesError);
        if (current) setAccountUses(known => known ?? []);
      });
    return () => { current = false; };
  }, [database, refreshKey]);

  useEffect(() => {
    if (!addTxModalVisible || editingTransaction || accountChosen.current) return;
    const account = proposeLastAccount(accountUses ?? [], accounts, newType);
    // A late answer must not leave a transfer with the same account on both sides.
    if (!account || account.id === newTargetAccount) return;
    // The three together: the account that is saved also depends on whether it is credit.
    const isCard = account.type === 'creditCard';
    setNewAccount(account.id);
    setNewOperationType(isCard ? 'Crédito' : 'Débito');
    setNewCreditCardHint(isCard ? account.name : '');
  }, [accounts, accountUses, addTxModalVisible, editingTransaction, newTargetAccount, newType]);

  const quickCategoryIds = useQuickCategories(movementOpen,
    newType === 'income' || (newType === 'refund' && editingTransaction?.direction === 'inflow') ? 'income' : 'expense', accountUses, categories);

  // With a single category there is nothing to choose.
  useEffect(() => {
    if (!addTxModalVisible || editingTransaction || newCategory || (newType !== 'income' && newType !== 'expense')) return;
    const [only, another] = categories.filter(category => categoryFitsMovement(category, newType));
    if (only && !another) setNewCategory(only.id);
  }, [addTxModalVisible, categories, editingTransaction, newCategory, newType]);

  const themeColors = getTransactionsThemeColors(activeTheme);
  const creditCardPalette = getCreditCardPaletteForTransactions(activeTheme, themeColors);


  // These quick actions show no message on failure, but a blocked or uncertain write must be explained.
  const alertUncertain = (error: unknown) => {
    if (error instanceof SQLiteCommandFailure) Alert.alert('Error', error.message);
  };

  const handleUpdateTransactionOpType = async (tx: Transaction, opType: 'Débito' | 'Crédito') => {
    if (!database) return;
    let confirmed = false;
    try {
      const txRepo = createSqliteTransactionRepository(database);
      const accountRepository = createSqliteAccountRepository(database);
      const creditCardRepository = createSqliteCreditCardRepository(database);
      const { transaction: updatedTx, creditCardTarget } = await guard.write(() => updateTransactionQuickly({
        accountRepository, creditCardRepository, transactionRepository: txRepo,
      }, tx.id, { kind: 'paymentMethod', operationType: opType }), database);
      confirmed = true;
      onForceRefresh();
      if (creditCardTarget.missingCreditCard) {
        await createSqliteCreditCardAlertRepository(database).saveMissingCreditCardAlert({
          creditCardHint: creditCardTarget.creditCardHint,
          transactionId: updatedTx.id,
        });
        await loadMissingCardAlerts();
        Toast.show({
          type: 'info',
          text1: 'Tarjeta pendiente',
          text2: 'Revisa su aviso en notificaciones.',
        });
      }
    } catch (err) {
      console.error('Error updating transaction operation type:', err);
      Alert.alert(confirmed ? 'Movimiento guardado' : 'Error', confirmed
        ? 'El movimiento se guardó; no se pudo actualizar el aviso de tarjeta.'
        : err instanceof SQLiteCommandFailure || err instanceof ManualTransactionConflict || err instanceof CopAmountValidationError
              || err instanceof TransferEditError
          ? err.message : 'No se pudo actualizar el movimiento.');
    }
  };

  const showOpTypeDropdown = (tx: Transaction) => {
    setSelectedTxForOpType(tx);
  };

  const handleSaveInstallmentDetails = async () => {
    if (!database || !selectedTxForInstallments) {
      return;
    }

    const installmentCount = Math.max(1, Number(creditInstallmentCount) || 1);
    const interestFreeCount = hasInterestFreeInstallments
      ? Math.min(Math.max(1, Number(interestFreeInstallmentCount) || installmentCount), installmentCount)
      : 0;
    try {
      const txRepo = createSqliteTransactionRepository(database);
      const accountRepository = createSqliteAccountRepository(database);
      const creditCardRepository = createSqliteCreditCardRepository(database);
      await guard.write(() => updateTransactionQuickly({
        accountRepository, creditCardRepository, transactionRepository: txRepo,
      }, selectedTxForInstallments.id, { kind: 'installments', installmentCount, interestFreeCount }), database);

      setSelectedTxForInstallments(null);
      resetInstallmentForm();
      onForceRefresh();
    } catch (err) {
      console.error('Error updating installments:', err);
      Alert.alert('Error', err instanceof SQLiteCommandFailure || err instanceof ManualTransactionConflict || err instanceof CopAmountValidationError
        ? err.message : 'No se pudieron guardar las cuotas.');
    }
  };

  const lastPress = useRef(0);
  const handleCardPress = async (tx: Transaction) => {
    const press = ++lastPress.current;
    let shown: Transaction | undefined = tx;
    if (tx.type === 'internalTransfer' && database) {
      try {
        shown = await readTransferOrigin(createSqliteTransactionRepository(database), tx);
      } catch (err) {
        console.error('Error reading the transfer:', err);
        Alert.alert('Error', 'No se pudo abrir la transferencia. Inténtalo de nuevo.');
        return;
      }
      // Another row was tapped while this one was read: that one stays open.
      if (press !== lastPress.current) return;
    }
    if (!shown) {
      Alert.alert('Transferencia incompleta', 'No se encontró su salida, así que no se puede editar ni eliminar desde aquí.');
      return;
    }
    setSelectedTxForCategorization(shown);
    setCategorizationModalVisible(true);
  };

  const cleanNotesForForm = (notes?: string) => {
    return (notes || '')
      .replace(/^Transferencia\s*(•|â€¢)\s*/, '')
      .replace(/^(Débito|Crédito|DÃ©bito|CrÃ©dito)\s*(•|â€¢)\s*/, '')
      .replace(/(\s*\|\s*Cuotas:\s*\d+(\s*\|\s*Sin intereses:\s*\d+)?)+/i, '')
      .replace(/^Registro manual$/, '');
  };

  const readFormOptions = async (tx: Transaction) => {
    if (!database) return undefined;
    try {
      return await getManualTransactionFormOptions({
        creditCardRepository: createSqliteCreditCardRepository(database),
        transactionRepository: createSqliteTransactionRepository(database),
      }, tx);
    } catch (formError) {
      Alert.alert('Error', formError instanceof Error ? formError.message : 'No se pudo abrir el movimiento.');
      return undefined;
    }
  };

  const resetInstallmentForm = () => {
    setCreditInstallmentCount('1');
    setHasInterestFreeInstallments(false);
    setInterestFreeInstallmentCount('');
  };

  const openNewMovement = useCallback((openAccounts: Account[]) => {
    setEditingTransaction(null);
    setNewAmount('');
    setNewMerchant('');
    setNewCategory('');
    setNewAccount('');
    setNewTargetAccount('');
    setTransferTaxCharged(false);
    setNewCreditCardHint('');
    setNewNotes('');
    resetCategoryProposal(false);
    accountChosen.current = false;
    setNewType('expense');
    setNewOperationType('Débito');
    resetInstallmentForm();
    const defaultDebitAccount = openAccounts.find(
      account =>
        account.status === 'active' && isSelectableDebitAccount(account),
    );
    if (defaultDebitAccount) setNewAccount(defaultDebitAccount.id);
    setAddTxModalVisible(true);
  }, []);

  useEffect(() => {
    if (!initialDraft || !catalogLoaded) return;
    if (initialDraft.action === 'create') {
      // A second tap that arrives with the form already open must not empty it.
      if (!formOpen.current) {
        returnsOnClose.current = !initialDraft.stay;
        openNewMovement(accounts);
      }
      onInitialDraftConsumed?.();
      return;
    }
    if (accounts.length === 0) return;
    if (initialDraft.action === 'subscriptionExpense') {
      const account = initialDraft.accountId
        ? accounts.find(value => value.id === initialDraft.accountId && value.status === 'active' && value.currency === 'COP' && !isSystemAccount(value))
        : accounts.find(value => value.status === 'active' && value.currency === 'COP' && (isSelectableDebitAccount(value) || value.type === 'creditCard'));
      subscriptionDraft.current = initialDraft;
      returnsOnClose.current = true;
      setEditingTransaction(null);
      setNewType('expense');
      setNewAmount(initialDraft.amount ?? '');
      setNewMerchant(initialDraft.merchantName ?? '');
      setNewCategory(initialDraft.categoryId ?? '');
      resetCategoryProposal(Boolean(initialDraft.categoryId));
      accountChosen.current = true;
      setNewAccount(account?.id ?? '');
      setNewTargetAccount('');
      setNewOperationType(account?.type === 'creditCard' ? 'Crédito' : 'Débito');
      setNewCreditCardHint(account?.type === 'creditCard' ? account.name : '');
      setNewNotes('Gasto registrado desde Suscripciones');
      resetInstallmentForm();
      setAddTxModalVisible(true);
      onInitialDraftConsumed?.();
      return;
    }

    const activeDebitAccounts = accounts.filter(
      account =>
        account.status === 'active' &&
        ['bankAccount', 'savingsAccount'].includes(account.type) &&
        !isSystemAccount(account),
    );
    const selectedDebitAccount = activeDebitAccounts.find(account => account.id === initialDraft.accountId);
    const fallbackAccount = activeDebitAccounts.find(account => account.id !== initialDraft.accountId);

    setSelectedAccount(initialDraft.accountId);

    if (initialDraft.action === 'movements') {
      onInitialDraftConsumed?.();
      return;
    }

    returnsOnClose.current = true;
    setEditingTransaction(null);
    setNewAmount('');
    setNewMerchant(
      initialDraft.action === 'payment'
        ? 'Pago con tarjeta debito'
        : initialDraft.action === 'topUp'
          ? 'Recarga de tarjeta debito'
          : 'Transferencia desde tarjeta debito',
    );
    setNewCategory('');
    resetCategoryProposal(false);
    accountChosen.current = true;
    setNewCreditCardHint('');
    setNewNotes('');
    setNewOperationType('Débito');
    setTransferTaxCharged(false);
    resetInstallmentForm();

    if (initialDraft.action === 'payment') {
      setNewType('expense');
      setNewAccount(selectedDebitAccount?.id ?? initialDraft.accountId);
      setNewTargetAccount('');
    } else if (initialDraft.action === 'transferOut') {
      setNewType('internalTransfer');
      setNewAccount(selectedDebitAccount?.id ?? initialDraft.accountId);
      setNewTargetAccount(fallbackAccount?.id ?? '');
    } else {
      setNewType('internalTransfer');
      setNewAccount(fallbackAccount?.id ?? '');
      setNewTargetAccount(selectedDebitAccount?.id ?? initialDraft.accountId);
    }

    setAddTxModalVisible(true);
    onInitialDraftConsumed?.();
  }, [accounts, catalogLoaded, initialDraft, onInitialDraftConsumed, openNewMovement, setSelectedAccount]);

  const openInstallmentEditor = async (tx: Transaction) => {
    const installmentDetails = await readFormOptions(tx);
    if (!installmentDetails) return;
    setSelectedTxForInstallments(tx);
    setCreditInstallmentCount(installmentDetails.installmentCount);
    setHasInterestFreeInstallments(Boolean(installmentDetails.interestFreeInstallmentCount));
    setInterestFreeInstallmentCount(installmentDetails.interestFreeInstallmentCount);
  };

  const openEditTransactionForm = async (tx: Transaction) => {
    const formOptions = await readFormOptions(tx);
    if (!formOptions) return;
    setEditingTransaction(tx);
    setNewDate(transactionDateKey(tx)); setNewTime(tx.localTime ?? '');
    setHasTime(tx.datePrecision === 'dateTime'); setDateTouched(false);
    setNewAmount(formatAmountInputForForm(tx.amount)); setAmountTouched(false);
    setNewMerchant(tx.merchantName || tx.description);
    setNewType(tx.type === 'refund' ? 'refund' : tx.type === 'creditCardPayment' ? 'creditCardPayment' : tx.type === 'internalTransfer' ? 'internalTransfer' : tx.type === 'income' || tx.direction === 'inflow' ? 'income' : 'expense');
    setNewCategory(tx.categoryId ?? '');
    setNewAccount(tx.accountId);
    setNewTargetAccount(tx.targetAccountId ?? '');
    setTransferTaxCharged(formOptions.transferTaxCharged); setSavedTransferTax(formOptions.transferTax);
    setNewCreditCardHint(tx.creditCardHint ?? '');
    setNewNotes(cleanNotesForForm(tx.notes));
    setNewOperationType(getOperationType(tx, accounts));
    setCreditInstallmentCount(formOptions.installmentCount);
    setHasInterestFreeInstallments(Boolean(formOptions.interestFreeInstallmentCount));
    setInterestFreeInstallmentCount(formOptions.interestFreeInstallmentCount);
    setAddTxModalVisible(true);
  };

  const closeDraft = () => {
    subscriptionDraft.current = undefined;
    if (!returnsOnClose.current) return;
    returnsOnClose.current = false;
    onDraftClosed?.();
  };

  const closeAddTransactionModal = () => guard.leave(movementHasDraft, () => {
    setAddTxModalVisible(false);
    setEditingTransaction(null);
    setDateTouched(false);
    closeDraft();
  });

  const handleSelectCategory = async (categoryId: string, applyToFuture: boolean) => {
    if (!database || !selectedTxForCategorization) return false;
    try {
      const txRepo = createSqliteTransactionRepository(database);
      const merchantName = selectedTxForCategorization.merchantName || selectedTxForCategorization.description;

      await guard.write(() => txRepo.updateTransactionCategory(selectedTxForCategorization.id, categoryId), database);
      // D-U11: the rule only proposes the category of the next movements; the saved ones are not touched.
      if (applyToFuture) {
        await guard.write(() => txRepo.saveMerchantMapping(merchantName.trim(), categoryId), database).catch(ruleError => {
          console.error('Error saving the merchant rule:', ruleError);
          Alert.alert('SmartFin', ruleError instanceof UncertainWriteError
            ? `La categoría se guardó. ${ruleError.message}`
            : 'La categoría se guardó, pero la regla no. Inténtalo de nuevo.');
        });
      }

      onForceRefresh(); // Trigger parent refresh
      return true;
    } catch (err) {
      console.error('Error selecting category:', err);
      Alert.alert('Error', err instanceof SQLiteCommandFailure ? err.message : 'No se pudo guardar la categoría. El movimiento no cambió.');
      return false;
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!database || !selectedTxForCategorization || selectedTxForCategorization.id !== id) return false;
    try {
      const txRepo = createSqliteTransactionRepository(database);
      await guard.write(() => deleteManualTransactionSafely({
        accountRepository: createSqliteAccountRepository(database),
        accounts,
        creditCardRepository: createSqliteCreditCardRepository(database),
        transaction: selectedTxForCategorization,
        transactionRepository: txRepo,
      }), database);
      onForceRefresh(); // Trigger parent refresh
      return true;
    } catch (err) {
      console.error('Error deleting transaction:', err);
      Alert.alert('Error', err instanceof SQLiteCommandFailure || err instanceof ManualTransactionConflict
        ? err.message : 'No se pudo eliminar el movimiento.');
      return false;
    }
  };

  const handleCreateCategory = async (
    name: string,
    color: string,
    type: 'income' | 'expense' = 'expense',
  ): Promise<Category | null> => {
    if (!database) return null;
    try {
      const catRepo = createSqliteCategoryRepository(database);
      const newCat = {
        id: 'category-custom-' + Date.now(),
        name,
        type,
        macroCategory: type === 'income' ? 'income' as const : 'other' as const,
        color,
      };
      await guard.write(() => catRepo.saveCategories([newCat]), database);
      onForceRefresh(); // Refresh parent database context
      return newCat;
    } catch (err) {
      console.error('Error creating category:', err);
      alertUncertain(err);
      return null;
    }
  };

  const handleCreateCategoryFromTransactionModal = async (
    name: string,
    type: 'income' | 'expense',
  ): Promise<Category | null> => {
    return handleCreateCategory(name, type === 'income' ? '#00e475' : '#c5c5d9', type);
  };

  const handleCreateAccount = async (
    name: string,
    type: 'bankAccount' | 'creditCard',
  ): Promise<Account | null> => {
    if (!database) return null;
    try {
      const accountRepository = createSqliteAccountRepository(database);
      const now = new Date().toISOString();
      const newAccountRecord: Account = {
        id: 'account-custom-' + Date.now(),
        name,
        type,
        status: 'active',
        currency: 'COP',
        balance: {
          amount: 0,
          currency: 'COP',
        },
        ...(type === 'creditCard'
          ? {
              creditLimit: {
                amount: 0,
                currency: 'COP' as const,
              },
              debtBalance: {
                amount: 0,
                currency: 'COP' as const,
              },
            }
          : {}),
        institutionName: name,
        createdAt: now,
        updatedAt: now,
      };

      await guard.write(() => accountRepository.saveAccounts([newAccountRecord]), database);
      onForceRefresh();
      return newAccountRecord;
    } catch (err) {
      console.error('Error creating account:', err);
      alertUncertain(err);
      return null;
    }
  };

  const openCreateCreditCardForm = () => {
    setCreditCardFormState(EMPTY_FORM_STATE);
    setCreditCardFormReturnsToTransaction(true);
    setPendingNotificationCardName(undefined);
    setAddTxModalVisible(false);
    if (creditCardSubmission.current === 'confirmed') creditCardSubmission.current = 'idle';
    setCreditCardFormVisible(true);
  };

  const closeCreateCreditCardForm = () => guard.leave(cardHasDraft, () => {
    setCreditCardFormVisible(false);
    setPendingNotificationCardName(undefined);
    if (creditCardFormReturnsToTransaction) {
      setAddTxModalVisible(true);
    }
  });

  const loadMissingCardAlerts = async () => {
    if (!database) {
      return;
    }

    const alerts = await createSqliteCreditCardAlertRepository(database).getPendingMissingCreditCardAlerts();
    setMissingCardAlerts(alerts);
  };

  const openNotifications = async () => {
    await loadMissingCardAlerts();
    setNotificationsVisible(true);
  };

  const openMissingCardAlert = async (alert: MissingCreditCardAlert) => {
    if (!database) return;
    try {
      const { cards: [card, another], purchases } = await readMissingCardNotice({
        name: alert.creditCardName,
        accountRepository: createSqliteAccountRepository(database),
        transactionRepository: createSqliteTransactionRepository(database),
      });
      if (!card) {
        openCreditCardFormFromAlert(alert);
      } else if (purchases.length === 0) {
        await guard.write(() => closeSettledCardNotices(createSqliteCreditCardRepository(database)), database);
        await loadMissingCardAlerts();
        Toast.show({ type: 'info', text1: 'Aviso cerrado', text2: 'Ya no hay compras pendientes con ese nombre.' });
      } else if (another) {
        Alert.alert('Hay varias tarjetas con ese nombre', `Abre el movimiento y elige cuál «${card.name}» lo pagó.`);
      } else {
        // The card already exists: creating it again would leave two with the same name.
        setNotificationsVisible(false);
        setToConfirm({ card, purchases, fromNotice: true, returnsToTransaction: false });
      }
    } catch (noticeError) {
      console.error('Error opening the pending card notice:', noticeError);
      Alert.alert('SmartFin', noticeError instanceof SQLiteCommandFailure ? noticeError.message : 'No se pudieron leer las compras pendientes.');
    }
  };

  const closePendingPurchases = () => {
    if (toConfirm?.returnsToTransaction) setAddTxModalVisible(true);
    setToConfirm(undefined);
  };

  const openCreditCardFormFromAlert = (alert: MissingCreditCardAlert) => {
    setCreditCardFormState({
      ...EMPTY_FORM_STATE,
      bankName: alert.creditCardName,
      name: alert.creditCardName,
    });
    setCreditCardFormReturnsToTransaction(false);
    setPendingNotificationCardName(alert.creditCardName);
    setNotificationsVisible(false);
    setAddTxModalVisible(false);
    if (creditCardSubmission.current === 'confirmed') creditCardSubmission.current = 'idle';
    setCreditCardFormVisible(true);
  };

  const handleSaveCreditCardFromTransactionModal = async () => {
    if (creditCardSubmission.current === 'running' || creditCardSubmission.current === 'confirmed') return;
    if (creditCardSubmission.current === 'unknown') {
      Alert.alert('SmartFin', 'El resultado es desconocido. Verifica la tarjeta antes de repetir la operación.');
      return;
    }
    if (!database) {
      Alert.alert('SmartFin', 'La base de datos local no esta disponible.');
      return;
    }

    if (hasTooManyCopDecimals(creditCardFormState.creditLimit) || hasTooManyCopDecimals(creditCardFormState.managementFee)) {
      Alert.alert('SmartFin', TOO_MANY_DECIMALS_MESSAGE);
      return;
    }

    const input = toFormInput(creditCardFormState);
    if (!input.name) {
      Alert.alert('SmartFin', 'Ingresa el nombre de la tarjeta.');
      return;
    }

    creditCardSubmission.current = 'running';
    setSavingCreditCard(true);
    let confirmed = false;
    try {
      const { account: savedAccount, associatedCount, similarPurchases } = await guard.write(() => saveCreditCardWithAssociations({
        repository: createSqliteCreditCardRepository(database), input,
        pendingAlertName: pendingNotificationCardName,
      }), database);
      confirmed = true;
      creditCardSubmission.current = 'confirmed';
      accountChosen.current = true;
      setNewOperationType('Crédito');
      setNewAccount(savedAccount.id);
      setNewCreditCardHint(savedAccount.name);
      setCreditCardFormVisible(false);
      if (similarPurchases.length > 0) {
        setToConfirm({ card: savedAccount, purchases: similarPurchases, returnsToTransaction: creditCardFormReturnsToTransaction });
      } else if (creditCardFormReturnsToTransaction) setAddTxModalVisible(true);
      setPendingNotificationCardName(undefined);
      setCreditCardFormState(EMPTY_FORM_STATE);
      onForceRefresh();
      if (associatedCount > 0) {
        Toast.show({
          type: 'success',
          text1: 'Movimientos asociados',
          text2: `${associatedCount} movimiento${associatedCount === 1 ? '' : 's'} pendiente${associatedCount === 1 ? '' : 's'} se vinculó a la tarjeta.`,
        });
      } else if (pendingNotificationCardName && similarPurchases.length === 0) {
        Toast.show({
          type: 'success',
          text1: 'Tarjeta creada',
          // F3 (fase 1b): the limit is required, so the card is no longer created with a pending limit.
          text2: `${savedAccount.name} se creó y la alerta quedó resuelta.`,
        });
      }
    } catch (saveError) {
      if (!confirmed) creditCardSubmission.current = saveError instanceof SQLiteCommandFailure ? 'unknown' : 'idle';
      Alert.alert(
        'SmartFin',
        confirmed ? 'La tarjeta quedó guardada. No se pudo actualizar la vista o mostrar su confirmación.'
          : saveError instanceof Error ? saveError.message : 'No se pudo guardar la tarjeta.',
      );
    } finally {
      setSavingCreditCard(false);
    }
  };

  // Sum available balance (exact cents as the dashboard, 6B.2)
  const totalBalance = sumCopAmounts(
    accounts
      .filter(a => a.status === 'active' && ['cash', 'bankAccount', 'savingsAccount'].includes(a.type))
      .map(a => a.balance.amount),
    'transactions.availableBalance',
  ).amount;

  // D5 (fase 1b): an untouched amount field sends the stored amount as it is. The field shows it rounded to two
  // decimals, so re-parsing it would silently rewrite a stored amount outside the contract (10,005 → 10,01).
  // What the person types is saved even if it looks the same: it is how a wrong amount is corrected.
  const amountToSave = () => (editingTransaction && !amountTouched ? editingTransaction.amount : parseAmountInput(newAmount));

  // Save manual transaction to SQLite
  const handleSaveTransaction = async () => {
    if (savingTransaction.current) return;
    const isCreditCardExpense = newType !== 'income' && newType !== 'internalTransfer' && newType !== 'creditCardPayment' && newOperationType.toLowerCase().includes('cr');
    if (
      !database ||
      !newAmount ||
      !newMerchant ||
      (!newAccount && !isCreditCardExpense) ||
      (newType === 'internalTransfer' && !newTargetAccount)
    ) {
      Alert.alert('Error', 'Por favor, llena los campos obligatorios.');
      return;
    }

    savingTransaction.current = true;
    let confirmed = false;
    try {
      const cleanAmount = amountToSave();
      if (!cleanAmount) {
        Alert.alert('Error', hasTooManyCopDecimals(newAmount) ? TOO_MANY_DECIMALS_MESSAGE : 'Monto inválido.');
        return;
      }
      if (!editingTransaction && (newType === 'expense' || newType === 'income') && !newCategory) {
        Alert.alert('Falta la categoría', `Elige una categoría para guardar el ${newType === 'income' ? 'ingreso' : 'gasto'}.`);
        return;
      }

      const transactionRepository = createSqliteTransactionRepository(database);
      const accountRepository = createSqliteAccountRepository(database);
      const creditCardRepository = createSqliteCreditCardRepository(database);

      const { creditCardTarget, transaction } = await guard.write(() => saveManualTransaction({
        accountId: newAccount || undefined,
        accountRepository,
        accounts,
        amount: cleanAmount,
        categoryId: newCategory || undefined,
        subcategoryId: subscriptionDraft.current?.categoryId === newCategory
          ? subscriptionDraft.current?.subcategoryId
          : editingTransaction?.categoryId === newCategory ? editingTransaction?.subcategoryId : undefined,
        creditCardHint: newCreditCardHint,
        creditCardRepository,
        editingTransaction,
        occurrence: editingTransaction && !dateTouched ? undefined : hasTime
          ? { kind: 'dateTime', date: newDate, time: newTime, timeZone: TRANSACTION_TIME_ZONE }
          : { kind: 'date', date: newDate },
        hasInterestFreeInstallments,
        installmentCountInput: creditInstallmentCount,
        interestFreeInstallmentCountInput: interestFreeInstallmentCount,
        merchantName: newMerchant,
        notes: newNotes,
        operationType: newOperationType,
        targetAccountId: newType === 'internalTransfer' ? newTargetAccount : undefined,
        transactionRepository,
        transactionType: newType,
        transferTaxCharged,
      }), database);
      confirmed = true;
      setAddTxModalVisible(false);
      setEditingTransaction(null);
      onForceRefresh();

      // Reset form fields
      setNewAmount('');
      setNewMerchant('');
      setNewCategory('');
      setNewAccount('');
      setNewTargetAccount('');
      setTransferTaxCharged(false);
      setNewCreditCardHint('');
      setNewNotes('');
      setDateTouched(false);
      resetInstallmentForm();
      // An expense waiting for its card stays in Movements, where that notice is.
      const missingCard = isCreditCardExpense && creditCardTarget.missingCreditCard;
      if (subscriptionDraft.current || !missingCard) closeDraft();
      else returnsOnClose.current = false;
      if (isCreditCardExpense) {
        if (creditCardTarget.missingCreditCard) {
          await createSqliteCreditCardAlertRepository(database).saveMissingCreditCardAlert({
            creditCardHint: creditCardTarget.creditCardHint,
            transactionId: transaction.id,
          });
          await loadMissingCardAlerts();
          Toast.show({
            type: 'info',
            text1: 'Tarjeta pendiente',
            text2: 'Revisa su aviso en notificaciones.',
          });
        }
      }

    } catch (err) {
      console.error(err);
      Alert.alert(confirmed ? 'Movimiento guardado' : 'Error', confirmed
        ? 'El movimiento se guardó; no se pudo actualizar el aviso de tarjeta.'
        : err instanceof SQLiteCommandFailure || err instanceof ManualTransactionConflict || err instanceof CopAmountValidationError
            || err instanceof FutureDateError || err instanceof TransferEditError
          ? err.message : 'Error guardando la transacción.');
    } finally {
      savingTransaction.current = false;
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: themeColors.background }]}>
      {/* Dynamic Background Glowing Circles (Apple Liquid Glass blurs) */}
      {isDark && (
        <View style={styles.glowContainer} pointerEvents="none">
          <View style={styles.purpleGlow} />
          <View style={styles.greenGlow} />
        </View>
      )}

      {/* Header bar */}
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headerLeft}>
          <View style={[styles.avatarContainer, { borderColor: themeColors.glassBorder }]}>
            <Text style={styles.avatarText}>SF</Text>
          </View>
          <Text style={[styles.headerTitle, { color: themeColors.text }]}>SmartFin</Text>
        </View>
        <Pressable
          onPress={openNotifications}
          style={[styles.bellButton, { borderColor: themeColors.glassBorder }]}
          android_ripple={{ color: 'rgba(255,255,255,0.1)' }}>
          <Text style={styles.bellIcon}>🔔</Text>
          {missingCardAlerts.length > 0 ? <View style={styles.bellIndicator} /> : null}
        </Pressable>
      </View>

      {/* Balance and active route summary */}
      <View style={styles.activitySummary}>
        <View>
          <Text style={[styles.activityLabel, { color: themeColors.muted }]}>Actividad Reciente</Text>
          <Text style={[styles.sectionTitle, { color: themeColors.text }]}>Movimientos</Text>
        </View>
        <View style={styles.balanceContainer}>
          <Text style={styles.balanceValue}>{formatCOP(totalBalance)}</Text>
          <Text style={[styles.balanceLabel, { color: themeColors.tertiary }]}>SALDO DISPONIBLE</Text>
        </View>
      </View>

      {/* Filter Horizontal Scroll */}
      <View style={styles.filtersContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filtersScrollContent}>
          
          {/* Month selector */}
          <Pressable
            onPress={() => setMonthModalVisible(true)}
            style={[styles.filterChip, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <Text style={styles.filterChipIcon}>📅</Text>
            <Text style={[styles.filterChipText, { color: themeColors.text }]}>
              {selectedMonth === 'all' ? 'Todos los Meses' : formatYearMonth(selectedMonth)}
            </Text>
            <Text style={[styles.chevronDown, { color: themeColors.muted }]}>▾</Text>
          </Pressable>

          {/* Account selector */}
          <Pressable
            onPress={() => setAccountModalVisible(true)}
            style={[styles.filterChip, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <Text style={styles.filterChipIcon}>🏦</Text>
            <Text style={[styles.filterChipText, { color: themeColors.text }]}>
              {selectedAccount === 'all'
                ? 'Todos los Bancos'
                : accounts.find(a => a.id === selectedAccount)?.name || 'Banco'}
            </Text>
            <Text style={[styles.chevronDown, { color: themeColors.muted }]}>▾</Text>
          </Pressable>

          {/* Category selector */}
          <Pressable
            onPress={() => setCategoryModalVisible(true)}
            style={[styles.filterChip, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <Text style={styles.filterChipIcon}>🏷️</Text>
            <Text style={[styles.filterChipText, { color: themeColors.text }]}>
              {selectedCategory === 'all'
                ? 'Todas las Categorías'
                : categories.find(c => c.id === selectedCategory)?.name || 'Categoría'}
            </Text>
            <Text style={[styles.chevronDown, { color: themeColors.muted }]}>▾</Text>
          </Pressable>

          {/* Sort order switcher */}
          <Pressable
            onPress={() => setSortOrder(sortOrder === 'newest' ? 'oldest' : 'newest')}
            style={[styles.filterChip, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <Text style={styles.filterChipIcon}>⇅</Text>
            <Text style={[styles.filterChipText, { color: themeColors.text }]}>
              {sortOrder === 'newest' ? 'Recientes Primero' : 'Antiguos Primero'}
            </Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* Frosted Glass Search Bar */}
      <View style={styles.searchContainer}>
        <View style={[styles.searchBar, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            placeholder="Buscar por comercio, notas..."
            placeholderTextColor={themeColors.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            style={[styles.searchInput, { color: themeColors.text }]}
          />
          {searchQuery.length > 0 && (
            <Pressable onPress={() => setSearchQuery('')}>
              <Text style={[styles.clearIcon, { color: themeColors.muted }]}>✕</Text>
            </Pressable>
          )}
        </View>
      </View>

      {loading || (!database && !databaseFailed) ? (
        <Text style={[styles.statusText, { color: themeColors.muted }]}>Cargando movimientos...</Text>
      ) : null}
      {error ? (
        <ErrorState colorScheme={activeTheme} message={error} onRetry={retry} />
      ) : null}
      {databaseFailed ? (
        <ErrorState
          colorScheme={activeTheme}
          message="No se pudo abrir la base de datos de este teléfono. Cierra la app y vuelve a abrirla."
        />
      ) : null}
      {/* Main Transactions List grouped by dates */}
      <SectionList<Transaction, TransactionDateGroup>
        keyboardShouldPersistTaps="handled"
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        sections={transactionSections}
        keyExtractor={item => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + 120 },
        ]}
        // Only an answer of the database says that there is nothing.
        ListEmptyComponent={!database || loading || error ? null : hasFilters ? (
          <EmptyState
            actionLabel="Quitar filtros"
            colorScheme={activeTheme}
            icon="search-off"
            message="Ningún movimiento coincide con la búsqueda y los filtros."
            onAction={clearFilters}
            title="Sin resultados"
          />
        ) : (
          <EmptyState
            colorScheme={activeTheme}
            message="Toca el botón + para registrar el primero."
            title="No hay movimientos"
          />
        )}
        renderSectionHeader={({ section }) => (
          <Text style={[styles.dateHeader, { color: themeColors.muted }]}>
            {formatTransactionDateHeader(section.date)}
          </Text>
        )}
        ItemSeparatorComponent={TransactionSeparator}
        renderSectionFooter={({ section }) => (
          <View style={section === transactionSections[transactionSections.length - 1]
            ? styles.lastDateGroupFooter
            : styles.dateGroupFooter} />
        )}
        renderItem={({ item: tx }) => (
          <TransactionCard
            tx={tx}
            isDark={isDark}
            themeColors={themeColors}
            categories={categories}
            accounts={accounts}
            installmentCount={installmentCounts && (installmentCounts.get(tx.id) ?? 1)}
            onEditInstallments={openInstallmentEditor}
            onShowOpTypeDropdown={showOpTypeDropdown}
            onPress={handleCardPress}
          />
        )}
      />

      {/* MODALs: Filtering and manual creation */}
      <MonthPickerModal
        visible={monthModalVisible}
        onClose={() => setMonthModalVisible(false)}
        isDark={isDark}
        themeColors={themeColors}
        months={months}
        selectedMonth={selectedMonth}
        onSelectMonth={setSelectedMonth}
        formatYearMonth={formatYearMonth}
      />

      <AccountPickerModal
        visible={accountModalVisible}
        onClose={() => setAccountModalVisible(false)}
        isDark={isDark}
        themeColors={themeColors}
        accounts={accounts}
        selectedAccount={selectedAccount}
        onSelectAccount={setSelectedAccount}
      />

      <CategoryPickerModal
        visible={categoryModalVisible}
        onClose={() => setCategoryModalVisible(false)}
        isDark={isDark}
        themeColors={themeColors}
        categories={categories}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
      />

      <AddTransactionModal
        visible={addTxModalVisible}
        onClose={closeAddTransactionModal}
        isDark={isDark}
        categories={categories}
        quickCategoryIds={quickCategoryIds}
        accounts={accounts}
        newAmount={newAmount}
        setNewAmount={value => { setNewAmount(value); setAmountTouched(true); }}
        newMerchant={newMerchant}
        setNewMerchant={setNewMerchant}
        newType={newType}
        setNewType={value => { accountChosen.current = false; setNewType(value); }}
        newCategory={newCategory}
        setNewCategory={value => { resetCategoryProposal(value !== ''); setNewCategory(value); }}
        newAccount={newAccount}
        setNewAccount={value => { accountChosen.current = true; setNewAccount(value); }}
        newTargetAccount={newTargetAccount}
        setNewTargetAccount={setNewTargetAccount}
        transferTaxCharged={transferTaxCharged}
        setTransferTaxCharged={setTransferTaxCharged}
        transferTax={previewTransferTax(amountToSave(), editingTransaction ? { amount: editingTransaction.amount, tax: savedTransferTax } : undefined)}
        newCreditCardHint={newCreditCardHint}
        setNewCreditCardHint={value => { accountChosen.current = true; setNewCreditCardHint(value); }}
        newNotes={newNotes}
        newDate={newDate}
        setNewDate={value => { setNewDate(value); setDateTouched(true); }}
        newTime={newTime}
        setNewTime={value => { setNewTime(value); setDateTouched(true); }}
        hasTime={hasTime}
        setHasTime={value => { setHasTime(value); setDateTouched(true); }}
        setNewNotes={setNewNotes}
        newOperationType={newOperationType}
        setNewOperationType={value => { accountChosen.current = true; setNewOperationType(value); }}
        creditInstallmentCount={creditInstallmentCount}
        setCreditInstallmentCount={setCreditInstallmentCount}
        hasInterestFreeInstallments={hasInterestFreeInstallments}
        setHasInterestFreeInstallments={setHasInterestFreeInstallments}
        interestFreeInstallmentCount={interestFreeInstallmentCount}
        setInterestFreeInstallmentCount={setInterestFreeInstallmentCount}
        opTypePickerVisible={opTypePickerVisible}
        setOpTypePickerVisible={setOpTypePickerVisible}
        onCreateCategory={handleCreateCategoryFromTransactionModal}
        onCreateAccount={handleCreateAccount}
        onCreateCreditCard={openCreateCreditCardForm}
        mode={editingTransaction ? 'edit' : 'create'}
        editingDirection={editingTransaction?.direction}
        onClosedCard={accounts.some(account => account.id === editingTransaction?.accountId && account.type === 'creditCard' && account.status !== 'active')}
        pendingCardName={editingTransaction && isSystemAccount({ id: editingTransaction.accountId }) ? editingTransaction.creditCardHint : undefined}
        onSave={handleSaveTransaction}
      />

      <CreditCardFormModal
        form={creditCardFormState}
        mode="create"
        onChange={setCreditCardFormState}
        onClose={closeCreateCreditCardForm}
        onDelete={() => undefined}
        onSave={handleSaveCreditCardFromTransactionModal}
        palette={creditCardPalette}
        saving={savingCreditCard}
        visible={creditCardFormVisible}
      />

      {toConfirm ? (
        <PendingPurchasesSheet
          colorScheme={activeTheme}
          database={database}
          onAssigned={count => {
            closePendingPurchases();
            onForceRefresh();
            loadMissingCardAlerts().catch(noticeError => console.error('Error reading the card notices:', noticeError));
            Toast.show({ type: 'success', text1: 'Compras asociadas', text2: `${count} en «${toConfirm.card.name}».` });
          }}
          onClose={closePendingPurchases}
          request={toConfirm}
        />
      ) : null}

      <Modal
        animationType="fade"
        onRequestClose={() => setNotificationsVisible(false)}
        transparent
        visible={notificationsVisible}>
        <Pressable style={styles.notificationOverlay} onPress={() => setNotificationsVisible(false)}>
          <Pressable
            onPress={event => event.stopPropagation()}
            style={[styles.notificationSheet, { backgroundColor: themeColors.background, borderColor: themeColors.border }]}>
            <View style={styles.notificationHeader}>
              <Text style={[styles.notificationTitle, { color: themeColors.text }]}>Notificaciones</Text>
              <Pressable onPress={() => setNotificationsVisible(false)} style={[styles.notificationClose, { borderColor: themeColors.border }]}>
                <Text style={[styles.notificationCloseText, { color: themeColors.muted }]}>x</Text>
              </Pressable>
            </View>
            {missingCardAlerts.length === 0 ? (
              <Text style={[styles.notificationEmpty, { color: themeColors.muted }]}>
                No hay compras con tarjeta pendiente.
              </Text>
            ) : (
              missingCardAlerts.map(alert => (
                <Pressable
                  key={alert.id}
                  disabled={savingCreditCard}
                  onPress={() => openMissingCardAlert(alert)}
                  style={[styles.notificationCard, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
                  <View style={styles.notificationIcon}>
                    <Text style={[styles.notificationIconText, { color: themeColors.primary }]}>TC</Text>
                  </View>
                  <View style={styles.notificationTextBlock}>
                    <Text style={[styles.notificationCardTitle, { color: themeColors.text }]}>
                      {alert.creditCardName}
                    </Text>
                    <Text style={[styles.notificationCardBody, { color: themeColors.muted }]}>
                      Se registraron compras con este nombre sin tarjeta. Toca para revisarlas o crear su tarjeta. Si ya la tienes con otro nombre, edita el movimiento y elígela.
                    </Text>
                  </View>
                </Pressable>
              ))
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <OpTypePickerModal
        visible={opTypePickerVisible}
        onClose={() => setOpTypePickerVisible(false)}
        isDark={isDark}
        themeColors={themeColors}
        newOperationType={newOperationType}
        onSelectOpType={setNewOperationType}
      />

      <InlineOpTypeModal
        tx={selectedTxForOpType}
        operationType={selectedTxForOpType ? getOperationType(selectedTxForOpType, accounts) : undefined}
        onClose={() => setSelectedTxForOpType(null)}
        isDark={isDark}
        themeColors={themeColors}
        onSelectOpType={handleUpdateTransactionOpType}
      />

      <InstallmentPickerModal
        tx={selectedTxForInstallments}
        onClose={() => guard.leave(installmentsHaveDraft, () => {
          setSelectedTxForInstallments(null);
          resetInstallmentForm();
        })}
        isDark={isDark}
        themeColors={themeColors}
        installmentCount={creditInstallmentCount}
        onChangeInstallmentCount={setCreditInstallmentCount}
        hasInterestFreeInstallments={hasInterestFreeInstallments}
        onChangeHasInterestFreeInstallments={setHasInterestFreeInstallments}
        interestFreeInstallmentCount={interestFreeInstallmentCount}
        onChangeInterestFreeInstallmentCount={setInterestFreeInstallmentCount}
        onSave={handleSaveInstallmentDetails}
      />

      <CategorizationModal
        visible={categorizationModalVisible}
        onClose={() => setCategorizationModalVisible(false)}
        tx={selectedTxForCategorization}
        transferRoute={selectedTxForCategorization?.type === 'internalTransfer'
          ? [selectedTxForCategorization.accountId, selectedTxForCategorization.targetAccountId]
            .map(id => accounts.find(account => account.id === id))
            .map(account => `${account?.name ?? 'Cuenta'}${account && account.status !== 'active' ? ' (cerrada)' : ''}`).join(' → ') : undefined}
        isDark={isDark}
        themeColors={themeColors}
        categories={categories}
        onSelectCategory={handleSelectCategory}
        onDeleteTransaction={handleDeleteTransaction}
        onCreateCategory={handleCreateCategory}
        onEditTransaction={openEditTransactionForm}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  accText: {
    fontSize: 12,
    fontWeight: '500',
  },
  activityLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  activitySummary: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  avatarContainer: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 18,
    borderWidth: 1,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  avatarText: {
    color: '#bbc3ff',
    fontSize: 13,
    fontWeight: '800',
  },
  balanceContainer: {
    alignItems: 'flex-end',
  },
  balanceLabel: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  balanceValue: {
    color: '#00e475',
    fontSize: 20,
    fontWeight: '800',
  },
  bellButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 18,
    borderWidth: 1,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  bellIcon: {
    fontSize: 16,
  },
  bellIndicator: {
    backgroundColor: '#00e475',
    borderRadius: 4,
    height: 8,
    position: 'absolute',
    right: 9,
    top: 9,
    width: 8,
  },
  notificationCard: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 12,
    padding: 14,
  },
  notificationCardBody: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
    marginTop: 2,
  },
  notificationCardTitle: {
    fontSize: 16,
    fontWeight: '900',
  },
  notificationClose: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  notificationCloseText: {
    fontSize: 14,
    fontWeight: '900',
  },
  notificationEmpty: {
    fontSize: 14,
    fontWeight: '800',
    paddingVertical: 18,
    textAlign: 'center',
  },
  notificationHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  notificationIcon: {
    alignItems: 'center',
    backgroundColor: 'rgba(187, 195, 255, 0.12)',
    borderRadius: 20,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  notificationIconText: {
    fontSize: 12,
    fontWeight: '900',
  },
  notificationOverlay: {
    alignItems: 'center',
    backgroundColor: 'rgba(5, 4, 8, 0.72)',
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  notificationSheet: {
    borderRadius: 24,
    borderWidth: 1,
    gap: 14,
    maxWidth: 520,
    padding: 18,
    width: '100%',
  },
  notificationTextBlock: {
    flex: 1,
    minWidth: 0,
  },
  notificationTitle: {
    fontSize: 20,
    fontWeight: '900',
  },
  catBadge: {
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  catBadgeText: {
    fontSize: 9,
    fontWeight: '800',
  },
  catEmoji: {
    fontSize: 16,
  },
  catIconContainer: {
    alignItems: 'center',
    borderRadius: 15,
    borderWidth: 1,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  chevronDown: {
    fontSize: 11,
    marginLeft: 3,
  },
  clearIcon: {
    fontSize: 14,
    padding: 6,
  },
  dateGroupFooter: {
    // Preserve the previous 20px group margin plus the 18px list gap.
    height: 38,
  },
  dateHeader: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 12,
    paddingHorizontal: 6,
  },
  filterChip: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    height: 36,
    paddingHorizontal: 12,
  },
  filterChipIcon: {
    fontSize: 13,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  filtersContainer: {
    height: 46,
    paddingHorizontal: 14,
  },
  filtersScrollContent: {
    alignItems: 'center',
    gap: 8,
    paddingRight: 24,
  },
  formContainer: {
    gap: 16,
    paddingBottom: 32,
  },
  formHorizonList: {
    flexDirection: 'row',
    marginVertical: 4,
  },
  formInput: {
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 14,
    fontWeight: '600',
    height: 48,
    paddingHorizontal: 14,
  },
  formInputLarge: {
    borderRadius: 12,
    borderWidth: 1,
    fontSize: 14,
    fontWeight: '600',
    height: 80,
    paddingHorizontal: 14,
    paddingTop: 10,
    textAlignVertical: 'top',
  },
  formDropdownTrigger: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    height: 48,
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  formToggle: {
    flexDirection: 'row',
    gap: 10,
  },
  glassModal: {
    borderRadius: 24,
    borderWidth: 1,
    maxHeight: '60%',
    padding: 20,
    width: SCREEN_WIDTH * 0.85,
  },
  glassModalLarge: {
    borderRadius: 28,
    borderWidth: 1,
    maxHeight: '90%',
    padding: 22,
    width: SCREEN_WIDTH * 0.9,
  },
  glowContainer: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  greenGlow: {
    backgroundColor: 'rgba(0, 228, 117, 0.10)',
    borderRadius: 180,
    height: 360,
    position: 'absolute',
    right: -100,
    top: 250,
    width: 360,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  headerLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  horizonChip: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    marginRight: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  horizonChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  lastDateGroupFooter: {
    height: 20,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  transactionSeparator: {
    height: 12,
  },
  purpleGlow: {
    backgroundColor: 'rgba(205, 189, 255, 0.12)',
    borderRadius: 200,
    height: 400,
    left: -120,
    position: 'absolute',
    top: -50,
    width: 400,
  },
  screen: {
    flex: 1,
  },
  searchBar: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    height: 44,
    paddingHorizontal: 12,
  },
  searchContainer: {
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  searchIcon: {
    fontSize: 14,
    marginRight: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    height: '100%',
    padding: 0,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: '800',
    lineHeight: 28,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '800',
    paddingHorizontal: 20,
    paddingVertical: 4,
    textAlign: 'center',
  },
});
