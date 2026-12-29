import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { bottomNavigationTop, ErrorState, SegmentedControl } from '../../../shared/components';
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
import { DebitCardPreview } from './components/DebitCardPreview';
import {
  DebitCardsEmptyState,
  DebitCardsHeader,
  DebitCardsLoadingState,
} from './components/DebitCardsScreenStates';
import { debitCardsPalettes } from './debitCardsPalette';
import { DEBIT_CARD_INTERVAL, debitCardsStyles as styles } from './debitCardsStyles';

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
  const palette = debitCardsPalettes[activeTheme];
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
        saveError instanceof Error ? saveError.message : 'No se pudo guardar la tarjeta débito.',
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
      'Eliminar tarjeta débito',
      `La tarjeta se ocultará de tus tarjetas activas. Sus movimientos históricos se conservan.${notice}`,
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
                deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar la tarjeta débito.',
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
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomNavigationTop(insets.bottom) + 88, paddingTop: insets.top + 18 },
        ]}
        style={styles.scrollView}>
        <DebitCardsHeader
          onOpenSettings={onOpenSettings}
          palette={palette}
          totalAvailable={failed || (loading && !hasCards) ? undefined : overview.totalAvailable}
        />
        {onOpenCreditCards ? (
          <SegmentedControl
            colorScheme={activeTheme}
            onSelect={onOpenCreditCards}
            options={[{ id: 'credit', label: 'Crédito' }, { id: 'debit', label: 'Débito' }]}
            selected="debit"
          />
        ) : null}

        {loading ? <DebitCardsLoadingState palette={palette} /> : null}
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
        ) : null}

        {hasCards ? (
          <FlatList
            ref={railRef}
            data={overview.cards}
            horizontal
            keyExtractor={card => card.account.id}
            renderItem={({ item }) => (
              <DebitCardPreview
                card={item}
                onPress={() => setSelectedCardId(item.account.id)}
                palette={palette}
                selected={item.account.id === selectedCard?.account.id}
              />
            )}
            onScroll={event => handleRailScroll(event.nativeEvent.contentOffset.x)}
            onScrollBeginDrag={() => { railTarget.current = undefined; }}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cardRail}
          />
        ) : loading || failed ? null : (
          <DebitCardsEmptyState palette={palette} />
        )}

        {selectedCard ? (
          <>
            <DebitCardQuickActions
              onMovements={() => openDraft('movements')}
              onPayment={() => openDraft('payment')}
              onTopUp={() => openDraft('topUp')}
              onTransfer={() => openDraft('transferOut')}
              palette={palette}
            />
            <DebitCardManageActions
              onDelete={handleDeleteDebitCard}
              onEdit={openEditForm}
              palette={palette}
            />
            <RecurringIncomeCard card={selectedCard} palette={palette} />
            <MonthlyAnalysis card={selectedCard} palette={palette} />
            <WeeklyTrend card={selectedCard} palette={palette} />
            <MovementList card={selectedCard} palette={palette} />
          </>
        ) : null}
      </ScrollView>

      <Pressable
        accessibilityLabel="Agregar tarjeta debito"
        accessibilityRole="button"
        onPress={openCreateForm}
        style={[styles.fab, { backgroundColor: palette.primary, bottom: bottomNavigationTop(insets.bottom) + 16 }]}>
        <Text style={[styles.fabText, { color: palette.inverseText }]}>+</Text>
      </Pressable>

      <DebitCardFormModal
        input={formInput}
        onChange={setFormInput}
        onClose={() => guard.leave(formHasDraft, () => setFormVisible(false))}
        onSave={handleSaveDebitCard}
        palette={palette}
        saving={formSaving}
        visible={formVisible}
      />
    </View>
  );
}
