import React, { useEffect, useRef, useState } from 'react';
import { formatStoredCopBalance } from '../../../shared/utils/copAmountInput';
import { transactionDateKey } from '../../../shared/utils/transactionDate';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  TextInput,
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
import { useCopAmountEdit, useHasDraft, useScreenNavigation, useWriteGuard } from '../../../shared/hooks';
import { useSubscriptionsController } from '../hooks/useSubscriptionsController';
import {
  subscriptionDate,
  subscriptionTransactionDate,
  formatSubscriptionAmountInput,
  parseSubscriptionAmount,
  subscriptionMoney,
} from '../useCases/subscriptionPresentation';
import {
  Message,
  SButton,
  Sheet,
  SText,
  SubscriptionDesign,
  s,
  useSubscriptionPalette,
} from './subscriptionDesign';
import { SubscriptionNotice } from './components/SubscriptionNotice';
import { SubscriptionForm } from './SubscriptionForm';
import { SubscriptionList } from './SubscriptionList';
import { SubscriptionUpcoming } from './SubscriptionUpcoming';
import { SubscriptionDetail } from './SubscriptionDetail';
import { SubscriptionPaymentSheet } from './SubscriptionPaymentSheet';

type Props = {
  activeTheme: AppTheme;
  onChanged: () => void;
  onCreateTransaction?: (
    charge: SubscriptionCharge,
    subscription?: Subscription,
  ) => void;
  initialPaymentCharge?: SubscriptionCharge;
  onInitialPaymentConsumed?: () => void;
};
type Route =
  | { type: 'list' }
  | { type: 'upcoming' }
  | { type: 'detail'; id: string }
  | { type: 'form'; id?: string };
type Overlay =
  | { type: 'info' | 'reminders' }
  | { type: 'payment' | 'skip' | 'amount'; charge: SubscriptionCharge }
  | {
      type: 'status';
      action: 'pause' | 'resume' | 'cancel';
      subscription: Subscription;
    }
  | { type: 'movement'; item: SubscriptionHistoryItem };
