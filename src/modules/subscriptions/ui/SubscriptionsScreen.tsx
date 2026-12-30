import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatStoredCopBalance } from '../../../shared/utils/copAmountInput';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { bottomNavigationTop, ErrorState, Icon, Text } from '../../../shared/components';
import { colors, minTouchTarget, spacing, typography } from '../../../shared/theme';
import type { AppTheme } from '../../settings';
import type {
  Subscription,
  SubscriptionCharge,
  SubscriptionHistoryItem,
  SubscriptionInput,
  SubscriptionStatus,
} from '../types';
import { useHasDraft, useScreenNavigation, useWriteGuard } from '../../../shared/hooks';
import { useSubscriptionsController } from '../hooks/useSubscriptionsController';
import { parseSubscriptionAmount } from '../useCases/subscriptionPresentation';
import { SubscriptionLoading, SubscriptionNotice, useAnnounce } from './components/SubscriptionNotice';
import { SubscriptionForm } from './SubscriptionForm';
import { SubscriptionList } from './SubscriptionList';
import { SubscriptionUpcoming } from './SubscriptionUpcoming';
import { SubscriptionDetail } from './SubscriptionDetail';
import { SubscriptionPaymentSheet } from './SubscriptionPaymentSheet';
import {
  ChargeAmountSheet,
  CommitmentInfoSheet,
  LinkedMovementSheet,
  RemindersSheet,
  SkipChargeSheet,
  StatusSheet,
} from './SubscriptionSheets';

type Props = {
  activeTheme: AppTheme;
  onChanged: () => void;
  onCreateTransaction?: (
    charge: SubscriptionCharge,
    subscription?: Subscription,
  ) => void;
  initialPaymentCharge?: SubscriptionCharge;
  /** The movement saved for that charge: it is proposed, never linked by itself. */
  initialPaymentTransactionId?: string;
  onInitialPaymentConsumed?: () => void;
};
type Route =
  | { type: 'list' }
  | { type: 'upcoming' }
  | { type: 'detail'; id: string }
  | { type: 'form'; id?: string };
type Overlay =
  | { type: 'info' | 'reminders' }
  | { type: 'skip' | 'amount'; charge: SubscriptionCharge }
  | { type: 'payment'; charge: SubscriptionCharge; proposedId?: string }
  | {
      type: 'status';
      action: 'pause' | 'resume' | 'cancel';
      subscription: Subscription;
    }
  | { type: 'movement'; item: SubscriptionHistoryItem };
const UNAVAILABLE = 'Esta suscripción ya no está disponible. Vuelve al listado para consultar los datos actuales.';

