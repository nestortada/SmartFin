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
import { hasTooManyCopDecimals } from '../../../shared/utils/copAmountInput';
import { TOO_MANY_DECIMALS_MESSAGE } from '../../../shared/utils/copAmountValidation';
import { BottomNavigation, type BottomNavigationTab } from '../../../shared/components';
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
  DebitCardsErrorState,
  DebitCardsHeader,
  DebitCardsLoadingState,
} from './components/DebitCardsScreenStates';
import { debitCardsPalettes } from './debitCardsPalette';
import { DEBIT_CARD_INTERVAL, debitCardsStyles as styles } from './debitCardsStyles';

type DebitCardsScreenProps = {
  activeTheme: AppTheme;
  database?: SmartFinSQLiteDatabase;
  onNavigateToHome: () => void;
  onNavigateToTransactions: () => void;
  onOpenCreditCards: () => void;
  onOpenSettings: () => void;
  onOpenSubscriptions?: () => void;
  onOpenTransactionsDraft: (draft: TransactionsInitialDraft) => void;
  refreshKey?: number;
};

export function DebitCardsScreen({
  activeTheme,
  database,
  onNavigateToHome,
  onNavigateToTransactions,
  onOpenCreditCards,
  onOpenSettings,
  onOpenSubscriptions,
  onOpenTransactionsDraft,
  refreshKey = 0,
}: DebitCardsScreenProps) {
  const insets = useSafeAreaInsets();
  const palette = debitCardsPalettes[activeTheme];
  const [localRefreshKey, setLocalRefreshKey] = useState(0);
  const { error, loading, overview } = useDebitCardsOverview(database, refreshKey + localRefreshKey);
  const [selectedCardId, setSelectedCardId] = useState<string>();
  const [formVisible, setFormVisible] = useState(false);
  const [formSaving, setFormSaving] = useState(false);
  const savingRef = useRef(false);
  const [formInput, setFormInput] = useState<DebitCardFormState>(EMPTY_DEBIT_CARD_FORM);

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

  const handleTabPress = (tab: BottomNavigationTab) => {
    if (tab === 'home') {
      onNavigateToHome();
    } else if (tab === 'transactions') {
      onNavigateToTransactions();
    }
  };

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
      Alert.alert('SmartFin', 'La base de datos local no esta disponible.');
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
      const savedAccount = await saveDebitCardFromForm(
        createSqliteAccountRepository(database),
        toDebitCardFormInput(formInput),
      );
      setSelectedCardId(savedAccount.id);
      setFormVisible(false);
      refreshCards();
    } catch (saveError) {
      Alert.alert(
        'SmartFin',
        saveError instanceof Error ? saveError.message : 'No se pudo guardar la tarjeta debito.',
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

    Alert.alert(
      'Eliminar tarjeta debito',
      'La tarjeta se ocultara de tus tarjetas activas. Sus movimientos historicos se conservan.',
      [
        { style: 'cancel', text: 'Cancelar' },
        {
          onPress: async () => {
            try {
              await deleteDebitCard(
                createSqliteAccountRepository(database),
                selectedCard.account.id,
              );
              setSelectedCardId(undefined);
              refreshCards();
            } catch (deleteError) {
              Alert.alert(
                'SmartFin',
                deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar la tarjeta debito.',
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
          { paddingBottom: insets.bottom + 132, paddingTop: insets.top + 18 },
        ]}
        style={styles.scrollView}>
        <DebitCardsHeader
          onOpenSettings={onOpenSettings}
          palette={palette}
          totalAvailable={overview.totalAvailable}
        />

        {loading ? <DebitCardsLoadingState palette={palette} /> : null}
        {error ? <DebitCardsErrorState error={error} palette={palette} /> : null}

        {overview.cards.length > 0 ? (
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
        ) : (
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

      <BottomNavigation
        activeTab="more"
        bottomInset={insets.bottom}
        colorScheme={activeTheme}
        onMoreActionPress={action => {
          if (action === 'subscriptions') { onOpenSubscriptions?.(); return; }
          if (action === 'creditCards') {
            onOpenCreditCards();
          } else if (action === 'settings') {
            onOpenSettings();
          }
        }}
        onTabPress={handleTabPress}
      />

      <Pressable
        accessibilityLabel="Agregar tarjeta debito"
        accessibilityRole="button"
        onPress={openCreateForm}
        style={[styles.fab, { backgroundColor: palette.primary }]}>
        <Text style={[styles.fabText, { color: palette.inverseText }]}>+</Text>
      </Pressable>

      <DebitCardFormModal
        input={formInput}
        onChange={setFormInput}
        onClose={() => {
          if (!formSaving) {
            setFormVisible(false);
          }
        }}
        onSave={handleSaveDebitCard}
        palette={palette}
        saving={formSaving}
        visible={formVisible}
      />
    </View>
  );
}
