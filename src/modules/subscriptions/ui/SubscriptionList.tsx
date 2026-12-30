import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Card, ChoiceChip, EmptyState, Icon, MoneyText, Text } from '../../../shared/components';
import { colors, minTouchTarget, spacing, typography, type ColorScheme } from '../../../shared/theme';
import type { Subscription, SubscriptionFormOptions, SubscriptionStatus, SubscriptionSummary, SubscriptionSyncResult } from '../types';
import { subscriptionDate } from '../useCases/subscriptionPresentation';
import { SubscriptionCard } from './components/SubscriptionCards';
import { SubscriptionNotice, useAnnounce } from './components/SubscriptionNotice';

const NO_MATCHES = 'No hay suscripciones con este estado.';
const FILTERS: { id: SubscriptionStatus | 'all'; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'active', label: 'Activas' },
  { id: 'paused', label: 'Pausadas' },
  { id: 'cancelled', label: 'Canceladas' },
];

export function SubscriptionList({ colorScheme, subscriptions, summary, sync, options, addDisabled, filter, onFilter, onAdd, onOpen, onInfo, onReminders, onUpcoming }: {
  colorScheme: ColorScheme;
  subscriptions: Subscription[];
  summary: SubscriptionSummary;
  sync?: SubscriptionSyncResult;
  options: SubscriptionFormOptions;
  addDisabled: boolean;
  filter: SubscriptionStatus | 'all';
  onFilter: (filter: SubscriptionStatus | 'all') => void;
  onAdd: () => void;
  onOpen: (id: string) => void;
  onInfo: () => void;
  onReminders: () => void;
  onUpcoming: () => void;
}) {
  const theme = colors[colorScheme];
  const visible = subscriptions.filter(value => filter === 'all' || value.status === filter);
  useAnnounce(subscriptions.length && !visible.length ? NO_MATCHES : undefined);
  const count = (id: SubscriptionStatus | 'all') => subscriptions.filter(value => id === 'all' || value.status === id).length;
  const { nextCharge, overdueCount } = summary;
  const reminders = sync?.reminders;
  const reminderText = !reminders ? undefined
    : !reminders.available ? 'Recordatorios no disponibles en este dispositivo.'
      : reminders.permission === 'denied' ? 'Las notificaciones están bloqueadas. Tus cobros siguen guardados.'
        : subscriptions.length > 0 && subscriptions.every(value => !value.reminders.enabled)
          ? 'Los recordatorios están desactivados. Puedes activarlos al editar cada suscripción.' : undefined;

  return (
    <>
      <Card colorScheme={colorScheme} tone="primary">
        <View>
          <View style={styles.cardHeader}>
            {/* The Android test looks for this exact text. */}
            <Text style={[styles.cardTitle, { color: theme.onPrimaryContainerVariant }]}>COMPROMISO MENSUAL</Text>
            <Pressable accessibilityLabel="Cómo se calcula el compromiso" accessibilityRole="button" onPress={onInfo} style={styles.info}>
              <Icon color="onPrimaryContainer" colorScheme={colorScheme} name="info-outline" />
            </Pressable>
          </View>
          <MoneyText
            colorScheme={colorScheme}
            label="Compromiso mensual"
            labelHidden
            money={{ amount: summary.monthlyEquivalent, currency: 'COP' }}
            tone="primary"
            variant="headlineLarge"
          />
          <Text style={[typography.bodyMedium, { color: theme.onPrimaryContainerVariant }]}>
            {summary.activeCount} activas · {count('paused')} en pausa
          </Text>
        </View>
        <MoneyText
          colorScheme={colorScheme}
          label="Equivalente anual"
          money={{ amount: summary.annualEquivalent, currency: 'COP' }}
          tone="primary"
          variant="titleMedium"
        />
      </Card>

      {nextCharge ? (
        <Card colorScheme={colorScheme}>
          <View style={styles.block}>
            <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>Próximo cobro esperado</Text>
            <MoneyText
              colorScheme={colorScheme}
              label={nextCharge.subscriptionName}
              money={{ amount: nextCharge.expectedAmount, currency: 'COP' }}
            />
            <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
              {subscriptionDate(nextCharge.expectedDate, true)} ·{' '}
              {options.accounts.find(value => value.id === nextCharge.accountId)?.name ?? 'Sin cuenta asignada'}
            </Text>
          </View>
          <Button
            colorScheme={colorScheme}
            label="Gestionar próximo cobro"
            onPress={() => onOpen(nextCharge.subscriptionId)}
            variant="text"
          />
        </Card>
      ) : null}
      <Button
        colorScheme={colorScheme}
        icon="calendar-today"
        label={`Próximos cobros${overdueCount ? ` · ${overdueCount} vencidos` : ''}`}
        onPress={onUpcoming}
        variant="secondary"
      />

      {reminderText ? (
        <SubscriptionNotice action="Revisar recordatorios" colorScheme={colorScheme} onPress={onReminders} text={reminderText} />
      ) : null}
      {sync?.diagnostics.map(diagnostic => (
        <SubscriptionNotice
          key={diagnostic.subscriptionId}
          colorScheme={colorScheme}
          error
          text={`Una suscripción guardada necesita revisión: ${diagnostic.message.replace(/\.$/, '')}. Se conservan los datos originales.`}
        />
      ))}

      {subscriptions.length ? (
        <>
          <Button colorScheme={colorScheme} disabled={addDisabled} icon="add" label="Añadir suscripción" onPress={onAdd} />
          <View style={styles.filters}>
            {FILTERS.map(({ id, label }) => (
              <ChoiceChip
                key={id}
                colorScheme={colorScheme}
                label={`${label} (${count(id)})`}
                onPress={() => onFilter(id)}
                selected={filter === id}
              />
            ))}
          </View>
          {visible.map(value => (
            <SubscriptionCard key={value.id} colorScheme={colorScheme} onPress={() => onOpen(value.id)} options={options} value={value} />
          ))}
          {visible.length ? null : <SubscriptionNotice colorScheme={colorScheme} text={NO_MATCHES} />}
        </>
      ) : (
        <>
          <EmptyState
            colorScheme={colorScheme}
            icon="event-repeat"
            message="Añade tu primera suscripción para ver fechas, importes y recordatorios."
            title="Organiza tus compromisos recurrentes"
          />
          <Button colorScheme={colorScheme} disabled={addDisabled} icon="add" label="Añadir suscripción" onPress={onAdd} />
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.xs },
  cardHeader: { alignItems: 'center', flexDirection: 'row' },
  cardTitle: { ...typography.labelLarge, flex: 1 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  info: { alignItems: 'center', justifyContent: 'center', minHeight: minTouchTarget, minWidth: minTouchTarget },
});