export function SubscriptionsScreen(props: Props) {
  const insets = useSafeAreaInsets();
  const controller = useSubscriptionsController(props.onChanged);
  const [route, setRoute] = useState<Route>({ type: 'list' });
  const [overlay, setOverlay] = useState<Overlay>();
  const [filter, setFilter] = useState<SubscriptionStatus | 'all'>('all');
  const [notes, setNotes] = useState('');
  const [chargeAmount, setChargeAmount] = useState('');
  const [amountError, setAmountError] = useState<string>();
  const [paymentManual, setPaymentManual] = useState(false);
  const { initialPaymentCharge, initialPaymentTransactionId, onInitialPaymentConsumed } = props;
  useEffect(() => {
    if (initialPaymentCharge) {
      setRoute({
        type: 'detail',
        id: initialPaymentCharge.subscriptionId,
      });
      setOverlay({ type: 'payment', charge: initialPaymentCharge, proposedId: initialPaymentTransactionId });
      setPaymentManual(true);
      onInitialPaymentConsumed?.();
    }
  }, [initialPaymentCharge, initialPaymentTransactionId, onInitialPaymentConsumed]);
  const scroll = useRef<ScrollView | null>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [route]);
  const selected =
    'id' in route
      ? controller.subscriptions.find(value => value.id === route.id)
      : undefined;
  const guard = useWriteGuard();
  const [formHasDraft, setFormHasDraft] = useState(false);
  const [formSheetOpen, setFormSheetOpen] = useState(false);
  const { acquireApi, clearError } = controller;
  const editedId = route.type === 'form' ? route.id : undefined;
  const readAccountMove = useCallback(
    async (accountId?: string) => (await acquireApi()).getSubscriptionAccountMove(editedId ?? '', accountId),
    [acquireApi, editedId],
  );
  // An error belongs to the place where it happened: the next screen or sheet starts without it.
  useEffect(clearError, [clearError, route, overlay, formSheetOpen]);
  // Here and not in each notice: the same one can be on the screen and in the sheet above it.
  const unavailable = 'id' in route && !!route.id && !selected && !controller.loading;
  useAnnounce(unavailable ? UNAVAILABLE : undefined, controller.loading);
  useAnnounce(controller.notice);
  useAnnounce(controller.error);
  // Without a summary, the error state of the whole screen announces itself.
  useAnnounce(controller.summary ? controller.loadError : undefined);
  const overlayHasDraft = useHasDraft(overlay?.type === 'amount' || overlay?.type === 'skip', [chargeAmount, notes]);
  const closeOverlay = () => guard.leave(overlayHasDraft, () => setOverlay(undefined));
  const back = () => {
    if (controller.busy) return true;
    if (overlay) closeOverlay();
    else if (route.type === 'form')
      guard.leave(formHasDraft, () => setRoute(route.id ? { type: 'detail', id: route.id } : { type: 'list' }));
    else if (route.type !== 'list') setRoute({ type: 'list' });
    else return false;
    return true;
  };
  useScreenNavigation({ back }, route.type !== 'list');
  const link = (charge: SubscriptionCharge) => {
    setPaymentManual(false);
    setOverlay({ type: 'payment', charge });
  };
  const skip = (charge: SubscriptionCharge) => {
    setNotes('');
    setOverlay({ type: 'skip', charge });
  };
  const save = async (input: SubscriptionInput) => {
    const success = await controller.run(api =>
      route.type === 'form' && route.id
        ? api.updateSubscription(route.id, input)
        : api.createSubscription(input),
    );
    if (success)
      setRoute(
        route.type === 'form' && route.id
          ? { type: 'detail', id: route.id }
          : { type: 'list' },
      );
    return success;
  };
  const runAndClose = async (task: Parameters<typeof controller.run>[0]) => {
    if (await controller.run(task)) setOverlay(undefined);
  };
  const sheet = { busy: controller.busy, colorScheme: props.activeTheme, error: controller.error, onClose: closeOverlay };
  const theme = colors[props.activeTheme];
  const title =
    route.type === 'list'
      ? 'Suscripciones'
      : route.type === 'upcoming'
      ? 'Próximos cobros'
      : route.type === 'detail'
      ? 'Detalle de suscripción'
      : route.id
      ? 'Editar suscripción'
      : 'Nueva suscripción';
  const notices = controller.sync?.reminderErrors.length;
  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: theme.surface, paddingTop: insets.top }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar
        barStyle={
          props.activeTheme === 'dark' ? 'light-content' : 'dark-content'
        }
      />
      <View style={styles.header}>
        {route.type === 'list' ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Volver"
            accessibilityState={{ disabled: controller.busy }}
            disabled={controller.busy}
            onPress={back}
            style={styles.iconButton}
          >
            <Icon colorScheme={props.activeTheme} name="arrow-back" />
          </Pressable>
        )}
        <Text accessibilityRole="header" style={[route.type === 'list' ? typography.headlineMedium : typography.titleLarge, styles.flex, { color: theme.onSurface }]}>{title}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Estado de recordatorios"
          onPress={() => setOverlay({ type: 'reminders' })}
          style={styles.iconButton}
        >
          <Icon color="onSurfaceVariant" colorScheme={props.activeTheme} name="notifications-none" />
        </Pressable>
      </View>
      {/* Outside the list: after a save, Android scrolls back to the focused field and would hide it. */}
      {(controller.error && !overlay && !formSheetOpen) || (controller.loadError && controller.summary) ? (
        <ScrollView style={styles.fixedMessage} contentContainerStyle={styles.fixedMessageContent} keyboardShouldPersistTaps="handled">
          {controller.error && !overlay && !formSheetOpen ? <SubscriptionNotice colorScheme={props.activeTheme} text={controller.error} error /> : null}
          {controller.loadError && controller.summary ? (
            <SubscriptionNotice
              colorScheme={props.activeTheme}
              text={controller.loadError}
              error
              action="Reintentar"
              onPress={() => {
                void controller.reload();
              }}
            />
          ) : null}
        </ScrollView>
      ) : null}
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom:
              route.type === 'list' ? bottomNavigationTop(insets.bottom) + spacing.xl : 40 + insets.bottom,
          },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={controller.loading && !!controller.summary}
            onRefresh={() => {
              void controller.reload();
            }}
            colors={[theme.primary]}
            tintColor={theme.primary}
          />
        }
      >
        {controller.notice ? (
          <SubscriptionNotice
            colorScheme={props.activeTheme}
            text={controller.notice}
            action={notices ? 'Reintentar recordatorios' : undefined}
            onPress={() => {
              void controller.reminders();
            }}
          />
        ) : null}
        {!controller.summary ? (
          controller.loadError && !controller.loading ? (
            <ErrorState colorScheme={props.activeTheme} message={controller.loadError} onRetry={controller.reload} />
          ) : (
            <SubscriptionLoading colorScheme={props.activeTheme} />
          )
        ) : null}
        {route.type === 'list' && controller.summary ? (
          <SubscriptionList
            addDisabled={controller.busy || controller.loading}
            colorScheme={props.activeTheme}
            filter={filter}
            onAdd={() => setRoute({ type: 'form' })}
            onFilter={setFilter}
            onInfo={() => setOverlay({ type: 'info' })}
            onOpen={id => setRoute({ type: 'detail', id })}
            onReminders={() => setOverlay({ type: 'reminders' })}
            onUpcoming={() => setRoute({ type: 'upcoming' })}
            options={controller.options}
            subscriptions={controller.subscriptions}
            summary={controller.summary}
            sync={controller.sync}
          />
        ) : null}
        {route.type === 'upcoming' ? (
          <SubscriptionUpcoming
            colorScheme={props.activeTheme}
            acquireApi={controller.acquireApi}
            revision={controller.revision}
            options={controller.options}
            busy={controller.busy}
            onLink={link}
            onSkip={skip}
          />
        ) : null}
        {route.type === 'detail' && selected ? (
          <SubscriptionDetail
            key={selected.id}
            colorScheme={props.activeTheme}
            value={selected}
            options={controller.options}
            acquireApi={controller.acquireApi}
            revision={controller.revision}
            busy={controller.busy}
            onEdit={() => setRoute({ type: 'form', id: selected.id })}
            onStatus={action =>
              setOverlay({ type: 'status', action, subscription: selected })
            }
            onLink={link}
            onSkip={skip}
            onMovement={item => setOverlay({ type: 'movement', item })}
            onEditAmount={charge => {
              setChargeAmount(formatStoredCopBalance(charge.expectedAmount));
              setAmountError(undefined);
              setOverlay({ type: 'amount', charge });
            }}
          />
        ) : null}
        {route.type === 'form' && (!route.id || selected) ? (
          <SubscriptionForm
            key={route.id ?? 'new'}
            colorScheme={props.activeTheme}
            subscription={selected}
            options={controller.options}
            busy={controller.busy}
            sheetError={controller.error}
            onClearError={clearError}
            onSheetChange={setFormSheetOpen}
            onSave={save}
            onDraftChange={setFormHasDraft}
            readAccountMove={readAccountMove}
            revision={controller.revision}
            onCreateReference={async (name, categoryId) => {
              let id: string | undefined;
              const success = await controller.run(async api => {
                const result = categoryId
                  ? await api.createSubscriptionSubcategory(categoryId, name)
                  : await api.createSubscriptionCategory(name);
                id = result.value.id;
                return result;
              });
              return success ? id : undefined;
            }}
          />
        ) : null}
        {unavailable ? (
          <SubscriptionNotice
            colorScheme={props.activeTheme}
            text={UNAVAILABLE}
            action="Volver al listado"
            onPress={() => setRoute({ type: 'list' })}
          />
        ) : null}
      </ScrollView>
      {overlay?.type === 'payment' ? (
        <SubscriptionPaymentSheet
          {...sheet}
          manualInitially={paymentManual}
          charge={overlay.charge}
          proposedId={overlay.proposedId}
          options={controller.options}
          acquireApi={controller.acquireApi}
          revision={controller.revision}
          onCreateTransaction={
            props.onCreateTransaction
              ? () => {
                  props.onCreateTransaction?.(
                    overlay.charge,
                    controller.subscriptions.find(
                      value => value.id === overlay.charge.subscriptionId,
                    ),
                  );
                }
              : undefined
          }
          onConfirm={transactionId => runAndClose(api =>
            api.confirmSubscriptionPayment({ occurrenceId: overlay.charge.id, transactionId }),
          )}
        />
      ) : null}
      {overlay?.type === 'amount' ? (
        <ChargeAmountSheet
          {...sheet}
          // A mistake in the field replaces the failure of the previous try.
          error={amountError ? undefined : controller.error}
          amount={chargeAmount}
          amountError={amountError}
          charge={overlay.charge}
          onChangeAmount={setChargeAmount}
          onConfirm={async () => {
            let amount: number;
            try {
              amount = parseSubscriptionAmount(chargeAmount);
            } catch (reason) {
              setAmountError(reason instanceof Error ? reason.message : 'Importe inválido.');
              return;
            }
            setAmountError(undefined);
            await runAndClose(api => api.updateSubscriptionOccurrenceAmount(overlay.charge.id, amount));
          }}
        />
      ) : null}
      {overlay?.type === 'skip' ? (
        <SkipChargeSheet
          {...sheet}
          charge={overlay.charge}
          notes={notes}
          onChangeNotes={setNotes}
          onConfirm={() => runAndClose(api => api.skipSubscriptionOccurrence(overlay.charge.id, notes.trim() || undefined))}
        />
      ) : null}
      {overlay?.type === 'status' ? (
        <StatusSheet
          {...sheet}
          action={overlay.action}
          onConfirm={() => runAndClose(api =>
            overlay.action === 'pause'
              ? api.pauseSubscription(overlay.subscription.id)
              : overlay.action === 'resume'
              ? api.resumeSubscription(overlay.subscription.id)
              : api.cancelSubscription(overlay.subscription.id),
          )}
          subscription={overlay.subscription}
        />
      ) : null}
      {overlay?.type === 'info' ? <CommitmentInfoSheet colorScheme={props.activeTheme} onClose={closeOverlay} /> : null}
      {overlay?.type === 'reminders' ? (
        <RemindersSheet {...sheet} notice={controller.notice} onSync={controller.reminders} reminders={controller.sync?.reminders} />
      ) : null}
      {overlay?.type === 'movement' && overlay.item.transaction ? (
        <LinkedMovementSheet
          account={controller.options.accounts.find(value => value.id === overlay.item.transaction?.accountId)?.name ?? 'Cuenta no disponible'}
          colorScheme={props.activeTheme}
          onClose={closeOverlay}
          transaction={overlay.item.transaction}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { alignSelf: 'center', gap: spacing.lg, maxWidth: 520, paddingHorizontal: 20, width: '100%' },
  // With large text and the keyboard open, the form keeps most of the height and the message scrolls.
  fixedMessage: { flexGrow: 0, flexShrink: 0, maxHeight: '40%' },
  fixedMessageContent: { alignSelf: 'center', gap: spacing.sm, maxWidth: 520, paddingBottom: spacing.sm, paddingHorizontal: 20, width: '100%' },
  flex: { flex: 1 },
  header: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    maxWidth: 520,
    paddingHorizontal: 20,
    paddingVertical: spacing.sm,
    width: '100%',
  },
  iconButton: { alignItems: 'center', justifyContent: 'center', minHeight: minTouchTarget, minWidth: minTouchTarget },
});