export function SubscriptionsScreen(props: Props) {
  return (
    <SubscriptionDesign theme={props.activeTheme}>
      <SubscriptionContent {...props} />
    </SubscriptionDesign>
  );
}
function SubscriptionContent(props: Props) {
  const p = useSubscriptionPalette();
  const insets = useSafeAreaInsets();
  const controller = useSubscriptionsController(props.onChanged);
  const [route, setRoute] = useState<Route>({ type: 'list' });
  const [overlay, setOverlay] = useState<Overlay>();
  const [filter, setFilter] = useState<SubscriptionStatus | 'all'>('all');
  const [notes, setNotes] = useState('');
  const [chargeAmount, setChargeAmount] = useState('');
  const editChargeAmount = useCopAmountEdit(formatSubscriptionAmountInput(chargeAmount));
  const [amountError, setAmountError] = useState<string>();
  const [paymentManual, setPaymentManual] = useState(false);
  const { initialPaymentCharge, onInitialPaymentConsumed } = props;
  useEffect(() => {
    if (initialPaymentCharge) {
      setRoute({
        type: 'detail',
        id: initialPaymentCharge.subscriptionId,
      });
      setOverlay({ type: 'payment', charge: initialPaymentCharge });
      setPaymentManual(true);
      onInitialPaymentConsumed?.();
    }
  }, [initialPaymentCharge, onInitialPaymentConsumed]);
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
  const { clearError } = controller;
  // An error belongs to the place where it happened: the next screen or sheet starts without it.
  useEffect(clearError, [clearError, route, overlay, formSheetOpen]);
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
  const confirmStatus = async () => {
    if (overlay?.type !== 'status') return;
    const { subscription, action } = overlay;
    const success = await controller.run(api =>
      action === 'pause'
        ? api.pauseSubscription(subscription.id)
        : action === 'resume'
        ? api.resumeSubscription(subscription.id)
        : api.cancelSubscription(subscription.id),
    );
    if (success) setOverlay(undefined);
  };
  const theme = colors[props.activeTheme];
  // The detail and the form keep the old palette until their own PR.
  const migrated = route.type === 'list' || route.type === 'upcoming';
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
      style={[
        s.root,
        { backgroundColor: migrated ? theme.surface : p.background, paddingTop: insets.top },
      ]}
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
        <Text accessibilityRole="header" style={[route.type === 'list' ? typography.headlineMedium : typography.titleLarge, s.flex, { color: theme.onSurface }]}>{title}</Text>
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
        <ScrollView style={s.fixedMessage} contentContainerStyle={s.fixedMessageContent} keyboardShouldPersistTaps="handled">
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
          s.content,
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
            <View style={styles.loading}>
              <ActivityIndicator color={theme.primary} />
              <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>Cargando…</Text>
            </View>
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
            subscription={selected}
            options={controller.options}
            busy={controller.busy}
            sheetError={controller.error}
            onClearError={clearError}
            onSheetChange={setFormSheetOpen}
            onSave={save}
            onDraftChange={setFormHasDraft}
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
        {'id' in route && route.id && !selected && !controller.loading ? (
          <Message
            text="Esta suscripción ya no está disponible. Vuelve al listado para consultar los datos actuales."
            action="Volver al listado"
            onPress={() => setRoute({ type: 'list' })}
          />
        ) : null}
      </ScrollView>
      {overlay?.type === 'payment' ? (
        <SubscriptionPaymentSheet
          manualInitially={paymentManual}
          charge={overlay.charge}
          options={controller.options}
          acquireApi={controller.acquireApi}
          revision={controller.revision}
          busy={controller.busy}
          error={controller.error}
          onClose={() => setOverlay(undefined)}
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
          onConfirm={async transactionId => {
            const success = await controller.run(api =>
              api.confirmSubscriptionPayment({
                occurrenceId: overlay.charge.id,
                transactionId,
              }),
            );
            if (success) setOverlay(undefined);
          }}
        />
      ) : null}
      {overlay?.type === 'amount' ? (
        <Sheet
          title="Importe de este cobro"
          busy={controller.busy}
          onClose={closeOverlay}
        >
          <SText style={s.heading}>{overlay.charge.subscriptionName}</SText>
          <SText>{subscriptionDate(overlay.charge.expectedDate, true)}</SText>
          <Message text="Cambia únicamente el importe esperado de esta fecha. El precio contractual, otros meses y el importe del movimiento real se conservan." />
          <TextInput
            accessibilityLabel="Importe esperado de este cobro"
            value={formatSubscriptionAmountInput(chargeAmount)}
            onChangeText={value =>
              setChargeAmount(editChargeAmount(value))
            }
            keyboardType="decimal-pad"
            style={[s.input, { color: p.text, borderColor: p.border }]}
          />
          {amountError || controller.error ? (
            <Message text={amountError ?? controller.error!} error />
          ) : null}
          <SButton
            label="Guardar importe de este cobro"
            disabled={controller.busy}
            onPress={() => {
              void (async () => {
                try {
                  const amount = parseSubscriptionAmount(chargeAmount);
                  setAmountError(undefined);
                  const success = await controller.run(api =>
                    api.updateSubscriptionOccurrenceAmount(
                      overlay.charge.id,
                      amount,
                    ),
                  );
                  if (success) setOverlay(undefined);
                } catch (reason) {
                  setAmountError(
                    reason instanceof Error
                      ? reason.message
                      : 'Importe inválido.',
                  );
                }
              })();
            }}
          />
        </Sheet>
      ) : null}
      {overlay?.type === 'skip' ? (
        <Sheet
          title="Saltar este cobro"
          busy={controller.busy}
          onClose={closeOverlay}
        >
          <SText style={s.heading}>{overlay.charge.subscriptionName}</SText>
          <SText>
            {subscriptionDate(overlay.charge.expectedDate, true)} ·{' '}
            {subscriptionMoney(overlay.charge.expectedAmount)}
          </SText>
          <Message text="Este cobro se marcará como saltado. La suscripción continuará con el siguiente periodo." />
          <TextInput
            accessibilityLabel="Nota opcional"
            value={notes}
            onChangeText={setNotes}
            multiline
            placeholder="Nota opcional"
            placeholderTextColor={p.muted}
            style={[s.input, { color: p.text, borderColor: p.border }]}
          />
          {controller.error ? <Message text={controller.error} error /> : null}
          <SButton
            label="Confirmar salto"
            disabled={controller.busy}
            onPress={() => {
              void controller
                .run(api =>
                  api.skipSubscriptionOccurrence(
                    overlay.charge.id,
                    notes.trim() || undefined,
                  ),
                )
                .then(success => {
                  if (success) setOverlay(undefined);
                });
            }}
          />
        </Sheet>
      ) : null}
      {overlay?.type === 'status' ? (
        <Sheet
          title={
            overlay.action === 'cancel'
              ? 'Cancelar compromiso'
              : overlay.action === 'pause'
              ? 'Pausar suscripción'
              : 'Reanudar suscripción'
          }
          busy={controller.busy}
          onClose={() => setOverlay(undefined)}
        >
          <SText style={s.heading}>{overlay.subscription.name}</SText>
          <SText>
            {overlay.action === 'resume'
              ? 'Se calculará el siguiente cobro desde hoy. No se recuperarán periodos transcurridos durante la pausa.'
              : overlay.action === 'pause'
              ? 'Los pendientes futuros se marcarán como saltados por pausa y dejarán de proyectarse. Sus recordatorios se cancelarán. Los cobros de hoy y anteriores se conservan.'
              : 'Esta acción es definitiva dentro de SmartFin. Los pendientes futuros dejarán de proyectarse y se cancelarán sus recordatorios. El historial y los cobros de hoy o anteriores se conservan.'}
          </SText>
          <Message text="Esta acción no cancela ni modifica el servicio con su proveedor." />
          {controller.error ? <Message text={controller.error} error /> : null}
          <SButton
            label={
              overlay.action === 'cancel'
                ? 'Cancelar compromiso definitivamente'
                : overlay.action === 'pause'
                ? 'Confirmar pausa'
                : 'Confirmar reanudación'
            }
            danger={overlay.action === 'cancel'}
            disabled={controller.busy}
            onPress={() => {
              void confirmStatus();
            }}
          />
          <SButton
            label="Volver"
            secondary
            disabled={controller.busy}
            onPress={() => setOverlay(undefined)}
          />
        </Sheet>
      ) : null}
      {overlay?.type === 'info' ? (
        <Sheet
          title="Compromiso mensual equivalente"
          onClose={() => setOverlay(undefined)}
        >
          <SText>
            Es una estimación que distribuye los compromisos activos a lo largo
            del año. No representa el gasto real de este mes ni dinero
            descontado.
          </SText>
          <SText>
            Las recurrencias mensuales se anualizan según su intervalo. Las
            semanales y diarias usan el promedio gregoriano de 365,2425 días; el
            mensual se calcula desde el anual.
          </SText>
        </Sheet>
      ) : null}
      {overlay?.type === 'reminders' ? (
        <Sheet
          title="Recordatorios del dispositivo"
          busy={controller.busy}
          onClose={() => setOverlay(undefined)}
        >
          <Message
            text={
              !controller.sync?.reminders.available
                ? 'Este dispositivo no ofrece recordatorios compatibles. El módulo de suscripciones continúa funcionando.'
                : controller.sync.reminders.permission === 'granted'
                ? 'Notificaciones permitidas. Los avisos siguen la hora local del dispositivo.'
                : 'Notificaciones bloqueadas. La intención de programación se conserva.'
            }
          />
          <SText>
            Activa o modifica los avisos desde el formulario de cada
            suscripción. En pantalla bloqueada el contenido es genérico.
          </SText>
          {controller.sync?.reminders.available ? (
            <>
              <SButton
                label="Solicitar permiso de notificaciones"
                disabled={controller.busy}
                onPress={() => {
                  void controller.reminders(true);
                }}
              />
              <SButton
                label="Abrir ajustes del dispositivo"
                secondary
                onPress={() => {
                  void Linking.openSettings().catch(() => undefined);
                }}
              />
              <SButton
                label="Reintentar programación"
                secondary
                disabled={controller.busy}
                onPress={() => {
                  void controller.reminders();
                }}
              />
            </>
          ) : null}
          {controller.notice ? <Message text={controller.notice} /> : null}
          {controller.error ? <Message text={controller.error} error /> : null}
        </Sheet>
      ) : null}
      {overlay?.type === 'movement' && overlay.item.transaction ? (
        <Sheet
          title="Movimiento vinculado"
          onClose={() => setOverlay(undefined)}
        >
          <SText style={s.heading}>
            {overlay.item.transaction.description}
          </SText>
          <SText style={s.money}>
            {subscriptionMoney(overlay.item.transaction.amount)}
          </SText>
          <SText>
            {subscriptionTransactionDate(transactionDateKey(overlay.item.transaction), true)}
          </SText>
          <SText>
            Cuenta:{' '}
            {controller.options.accounts.find(
              value => value.id === overlay.item.transaction?.accountId,
            )?.name ?? 'Cuenta no disponible'}
          </SText>
          <SText>{overlay.item.transaction.notes}</SText>
          <Message text="Este movimiento ya está registrado. La vinculación no genera otro gasto." />
        </Sheet>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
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
  loading: { alignItems: 'center', gap: spacing.md, padding: spacing.xl },
});
