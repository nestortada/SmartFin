import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, ChoiceChip, ErrorState, MoneyText, Text } from '../../../shared/components';
import { colors, spacing, typography, type ColorScheme } from '../../../shared/theme';
import type { SubscriptionApi } from '../useCases/createSubscriptionApi';
import type { SubscriptionCharge, SubscriptionFormOptions } from '../types';
import { useSubscriptionQuery } from '../hooks/useSubscriptionQuery';
import {
  expectedChargeTotal,
  chargeRange,
  civilDateError,
  groupCharges,
  subscriptionDate,
} from '../useCases/subscriptionPresentation';
import { CivilDateField } from './components/CivilDateField';
import { ChargeCard } from './components/SubscriptionCards';
import { SubscriptionLoading, SubscriptionNotice, useAnnounce } from './components/SubscriptionNotice';

const NO_CHARGES = 'No hay cobros próximos dentro de este periodo.';

export function SubscriptionUpcoming({
  colorScheme,
  acquireApi,
  revision,
  options,
  busy,
  onLink,
  onSkip,
}: {
  colorScheme: ColorScheme;
  acquireApi: () => Promise<SubscriptionApi>;
  revision: number;
  options: SubscriptionFormOptions;
  busy: boolean;
  onLink: (charge: SubscriptionCharge) => void;
  onSkip: (charge: SubscriptionCharge) => void;
}) {
  const [days, setDays] = useState<7 | 30 | 'custom'>(7);
  const [range, setRange] = useState(() => chargeRange(7));
  // A date still being typed: the charges are asked for only with complete ones.
  const [unfinished, setUnfinished] = useState<{ from?: string; to?: string }>({});
  useEffect(() => {
    if (days !== 'custom') setRange(chargeRange(days));
  }, [days, revision]);
  const [page, setPage] = useState(0);
  const query = useCallback(async () => {
    const api = await acquireApi();
    return {
      range, // the dates of these charges, while the next ones load
      charges: await api.getUpcomingSubscriptionCharges(range),
      overdue: await api.getOverdueSubscriptionCharges({
        limit: 50,
        offset: page * 50,
      }),
    };
  }, [acquireApi, range, page]);
  const result = useSubscriptionQuery(query, revision);
  useAnnounce(result.data?.charges.length === 0 ? NO_CHARGES : undefined, result.loading);
  const total = result.data ? expectedChargeTotal(result.data.charges) : 0;
  const theme = colors[colorScheme];
  const chargeCard = (value: SubscriptionCharge) => (
    <ChargeCard
      key={value.id}
      busy={busy}
      colorScheme={colorScheme}
      onLink={() => onLink(value)}
      onSkip={() => onSkip(value)}
      options={options}
      value={value}
    />
  );
  const dateField = (key: 'from' | 'to', label: string) => {
    const typed = unfinished[key];
    return (
      <CivilDateField
        colorScheme={colorScheme}
        error={typed === undefined ? undefined : civilDateError(typed)}
        label={label}
        onChange={value => {
          const valid = !civilDateError(value);
          setUnfinished(current => ({ ...current, [key]: valid ? undefined : value }));
          if (valid) setRange(current => ({ ...current, [key]: value }));
        }}
        value={typed ?? range[key]}
      />
    );
  };
  const heading = (text: string) => (
    <Text accessibilityRole="header" style={[typography.titleMedium, { color: theme.onSurface }]}>{text}</Text>
  );
  return (
    <>
      <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
        Una suscripción representa un cobro esperado. SmartFin no descuenta dinero automáticamente.
      </Text>
      <View style={styles.row}>
        {([7, 30, 'custom'] as const).map(value => (
          <ChoiceChip
            key={value}
            colorScheme={colorScheme}
            label={value === 'custom' ? 'Personalizado' : `Próximos ${value} días`}
            onPress={() => {
              setDays(value);
              setUnfinished({});
              if (value !== 'custom') setRange(chargeRange(value));
            }}
            selected={days === value}
          />
        ))}
      </View>
      {days === 'custom' ? (
        <Card colorScheme={colorScheme}>
          {dateField('from', 'Desde')}
          {dateField('to', 'Hasta (incluido)')}
        </Card>
      ) : null}
      {result.loading ? (
        <SubscriptionLoading colorScheme={colorScheme} />
      ) : result.error ? (
        <ErrorState colorScheme={colorScheme} message={result.error} onRetry={result.reload} />
      ) : result.data ? (
        <>
          <Card colorScheme={colorScheme} tone="primary">
            <View>
              <Text importantForAccessibility="no" style={[typography.labelLarge, { color: theme.onPrimaryContainerVariant }]}>
                Compromisos del periodo
              </Text>
              <MoneyText
                colorScheme={colorScheme}
                label="Compromisos del periodo"
                labelHidden
                money={{ amount: total, currency: 'COP' }}
                tone="primary"
                variant="headlineMedium"
              />
              <Text style={[typography.bodyMedium, { color: theme.onPrimaryContainerVariant }]}>
                {result.data.charges.length} próximos · {subscriptionDate(result.data.range.from)} a {subscriptionDate(result.data.range.to)}
              </Text>
            </View>
          </Card>
          {result.data.overdue.length || page > 0 ? (
            <View style={styles.group}>
              {heading('Cobros vencidos sin conciliar')}
              {result.data.overdue.map(chargeCard)}
              <View style={styles.row}>
                {page > 0 ? (
                  <Button colorScheme={colorScheme} label="Vencidos anteriores" onPress={() => setPage(value => value - 1)} variant="secondary" />
                ) : null}
                {result.data.overdue.length === 50 ? (
                  <Button colorScheme={colorScheme} label="Más vencidos" onPress={() => setPage(value => value + 1)} variant="secondary" />
                ) : null}
              </View>
            </View>
          ) : null}
          {groupCharges(result.data.charges).map(group => (
            <View key={group.date} style={styles.group}>
              {heading(subscriptionDate(group.date, true))}
              {group.items.map(chargeCard)}
            </View>
          ))}
          {result.data.charges.length ? null : (
            <SubscriptionNotice colorScheme={colorScheme} text={NO_CHARGES} />
          )}
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
