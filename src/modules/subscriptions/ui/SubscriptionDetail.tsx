import React, { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, ErrorState, Icon, MoneyText, Text } from '../../../shared/components';
import { colors, spacing, typography, type ColorScheme } from '../../../shared/theme';
import type { SubscriptionApi } from '../useCases/createSubscriptionApi';
import type {
  Subscription,
  SubscriptionCharge,
  SubscriptionFormOptions,
  SubscriptionHistoryItem,
} from '../types';
import { useSubscriptionQuery } from '../hooks/useSubscriptionQuery';
import { recurrenceLabel, SKIP_LABELS, subscriptionDate } from '../useCases/subscriptionPresentation';
import { ChargeActions, ChargeAmounts, chargeHint, StatusTag } from './components/SubscriptionCards';
import { SubscriptionLoading, SubscriptionNotice, useAnnounce } from './components/SubscriptionNotice';

const EMPTY_HISTORY = 'Todavía no hay cobros en esta página.';

export function SubscriptionDetail({
  colorScheme,
  value,
  options,
  acquireApi,
  revision,
  busy,
  onEdit,
  onStatus,
  onLink,
  onSkip,
  onMovement,
  onEditAmount,
}: {
  colorScheme: ColorScheme;
  value: Subscription;
  options: SubscriptionFormOptions;
  acquireApi: () => Promise<SubscriptionApi>;
  revision: number;
  busy: boolean;
  onEdit: () => void;
  onStatus: (action: 'pause' | 'resume' | 'cancel') => void;
  onLink: (charge: SubscriptionCharge) => void;
  onSkip: (charge: SubscriptionCharge) => void;
  onMovement: (item: SubscriptionHistoryItem) => void;
  onEditAmount: (charge: SubscriptionCharge) => void;
}) {
  const theme = colors[colorScheme];
  const secondary = [typography.bodyMedium, { color: theme.onSurfaceVariant }];
  const [page, setPage] = useState(0);
  const query = useCallback(async () => {
    const api = await acquireApi();
    return api.getSubscriptionHistory(value.id, {
      limit: 50,
      offset: page * 50,
    });
  }, [acquireApi, value.id, page]);
  const result = useSubscriptionQuery(query, revision);
  useAnnounce(result.data?.length === 0 ? EMPTY_HISTORY : undefined, result.loading);
  const account = options.accounts.find(item => item.id === value.accountId);
  const category = options.categories.find(item => item.id === value.categoryId);
  const subcategory = options.subcategories.find(item => item.id === value.subcategoryId);
  const { enabled, offsets, hour, minute } = value.reminders;
  const facts: [icon: string, label: string, text: string][] = [
    ['event-repeat', 'Próximo cobro', value.status === 'active' && value.nextChargeDate
      ? subscriptionDate(value.nextChargeDate, true)
      : 'Sin nuevos cobros programados'],
    ['account-balance-wallet', 'Cuenta', account?.name ?? (value.accountId ? 'Cuenta no disponible' : 'Sin asignar')],
    ['category', 'Categoría', `${category?.name ?? 'Sin categoría'}${subcategory ? ` › ${subcategory.name}` : ''}`],
    ['alarm', 'Recordatorios', enabled
      ? `${offsets.map(offset => (offset === 0 ? 'Mismo día' : offset === 1 ? '1 día antes' : `${offset} días antes`)).join(' · ')} a las ${
        String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
      : 'Desactivados'],
  ];
  return (
    <>
      <Card colorScheme={colorScheme}>
        <View style={styles.block}>
          <Text accessibilityRole="header" style={[typography.titleLarge, { color: theme.onSurface }]}>{value.name}</Text>
          <Text style={secondary}>{value.merchantName ?? 'Servicio recurrente'}</Text>
          <StatusTag colorScheme={colorScheme} status={value.status} />
        </View>
        <View style={styles.block}>
          <MoneyText
            colorScheme={colorScheme}
            label="Importe esperado"
            money={{ amount: value.amount, currency: 'COP' }}
            variant="headlineSmall"
          />
          <Text style={secondary}>{recurrenceLabel(value.recurrence)} · Día contractual {value.billingDay}</Text>
        </View>
        {facts.map(([icon, label, text]) => (
          <View key={label} accessibilityLabel={`${label}: ${text}`} accessible style={styles.fact}>
            <Icon color="onSurfaceVariant" colorScheme={colorScheme} name={icon} />
            <View style={styles.flex}>
              <Text style={[typography.labelLarge, { color: theme.onSurfaceVariant }]}>{label}</Text>
              <Text style={[typography.bodyLarge, { color: theme.onSurface }]}>{text}</Text>
            </View>
          </View>
        ))}
      </Card>
      {value.accountId && (!account || account.status !== 'active') ? (
        <SubscriptionNotice
          colorScheme={colorScheme}
          error
          text="La cuenta asociada está cerrada o no disponible. Su referencia se conserva; edita la suscripción para elegir otra cuenta."
        />
      ) : null}
      {value.status !== 'cancelled' ? (
        <View style={styles.actions}>
          <Button colorScheme={colorScheme} disabled={busy} icon="edit" label="Editar suscripción" onPress={onEdit} variant="secondary" />
          <Button
            colorScheme={colorScheme}
            disabled={busy}
            icon={value.status === 'paused' ? 'play-arrow' : 'pause'}
            label={value.status === 'paused' ? 'Reanudar' : 'Pausar'}
            onPress={() => onStatus(value.status === 'paused' ? 'resume' : 'pause')}
            variant="secondary"
          />
          <Button colorScheme={colorScheme} disabled={busy} icon="cancel" label="Cancelar" onPress={() => onStatus('cancel')} variant="text" />
        </View>
      ) : null}
      <Text style={secondary}>Cancelar el compromiso en SmartFin conserva el historial y no cancela el servicio con su proveedor.</Text>
      <Text accessibilityRole="header" style={[typography.titleMedium, { color: theme.onSurface }]}>Historial de cobros y conciliación</Text>
      {result.loading ? <SubscriptionLoading colorScheme={colorScheme} />
        : result.error ? <ErrorState colorScheme={colorScheme} message={result.error} onRetry={result.reload} />
          : result.data?.length === 0 ? <SubscriptionNotice colorScheme={colorScheme} text={EMPTY_HISTORY} />
            : result.data?.map(item => {
              const charge = { ...item, subscriptionName: value.name };
              return (
                <Card key={item.id} colorScheme={colorScheme}>
                  <View style={styles.block}>
                    <Text style={[typography.titleMedium, { color: theme.onSurface }]}>{subscriptionDate(item.expectedDate, true)}</Text>
                    <StatusTag colorScheme={colorScheme} status={item.status} />
                    <ChargeAmounts actual={item.actualAmount} colorScheme={colorScheme} expected={item.expectedAmount} />
                    {item.skipReason ? <Text style={secondary}>{SKIP_LABELS[item.skipReason]}</Text> : null}
                    {item.notes ? <Text style={secondary}>{item.notes}</Text> : null}
                  </View>
                  {item.status !== 'skipped' ? (
                    <Button
                      accessibilityHint={chargeHint(charge)}
                      colorScheme={colorScheme}
                      disabled={busy}
                      icon="edit"
                      label="Editar importe de este cobro"
                      onPress={() => onEditAmount(charge)}
                      variant="text"
                    />
                  ) : null}
                  {item.transaction ? (
                    <Button
                      colorScheme={colorScheme}
                      icon="receipt-long"
                      label={`Ver movimiento: ${item.transaction.description}`}
                      onPress={() => onMovement(item)}
                      variant="secondary"
                    />
                  ) : null}
                  {item.status === 'pending' || item.status === 'overdue' ? (
                    <ChargeActions busy={busy} charge={charge} colorScheme={colorScheme} onLink={() => onLink(charge)} onSkip={() => onSkip(charge)} />
                  ) : null}
                </Card>
              );
            })}
      <View style={styles.actions}>
        {page > 0 ? (
          <Button colorScheme={colorScheme} label="Página anterior" onPress={() => setPage(current => current - 1)} variant="secondary" />
        ) : null}
        {result.data?.length === 50 ? (
          <Button colorScheme={colorScheme} label="Más historial" onPress={() => setPage(current => current + 1)} variant="secondary" />
        ) : null}
      </View>
      <Text style={secondary}>Los cobros anteriores conservan sus importes históricos aunque cambie el precio o la programación.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  block: { gap: spacing.xs },
  fact: { alignItems: 'center', flexDirection: 'row', gap: spacing.md },
  flex: { flex: 1 },
});
