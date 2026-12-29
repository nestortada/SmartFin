import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Toast from 'react-native-toast-message';

import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { SQLiteCommandFailure } from '../../../database/atomicSQLite';
import { bottomNavigationTop, Button, EmptyState, ErrorState, Icon, SegmentedControl } from '../../../shared/components';
import { colors, shape, spacing, typography } from '../../../shared/theme';
import { useCopAmountEdit, useHasDraft, useWriteGuard } from '../../../shared/hooks';
import { formatExactCopAmountInput, hasTooManyCopDecimals, parseCopAmountDraft } from '../../../shared/utils/copAmountInput';
import { TOO_MANY_DECIMALS_MESSAGE } from '../../../shared/utils/copAmountValidation';
import { formatCurrency } from '../../../shared/utils/formatCurrency';
import { bogotaToday } from '../../../shared/utils/transactionDate';
import type { Account } from '../../accounts';
import type { AppTheme } from '../../settings';
import { useCreditCardsOverview } from '../hooks';
import {
  createSqliteCreditCardRepository,
} from '../repositories';
import { createSqliteAccountRepository } from '../../accounts/repositories/sqliteAccountRepository';
import { createSqliteTransactionRepository } from '../../transactions/repositories/sqliteTransactionRepository';
import type { CreditCardSummary } from '../types';
import {
  INVALID_CARD_DAY_MESSAGE,
  closeCreditCardWithReconciliation,
  isPaymentSourceAccount,
  readPendingPurchasesForCard,
  registerCreditCardPayment,
  saveCreditCardWithAssociations,
} from '../useCases';
import { CreditCardFormModal } from './components/CreditCardFormModal';
import { CreditCardCarousel } from './components/CreditCardCarousel';
import {
  CreditCardDatesCard,
  CreditCardLimitCard,
  InstallmentsSection,
  MinimumPaymentCard,
  StatementTransactionsSection,
} from './components/CreditCardInsightCards';
import {
  CreditCardPaymentAction,
  CreditCardPaymentModal,
} from './components/CreditCardPayment';
import { CreditCardStatementCard } from './components/CreditCardStatementCard';
import { PendingPurchasesSheet, type PendingPurchasesRequest } from './components/PendingPurchasesSheet';
import { CreditCardsLoadingState } from './components/CreditCardsScreenStates';
import {
  EMPTY_FORM_STATE,
  type CreditCardFormMode,
  type CreditCardFormState,
} from './creditCardUiTypes';
import { creditCardsPalettes } from './creditCardsPalette';
import {
  formatCreditLimitInput,
  formStateFromCard,
  hasInvalidCardDay,
  toFormInput,
} from './creditCardFormatters';

type CreditCardsScreenProps = {
  activeTheme: AppTheme;
  database?: SmartFinSQLiteDatabase;
  databaseFailed?: boolean;
  /** Card selected when the screen opens; the first one if it is missing or not active. */
  initialCardId?: string;
  onOpenDebitCards?: () => void;
  refreshKey?: number;
};

