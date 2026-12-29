import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { bottomNavigationTop, EmptyState, ErrorState, Icon, SegmentedControl } from '../../../shared/components';
import { colors, shape, spacing } from '../../../shared/theme';
import { useHasDraft, useWriteGuard } from '../../../shared/hooks';
import { hasTooManyCopDecimals } from '../../../shared/utils/copAmountInput';
import { TOO_MANY_DECIMALS_MESSAGE } from '../../../shared/utils/copAmountValidation';
import { formatCurrency } from '../../../shared/utils/formatCurrency';
import type { AppTheme } from '../../settings';
import type { TransactionsInitialDraft } from '../../transactions/ui/TransactionsScreen';
import { useDebitCardsOverview } from '../hooks';
import { createSqliteAccountRepository } from '../repositories';
import {
  deleteDebitCard,
  saveDebitCardFromForm,
} from '../useCases';
import {
  DebitCardManageActions,
  DebitCardQuickActions,
} from './components/DebitCardActions';
import { DebitCardFormModal } from './components/DebitCardFormModal';
import {
  debitCardFormFromAccount,
  EMPTY_DEBIT_CARD_FORM,
  toDebitCardFormInput,
  type DebitCardFormState,
} from './debitCardForm';
import {
  MonthlyAnalysis,
  MovementList,
  RecurringIncomeCard,
  WeeklyTrend,
} from './components/DebitCardInsights';
import { DEBIT_CARD_GAP, DEBIT_CARD_INTERVAL, DebitCardPreview } from './components/DebitCardPreview';
import {
  DebitCardsHeader,
  DebitCardsLoadingState,
} from './components/DebitCardsScreenStates';

type DebitCardsScreenProps = {
  activeTheme: AppTheme;
  database?: SmartFinSQLiteDatabase;
  databaseFailed?: boolean;
  onOpenCreditCards?: () => void;
  onOpenSettings: () => void;
  onOpenTransactionsDraft: (draft: TransactionsInitialDraft) => void;
  refreshKey?: number;
  /** The screen opens with the form of a new account. */
  startWithForm?: boolean;
};

export function DebitCardsScreen({
  activeTheme,
  database,
  databaseFailed = false,
  onOpenCreditCards,
  onOpenSettings,
  onOpenTransactionsDraft,
  refreshKey = 0,
  startWithForm = false,
}: DebitCardsScreenProps) {
  const insets = useSafeAreaInsets();
  const theme = colors[activeTheme];
  const [localRefreshKey, setLocalRefreshKey] = useState(0);
  const { error, loading: reading, overview } = useDebitCardsOverview(database, refreshKey + localRefreshKey);
  const loading = reading || (!database && !databaseFailed);
  const failed = databaseFailed || Boolean(error);
  const hasCards = overview.cards.length > 0;
  const [selectedCardId, setSelectedCardId] = useState<string>();
  const [formVisible, setFormVisible] = useState(startWithForm);
  const [formSaving, setFormSaving] = useState(false);
  const savingRef = useRef(false);
  const guard = useWriteGuard();
  const [formInput, setFormInput] = useState<DebitCardFormState>(EMPTY_DEBIT_CARD_FORM);
  const formHasDraft = useHasDraft(formVisible, formInput);

  // Without a listed selection the first card counts; a new account keeps its id until the reload lists it.
  const selectedCard = useMemo(
    () => overview.cards.find(card => card.account.id === selectedCardId) ?? overview.cards[0],
    [overview.cards, selectedCardId],
  );

  // The actions below the rail use the selected card, so the selected card is always the one in view: sliding selects it,
  // and selecting it any other way (tap, save, delete) slides to it.
  const railRef = useRef<FlatList>(null);
  const railIndex = useRef(0);
  const railTarget = useRef<number | undefined>(undefined);
  const selectedIndex = overview.cards.findIndex(card => card.account.id === selectedCard?.account.id);

  useEffect(() => {
    if (selectedIndex < 0) {
      // Without cards the rail is unmounted, and it comes back at the start.
      railIndex.current = 0;
      railTarget.current = undefined;
      return;
    }
    if (selectedIndex === railIndex.current) return;
    railIndex.current = selectedIndex;
    railTarget.current = selectedIndex;
    railRef.current?.scrollToOffset({ animated: true, offset: selectedIndex * DEBIT_CARD_INTERVAL });
  }, [selectedIndex]);

  const handleRailScroll = (offset: number) => {
    const index = Math.min(Math.max(Math.round(offset / DEBIT_CARD_INTERVAL), 0), overview.cards.length - 1);
    // The scroll started by the effect above passes over other cards without selecting them.
    if (railTarget.current !== undefined) {
      if (index === railTarget.current) railTarget.current = undefined;
      return;
    }
    if (index === railIndex.current) return;
    railIndex.current = index;
    setSelectedCardId(overview.cards[index]?.account.id);
  };

  const refreshCards = () => setLocalRefreshKey(current => current + 1);

  const openDraft = (action: TransactionsInitialDraft['action']) => {
    if (!selectedCard) {
      return;
    }

    onOpenTransactionsDraft({
      accountId: selectedCard.account.id,
      action,
    });
  };

  const openCreateForm = () => {
    setFormInput(EMPTY_DEBIT_CARD_FORM);
    setFormVisible(true);
  };

  const openEditForm = () => {
    if (!selectedCard) {
      return;
    }

    setFormInput(debitCardFormFromAccount(selectedCard.account));
    setFormVisible(true);
  };

  const handleSaveDebitCard = async () => {
    // A ref, not the state: two presses before the next render must not start two saves.
    if (savingRef.current) {
      return;
    }
    if (!database) {
      Alert.alert('SmartFin', 'La base de datos local no está disponible.');
      return;
    }

    if (hasTooManyCopDecimals(formInput.balanceText)
      || (formInput.incomeFrequency !== 'none' && hasTooManyCopDecimals(formInput.incomeAmountText))) {
      Alert.alert('SmartFin', TOO_MANY_DECIMALS_MESSAGE);
      return;
    }

    savingRef.current = true;
    setFormSaving(true);
    try {
      const savedAccount = await guard.write(() => saveDebitCardFromForm(
        createSqliteAccountRepository(database),
        toDebitCardFormInput(formInput),
      ), database);
      setSelectedCardId(savedAccount.id);
      setFormVisible(false);
      refreshCards();
    } catch (saveError) {
      Alert.alert(
        'SmartFin',
        saveError instanceof Error ? saveError.message : 'No se pudo guardar la cuenta.',
      );
    } finally {
      savingRef.current = false;
      setFormSaving(false);
    }
  };

  const handleDeleteDebitCard = () => {
    if (!database || !selectedCard) {
      return;
    }
    const { amount, currency } = selectedCard.account.balance;
    const notice = amount === 0 ? ''
      : ` Su saldo de ${formatCurrency(amount, currency)} dejará de contar en tu dinero disponible y en tu patrimonio.`;

    Alert.alert(
      `Eliminar ${selectedCard.account.name}`,
      `La cuenta se ocultará de tus cuentas activas. Sus movimientos históricos se conservan.${notice}`,
      [
        { style: 'cancel', text: 'Cancelar' },
        {
          onPress: async () => {
            try {
              await guard.write(() => deleteDebitCard(
                createSqliteAccountRepository(database),
                selectedCard.account.id,
              ), database);
              setSelectedCardId(undefined);
              refreshCards();
            } catch (deleteError) {
              Alert.alert(
                'SmartFin',
                deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar la cuenta.',
              );
            }
          },
          style: 'destructive',
          text: 'Eliminar',
        },
      ],
    );
  };

  return (
    // The inset is outside the scroll: the content never passes under the clock and the icons.
    <View style={[styles.screen, { backgroundColor: theme.surface, paddingTop: insets.top }]}>
      <StatusBar backgroundColor={theme.surface} barStyle={activeTheme === 'dark' ? 'light-content' : 'dark-content'} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomNavigationTop(insets.bottom) + spacing.xl }]}
        style={styles.scrollView}>
        <DebitCardsHeader
          colorScheme={activeTheme}
          onOpenSettings={onOpenSettings}
          totalAvailable={failed || !hasCards ? undefined : overview.totalAvailable}>
          {onOpenCreditCards ? (
            <SegmentedControl
              colorScheme={activeTheme}
              onSelect={onOpenCreditCards}
              options={[{ id: 'credit', label: 'Crédito' }, { id: 'debit', label: 'Débito' }]}
              selected="debit"
            />
          ) : null}
        </DebitCardsHeader>

        {/* A reload after saving keeps what is shown, so nothing jumps. */}
        {loading && !hasCards ? <DebitCardsLoadingState colorScheme={activeTheme} /> : null}
        {databaseFailed ? (
          <ErrorState
            colorScheme={activeTheme}
            message="No se pudo abrir la base de datos de este teléfono. Cierra la app y vuelve a abrirla."
          />
        ) : error ? (
          <ErrorState
            colorScheme={activeTheme}
            message="No se pudieron leer tus cuentas. Tus datos no cambiaron."
            onRetry={refreshCards}
          />
        ) : !loading && !hasCards ? (
          <EmptyState
            actionLabel="Agregar cuenta"
            colorScheme={activeTheme}
            icon="account-balance"
            message="Agrega una cuenta para ver su saldo, sus ingresos y sus movimientos."
            onAction={openCreateForm}
            title="No hay cuentas activas"
          />
        ) : null}

        {hasCards ? (
          <FlatList
            ref={railRef}
            contentContainerStyle={styles.railContent}
            data={overview.cards}
            horizontal
            keyExtractor={card => card.account.id}
            ListFooterComponent={(
              <Pressable
                accessibilityLabel="Agregar cuenta"
                accessibilityRole="button"
                onPress={openCreateForm}
                style={[styles.addAccount, { borderColor: theme.outline }]}>
                <Icon color="primary" colorScheme={activeTheme} name="add" />
              </Pressable>
            )}
            onScroll={event => handleRailScroll(event.nativeEvent.contentOffset.x)}
            onScrollBeginDrag={() => { railTarget.current = undefined; }}
            renderItem={({ index, item }) => (
              <DebitCardPreview
                card={item}
                colorScheme={activeTheme}
                onPress={() => setSelectedCardId(item.account.id)}
                position={`cuenta ${index + 1} de ${overview.cards.length}`}
                selected={item.account.id === selectedCard?.account.id}
              />
            )}
            showsHorizontalScrollIndicator={false}
            style={styles.rail}
          />
        ) : null}

        {selectedCard ? (
          <>
            <DebitCardManageActions
              accountName={selectedCard.account.name}
              colorScheme={activeTheme}
              onDelete={handleDeleteDebitCard}
              onEdit={openEditForm}
            />
            <DebitCardQuickActions
              colorScheme={activeTheme}
              onMovements={() => openDraft('movements')}
              onPayment={() => openDraft('payment')}
              onTopUp={() => openDraft('topUp')}
              onTransfer={() => openDraft('transferOut')}
            />
            <RecurringIncomeCard card={selectedCard} colorScheme={activeTheme} />
            <MonthlyAnalysis card={selectedCard} colorScheme={activeTheme} />
            <WeeklyTrend card={selectedCard} colorScheme={activeTheme} />
            <MovementList card={selectedCard} colorScheme={activeTheme} />
          </>
        ) : null}
      </ScrollView>

      <DebitCardFormModal
        colorScheme={activeTheme}
        input={formInput}
        onChange={setFormInput}
        onClose={() => guard.leave(formHasDraft, () => setFormVisible(false))}
        onSave={handleSaveDebitCard}
        saving={formSaving}
        visible={formVisible}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  addAccount: {
    alignItems: 'center',
    borderRadius: shape.largeIncreased,
    borderStyle: 'dashed',
    borderWidth: 2,
    flexGrow: 1,
    justifyContent: 'center',
    width: 64,
  },
  content: { alignSelf: 'center', gap: spacing.lg, maxWidth: 520, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, width: '100%' },
  // Reaches the edges of the screen, over the padding of the content.
  rail: { flexGrow: 0, marginHorizontal: -spacing.lg },
  railContent: { gap: DEBIT_CARD_GAP, paddingHorizontal: spacing.lg },
  screen: { flex: 1 },
  scrollView: { flex: 1 },
});