export function CreditCardsScreen({
  activeTheme,
  database,
  databaseFailed = false,
  initialCardId,
  onOpenDebitCards,
  refreshKey = 0,
}: CreditCardsScreenProps) {
  const insets = useSafeAreaInsets();
  const theme = colors[activeTheme];
  // Only for the two forms, which are not migrated yet (4.6D, PR 3 and 4).
  const palette = creditCardsPalettes[activeTheme];
  const [localRefreshKey, setLocalRefreshKey] = useState(0);
  const { error, loading: reading, overview } = useCreditCardsOverview(database, refreshKey + localRefreshKey);
  const loading = reading || (!database && !databaseFailed);
  const [selectedCardId, setSelectedCardId] = useState(initialCardId);
  const [formMode, setFormMode] = useState<CreditCardFormMode>('create');
  const [formCardId, setFormCardId] = useState<string>();
  const formAccount = useRef<Account | undefined>(undefined);
  const formMonthlyRate = useRef<number | null | undefined>(undefined);
  const formShownRate = useRef<string | undefined>(undefined);
  const askingToClose = useRef(false);
  const [formState, setFormState] = useState<CreditCardFormState>(EMPTY_FORM_STATE);
  const [isFormVisible, setIsFormVisible] = useState(false);
  const [toConfirm, setToConfirm] = useState<PendingPurchasesRequest>();
  const [paymentAccounts, setPaymentAccounts] = useState<Account[]>([]);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const editPaymentAmount = useCopAmountEdit(paymentAmount);
  // 6B.3: the debt captured when the user explicitly chose "Pagar deuda total"; undefined = partial.
  const [paymentFullDebt, setPaymentFullDebt] = useState<number>();
  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [paymentSourceAccountId, setPaymentSourceAccountId] = useState<string>();
  const [payingCard, setPayingCard] = useState(false);
  const paymentSubmission = useRef<'idle' | 'running' | 'confirmed' | 'unknown'>('idle');
  const [savingCard, setSavingCard] = useState(false);
  const guard = useWriteGuard();
  const cardSubmission = useRef<'idle' | 'running' | 'confirmed' | 'unknown'>('idle');

  useEffect(() => {
    if (overview.cards.length === 0) {
      // While the cards load, or if they cannot be read, there is nothing to compare the selection with.
      if (!loading && !error) setSelectedCardId(undefined);
      return;
    }

    if (!selectedCardId || !overview.cards.some(card => card.account.id === selectedCardId)) {
      setSelectedCardId(overview.cards[0]?.account.id);
    }
  }, [error, loading, overview.cards, selectedCardId]);

  const selectedCard = useMemo(
    () => overview.cards.find(card => card.account.id === selectedCardId) ?? overview.cards[0],
    [overview.cards, selectedCardId],
  );

  const formHasDraft = useHasDraft(isFormVisible, formState);
  const paymentHasDraft = useHasDraft(paymentModalVisible, [paymentAmount, paymentSourceAccountId, paymentDate]);

  const refreshCards = () => setLocalRefreshKey(current => current + 1);

  const openCreateForm = () => {
    if (cardSubmission.current === 'confirmed') cardSubmission.current = 'idle';
    setFormMode('create');
    setFormCardId(undefined);
    formAccount.current = undefined;
    formMonthlyRate.current = undefined;
    formShownRate.current = undefined;
    setFormState(EMPTY_FORM_STATE);
    setIsFormVisible(true);
  };

  const openEditForm = (card: CreditCardSummary) => {
    if (cardSubmission.current === 'confirmed') cardSubmission.current = 'idle';
    setSelectedCardId(card.account.id);
    setFormMode('edit');
    setFormCardId(card.account.id);
    formAccount.current = card.account;
    formMonthlyRate.current = card.minimumPaymentSimulation?.monthlyInterestRate ?? null;
    const form = formStateFromCard(card);
    formShownRate.current = form.annualEffectiveInterestRate;
    setFormState(form);
    setIsFormVisible(true);
  };

  const handleCardPress = (card: CreditCardSummary) => {
    if (card.account.id !== selectedCard?.account.id) {
      setSelectedCardId(card.account.id);
      return;
    }

    openEditForm(card);
  };

  const closeForm = () => guard.leave(formHasDraft, () => setIsFormVisible(false));

  const handleSaveCard = async () => {
    if (cardSubmission.current === 'running' || cardSubmission.current === 'confirmed') return;
    if (cardSubmission.current === 'unknown') {
      Alert.alert('SmartFin', 'El resultado es desconocido. Verifica la tarjeta antes de repetir la operación.');
      return;
    }
    if (!database) {
      Alert.alert('SmartFin', 'La base de datos local no está disponible.');
      return;
    }

    if (hasTooManyCopDecimals(formState.creditLimit) || hasTooManyCopDecimals(formState.managementFee)) {
      Alert.alert('SmartFin', TOO_MANY_DECIMALS_MESSAGE);
      return;
    }

    if (hasInvalidCardDay(formState)) {
      Alert.alert('SmartFin', INVALID_CARD_DAY_MESSAGE);
      return;
    }

    const input = toFormInput(formState, formCardId, formShownRate.current);
    if (!input.name) {
      Alert.alert('SmartFin', 'Ingresa el nombre de la tarjeta.');
      return;
    }

    cardSubmission.current = 'running';
    setSavingCard(true);
    let confirmed = false;
    try {
      const repository = createSqliteCreditCardRepository(database);
      const { account: savedAccount, associatedCount, similarPurchases } = await guard.write(() => saveCreditCardWithAssociations({
        repository, input, existingAccount: formAccount.current, expectedMonthlyInterestRate: formMonthlyRate.current,
      }), database);
      confirmed = true;
      cardSubmission.current = 'confirmed';
      setSelectedCardId(savedAccount.id);
      refreshCards();
      setIsFormVisible(false);
      if (similarPurchases.length > 0) setToConfirm({ card: savedAccount, purchases: similarPurchases });
      if (associatedCount > 0) {
        Toast.show({
          type: 'success',
          text1: 'Movimientos asociados',
          text2: `${associatedCount} movimiento${associatedCount === 1 ? '' : 's'} pendiente${associatedCount === 1 ? '' : 's'} se vinculó a la tarjeta.`,
        });
      }
    } catch (saveError) {
      if (!confirmed) cardSubmission.current = saveError instanceof SQLiteCommandFailure ? 'unknown' : 'idle';
      Alert.alert(
        'SmartFin',
        confirmed ? 'La tarjeta quedó guardada. No se pudo mostrar su confirmación.'
          : saveError instanceof Error ? saveError.message : 'No se pudo guardar la tarjeta.',
      );
    } finally {
      setSavingCard(false);
    }
  };

  /** Purchases without a card that look like this one: closing it leaves them there. It informs and never blocks. */
  const pendingPurchasesNotice = async (): Promise<string> => {
    if (!database || !formAccount.current) return '';
    try {
      const { named, similar } = await readPendingPurchasesForCard({
        account: formAccount.current,
        accountRepository: createSqliteAccountRepository(database),
        transactionRepository: createSqliteTransactionRepository(database),
      });
      const count = [...named, ...similar].filter(purchase => purchase.status !== 'cancelled').length;
      if (count === 0) return '';
      return count === 1 ? ' Hay 1 compra por clasificar que puede ser de esta tarjeta: seguirá sin tarjeta.'
        : ` Hay ${count} compras por clasificar que pueden ser de esta tarjeta: seguirán sin tarjeta.`;
    } catch {
      return ' No se pudo comprobar si tiene compras por clasificar.';
    }
  };

  const handleDeleteCard = async () => {
    if (!database || !formCardId || askingToClose.current) {
      return;
    }

    askingToClose.current = true;
    const notice = await pendingPurchasesNotice();
    askingToClose.current = false;

    Alert.alert('Eliminar tarjeta', `La tarjeta se ocultará de tus tarjetas activas.${notice}`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          if (cardSubmission.current === 'running' || cardSubmission.current === 'confirmed') return;
          if (cardSubmission.current === 'unknown') {
            Alert.alert('SmartFin', 'El resultado es desconocido. Verifica la tarjeta antes de repetir la operación.');
            return;
          }
          cardSubmission.current = 'running';
          let confirmed = false;
          setSavingCard(true);
          try {
            await guard.write(() => closeCreditCardWithReconciliation({
              repository: createSqliteCreditCardRepository(database), accountId: formCardId,
              expectedAccount: formAccount.current,
            }), database);
            confirmed = true;
            cardSubmission.current = 'confirmed';
            setSelectedCardId(undefined);
            refreshCards();
            setIsFormVisible(false);
          } catch (deleteError) {
            if (!confirmed) cardSubmission.current = deleteError instanceof SQLiteCommandFailure ? 'unknown' : 'idle';
            Alert.alert(
              'SmartFin',
              confirmed ? 'La tarjeta quedó cerrada. Actualiza la vista.'
                : deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar la tarjeta.',
            );
          } finally {
            setSavingCard(false);
          }
        },
      },
    ]);
  };

  const openPaymentModal = async () => {
    if (!database || !selectedCard) {
      return;
    }

    if (selectedCard.usedCredit <= 0) {
      Alert.alert('SmartFin', 'Esta tarjeta no tiene saldo pendiente por pagar.');
      return;
    }

    try {
      const accountRepository = createSqliteAccountRepository(database);
      const accounts = await accountRepository.getAccounts();
      // Same rule as registerCreditCardPayment, so the list never offers a source it would reject (D-F3).
      const sourceAccounts = accounts.filter(isPaymentSourceAccount);

      if (sourceAccounts.length === 0) {
        Alert.alert('SmartFin', 'Crea una cuenta débito o de ahorro para registrar el pago.');
        return;
      }

      setPaymentAccounts(sourceAccounts);
      setPaymentSourceAccountId(current =>
        current && sourceAccounts.some(account => account.id === current)
          ? current
          : sourceAccounts[0]?.id,
      );
      // A debt with cents is not prefilled rounded: a rounded partial payment would leave the cents unpaid.
      setPaymentAmount(Number.isInteger(selectedCard.usedCredit)
        ? formatCreditLimitInput(String(selectedCard.usedCredit))
        : '');
      setPaymentFullDebt(undefined);
      // Fixed when the form opens: what is saved is the day shown, even past midnight.
      setPaymentDate(bogotaToday());
      if (paymentSubmission.current === 'confirmed') paymentSubmission.current = 'idle';
      setPaymentModalVisible(true);
    } catch (loadError) {
      Alert.alert(
        'SmartFin',
        loadError instanceof Error ? loadError.message : 'No se pudieron cargar las cuentas origen.',
      );
    }
  };

  const selectFullDebtPayment = () => {
    if (!selectedCard || payingCard) return;
    const exactText = formatExactCopAmountInput(selectedCard.usedCredit);
    if (!exactText) {
      Alert.alert('SmartFin', 'La deuda tiene fracciones inferiores a un centavo y no puede liquidarse con exactitud.');
      return;
    }
    setPaymentFullDebt(selectedCard.usedCredit);
    setPaymentAmount(exactText);
  };

  const changePaymentAmount = (value: string) => {
    // Typing any amount is a partial payment, even if it equals the debt.
    setPaymentFullDebt(undefined);
    setPaymentAmount(editPaymentAmount(value));
  };

  const closePaymentModal = () => guard.leave(paymentHasDraft, () => setPaymentModalVisible(false));

  const handleRegisterPayment = async () => {
    if (paymentSubmission.current === 'running' || paymentSubmission.current === 'confirmed') return;
    if (paymentSubmission.current === 'unknown') {
      Alert.alert('SmartFin', 'El resultado del pago es desconocido. Verifica su estado antes de registrar otro pago.');
      return;
    }
    if (!database || !selectedCard) {
      return;
    }

    const fullDebt = paymentFullDebt !== undefined;
    if (!fullDebt && hasTooManyCopDecimals(paymentAmount)) {
      Alert.alert('SmartFin', TOO_MANY_DECIMALS_MESSAGE);
      return;
    }
    const amount = fullDebt ? paymentFullDebt : parseCopAmountDraft(paymentAmount);
    if (!paymentSourceAccountId || amount <= 0) {
      Alert.alert('SmartFin', 'Selecciona una cuenta origen e ingresa un monto válido.');
      return;
    }

    paymentSubmission.current = 'running';
    setPayingCard(true);
    let confirmed = false;
    try {
      const result = await guard.write(() => registerCreditCardPayment({
        accountId: selectedCard.account.id,
        accountRepository: createSqliteAccountRepository(database),
        amount,
        creditCardRepository: createSqliteCreditCardRepository(database),
        paymentDate: paymentDate.trim(),
        settlement: fullDebt ? 'fullDebt' : 'partial',
        sourceAccountId: paymentSourceAccountId,
        transactionRepository: createSqliteTransactionRepository(database),
      }), database);

      confirmed = true;
      paymentSubmission.current = 'confirmed';
      setPaymentModalVisible(false);
      refreshCards();
      Toast.show({
        type: 'success',
        text1: 'Pago registrado',
        text2: `Se restauró ${formatCurrency(result.paidAmount, selectedCard.account.currency)} de cupo disponible.`,
      });
    } catch (paymentError) {
      const unknown = paymentError instanceof SQLiteCommandFailure && paymentError.result.status === 'unknown';
      if (!confirmed) paymentSubmission.current = unknown ? 'unknown' : 'idle';
      Alert.alert(
        'SmartFin',
        confirmed ? 'El pago quedó guardado. No se pudo mostrar su confirmación.'
          : paymentError instanceof Error ? paymentError.message : 'No se pudo registrar el pago.',
      );
    } finally {
      setPayingCard(false);
    }
  };

  return (
    // The inset is outside the scroll: the content never passes under the clock and the icons.
    <View style={[styles.screen, { backgroundColor: theme.surface, paddingTop: insets.top }]}>
      <StatusBar backgroundColor={theme.surface} barStyle={activeTheme === 'dark' ? 'light-content' : 'dark-content'} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomNavigationTop(insets.bottom) + 88 },
        ]}
        style={styles.scrollView}>
        <Text accessibilityRole="header" style={[typography.headlineMedium, { color: theme.onSurface }]}>Tarjetas</Text>
        {onOpenDebitCards ? (
          <SegmentedControl
            colorScheme={activeTheme}
            onSelect={onOpenDebitCards}
            options={[{ id: 'credit', label: 'Crédito' }, { id: 'debit', label: 'Débito' }]}
            selected="credit"
          />
        ) : null}
        {/* A reload after saving keeps what is shown, so nothing jumps. */}
        {loading && !selectedCard ? <CreditCardsLoadingState colorScheme={activeTheme} /> : null}
        {databaseFailed ? (
          <ErrorState
            colorScheme={activeTheme}
            message="No se pudo abrir la base de datos de este teléfono. Cierra la app y vuelve a abrirla."
          />
        ) : error ? (
          <ErrorState
            colorScheme={activeTheme}
            message="No se pudieron leer tus tarjetas. Tus datos no cambiaron."
            onRetry={refreshCards}
          />
        ) : !loading && !selectedCard ? (
          <EmptyState
            actionLabel="Agregar tarjeta de crédito"
            colorScheme={activeTheme}
            icon="credit-card"
            message="Agrega una tarjeta para ver su cupo, sus cuotas y sus pagos."
            onAction={openCreateForm}
            title="No hay tarjetas activas"
          />
        ) : null}

        {overview.cards.length > 0 ? (
          <CreditCardCarousel
            cards={overview.cards}
            colorScheme={activeTheme}
            onAddCard={openCreateForm}
            onCardPress={handleCardPress}
            selectedCardId={selectedCard?.account.id}
          />
        ) : null}

        {selectedCard ? (
          <>
            <Button
              colorScheme={activeTheme}
              icon="edit"
              label={`Editar ${selectedCard.account.name}`}
              onPress={() => openEditForm(selectedCard)}
              variant="secondary"
            />
            <CreditCardLimitCard card={selectedCard} colorScheme={activeTheme} />
            <CreditCardPaymentAction
              card={selectedCard}
              colorScheme={activeTheme}
              onPress={openPaymentModal}
              saving={payingCard}
            />
            <CreditCardDatesCard card={selectedCard} colorScheme={activeTheme} />
            <CreditCardStatementCard card={selectedCard} colorScheme={activeTheme} />
            <MinimumPaymentCard card={selectedCard} colorScheme={activeTheme} />
            {/* The key returns both lists to their first rows when the card changes. */}
            <React.Fragment key={selectedCard.account.id}>
              <InstallmentsSection card={selectedCard} colorScheme={activeTheme} />
              <StatementTransactionsSection card={selectedCard} colorScheme={activeTheme} />
            </React.Fragment>
          </>
        ) : null}
      </ScrollView>

      <Pressable
        accessibilityLabel="Agregar tarjeta de crédito"
        accessibilityRole="button"
        onPress={openCreateForm}
        style={[
          styles.fab,
          {
            bottom: bottomNavigationTop(insets.bottom) + spacing.lg,
            backgroundColor: theme.primary,
          },
        ]}>
        <Icon color="onPrimary" colorScheme={activeTheme} name="add" />
      </Pressable>

      <CreditCardFormModal
        form={formState}
        mode={formMode}
        onChange={setFormState}
        onClose={closeForm}
        onDelete={handleDeleteCard}
        onSave={handleSaveCard}
        palette={palette}
        saving={savingCard}
        visible={isFormVisible}
      />

      <CreditCardPaymentModal
        accounts={paymentAccounts}
        amount={paymentAmount}
        card={selectedCard}
        date={paymentDate}
        fullDebtSelected={paymentFullDebt !== undefined}
        onAmountChange={changePaymentAmount}
        onClose={closePaymentModal}
        onDateChange={setPaymentDate}
        onSave={handleRegisterPayment}
        onSelectAccount={setPaymentSourceAccountId}
        onSelectFullDebt={selectFullDebtPayment}
        palette={palette}
        saving={payingCard}
        selectedAccountId={paymentSourceAccountId}
        visible={paymentModalVisible}
      />
      {toConfirm ? (
        <PendingPurchasesSheet
          colorScheme={activeTheme}
          database={database}
          onAssigned={count => {
            setToConfirm(undefined);
            refreshCards();
            Toast.show({ type: 'success', text1: 'Compras asociadas', text2: `${count} en «${toConfirm.card.name}».` });
          }}
          onClose={() => setToConfirm(undefined)}
          request={toConfirm}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { alignSelf: 'center', gap: spacing.lg, maxWidth: 520, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, width: '100%' },
  fab: {
    alignItems: 'center',
    borderRadius: shape.large,
    elevation: 6,
    height: 56,
    justifyContent: 'center',
    position: 'absolute',
    right: spacing.lg,
    width: 56,
    zIndex: 40,
  },
  screen: { flex: 1 },
  scrollView: { flex: 1 },
});
