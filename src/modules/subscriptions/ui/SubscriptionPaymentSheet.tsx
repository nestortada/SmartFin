import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BottomSheet, Button, Card, ChoiceChip, ErrorState, Icon, spokenMoney, Text, TextField } from '../../../shared/components';
import { colors, minTouchTarget, shape, spacing, tabularFigures, typography, type ColorScheme } from '../../../shared/theme';
import { formatCurrency } from '../../../shared/utils/formatCurrency';
import { transactionDateKey } from '../../../shared/utils/transactionDate';
import type { SubscriptionApi } from '../useCases/createSubscriptionApi';
import type {
  SubscriptionCharge,
  SubscriptionFormOptions,
  SubscriptionPaymentCandidate,
} from '../types';
import { useSubscriptionQuery } from '../hooks/useSubscriptionQuery';
import { subscriptionTransactionDate } from '../useCases/subscriptionPresentation';
import { ChargeAmounts } from './components/SubscriptionCards';
import { SubscriptionLoading, SubscriptionNotice, useAnnounce } from './components/SubscriptionNotice';
import { ChargeSummary, SheetAction } from './SubscriptionSheets';

const NO_MOVEMENTS =
  'No hay movimientos compatibles en esta búsqueda. Registra el gasto en Movimientos cuando se haya realizado y vuelve a vincularlo aquí.';

const PAGE_SIZE = 30;
const JUST_SAVED = 'Gasto recién guardado';
const NOT_LINKABLE = 'Este movimiento no se puede vincular con el cobro.';

export function SubscriptionPaymentSheet({
  colorScheme,
  charge,
  options,
  acquireApi,
  busy,
  revision,
  error,
  onClose,
  onConfirm,
  onCreateTransaction,
  manualInitially = false,
  proposedId,
}: {
  colorScheme: ColorScheme;
  charge: SubscriptionCharge;
  options: SubscriptionFormOptions;
  acquireApi: () => Promise<SubscriptionApi>;
  busy: boolean;
  revision: number;
  error?: string;
  onClose: () => void;
  onConfirm: (transactionId: string) => Promise<void>;
  onCreateTransaction?: () => void;
  manualInitially?: boolean;
  /** The movement just saved in Movimientos for this charge. */
  proposedId?: string;
}) {
  const theme = colors[colorScheme];
  const [search, setSearch] = useState('');
  const [queryText, setQueryText] = useState('');
  const [suggested, setSuggested] = useState(!manualInitially);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<SubscriptionPaymentCandidate>();
  useEffect(() => {
    if (search === queryText) return; // opening the sheet is not a search
    const timeout = setTimeout(() => {
      setQueryText(search);
      setPage(0);
    }, 250);
    return () => clearTimeout(timeout);
  }, [search, queryText]);
  const query = useCallback(async () => {
    const api = await acquireApi();
    return api.getSubscriptionPaymentCandidates({
      occurrenceId: charge.id,
      query: queryText,
      suggestedOnly: suggested,
      limit: PAGE_SIZE + 1, // the extra one only says that there is another page
      offset: page * PAGE_SIZE,
    });
  }, [acquireApi, charge.id, queryText, suggested, page]);
  const result = useSubscriptionQuery(query, revision);
  useAnnounce(result.data?.length === 0 ? NO_MOVEMENTS : undefined, result.loading);
  const proposal = useSubscriptionQuery(
    useCallback(
      async () => proposedId
        ? (await acquireApi()).getSubscriptionPaymentProposal({ occurrenceId: charge.id, transactionId: proposedId })
        : undefined,
      [acquireApi, charge.id, proposedId],
    ),
    revision,
  );
  const proposed = proposal.data;
  useAnnounce(
    proposed && (proposed.mismatch ? `${NOT_LINKABLE} ${proposed.mismatch}` : `${JUST_SAVED}: ${proposed.transaction.description}`),
    proposal.loading || busy, // once linked, it is read again before the sheet closes
  );
  const candidates = result.data?.slice(0, PAGE_SIZE);
  // Only a movement on screen can be linked: its difference with the charge is shown right under it.
  const current = candidates?.find(item => item.transaction.id === selected?.transaction.id);
  const accountName = (id: string) => options.accounts.find(item => item.id === id)?.name ?? 'Cuenta no disponible';
  const showSuggested = (value: boolean) => {
    setSuggested(value);
    setPage(0);
    setSelected(undefined);
  };
  return (
    <BottomSheet
      busy={busy}
      colorScheme={colorScheme}
      footer={
        <SheetAction
          busy={busy}
          colorScheme={colorScheme}
          disabled={!current || result.loading}
          error={error}
          label="Vincular movimiento seleccionado"
          onPress={async () => {
            if (current) await onConfirm(current.transaction.id);
          }}
        />
      }
      onClose={onClose}
      title="Vincular cobro esperado"
      visible>
      <ChargeSummary
        account={options.accounts.find(item => item.id === charge.accountId)?.name ?? 'Sin cuenta asignada'}
        charge={charge}
        colorScheme={colorScheme}
      />
      <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
        Esta acción vincula un movimiento ya registrado. No crea otro gasto ni modifica el importe esperado.
      </Text>
      {proposed ? (
        <Card colorScheme={colorScheme}>
          <Text accessibilityRole="header" style={[typography.titleMedium, { color: theme.onSurface }]}>
            {proposed.transaction.type === 'expense' ? JUST_SAVED : 'Movimiento recién guardado'}
          </Text>
          <View>
            <Text style={[typography.bodyLarge, { color: theme.onSurface }]}>{proposed.transaction.description}</Text>
            <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
              {subscriptionTransactionDate(transactionDateKey(proposed.transaction))} · {accountName(proposed.transaction.accountId)}
            </Text>
          </View>
          <ChargeAmounts actual={proposed.transaction.amount} colorScheme={colorScheme} expected={charge.expectedAmount} />
          {proposed.mismatch ? (
            <Text style={[typography.bodyMedium, { color: theme.error }]}>{NOT_LINKABLE} {proposed.mismatch}</Text>
          ) : (
            <Button
              busy={busy}
              colorScheme={colorScheme}
              icon="link"
              label="Vincular este gasto"
              onPress={() => onConfirm(proposed.transaction.id)}
              variant={current ? 'secondary' : 'primary'}
            />
          )}
        </Card>
      ) : proposedId && proposal.loading ? (
        <SubscriptionLoading colorScheme={colorScheme} />
      ) : proposal.error ? (
        <ErrorState colorScheme={colorScheme} message={proposal.error} onRetry={proposal.reload} />
      ) : null}
      {/* Not until the one just saved is known: it would be registered twice. */}
      {onCreateTransaction && (!proposedId || proposed?.mismatch) ? (
        <View style={styles.block}>
          <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
            ¿Ya pagaste y todavía no registraste el gasto? Regístralo en Movimientos y después selecciónalo para vincularlo.
          </Text>
          <Button colorScheme={colorScheme} disabled={busy} label="Registrar nuevo gasto" onPress={onCreateTransaction} variant="secondary" />
        </View>
      ) : null}
      <TextField
        colorScheme={colorScheme}
        disabled={busy}
        label="Buscar movimientos"
        onChangeText={text => {
          setSearch(text);
          setSuggested(false);
          setPage(0);
          setSelected(undefined);
        }}
        placeholder="Comercio, importe o referencia"
        value={search}
      />
      <View style={styles.row}>
        <ChoiceChip colorScheme={colorScheme} disabled={busy} label="Sugeridos" onPress={() => showSuggested(true)} selected={suggested} />
        <ChoiceChip colorScheme={colorScheme} disabled={busy} label="Todos compatibles" onPress={() => showSuggested(false)} selected={!suggested} />
      </View>
      {result.loading ? <SubscriptionLoading colorScheme={colorScheme} />
        : result.error ? <ErrorState colorScheme={colorScheme} message={result.error} onRetry={result.reload} />
          : result.data?.length === 0 ? <SubscriptionNotice colorScheme={colorScheme} text={NO_MOVEMENTS} />
            : candidates?.map(candidate => (
              <View key={candidate.transaction.id} style={styles.block}>
                <Candidate
                  account={accountName(candidate.transaction.accountId)}
                  candidate={candidate}
                  checked={candidate === current}
                  colorScheme={colorScheme}
                  disabled={busy}
                  onPress={() => setSelected(candidate)}
                />
                {candidate === current ? (
                  <ChargeAmounts actual={candidate.transaction.amount} colorScheme={colorScheme} expected={charge.expectedAmount} />
                ) : null}
              </View>
            ))}
      <View style={styles.row}>
        {page > 0 ? (
          <Button colorScheme={colorScheme} disabled={busy} label="Anteriores" onPress={() => setPage(value => value - 1)} variant="secondary" />
        ) : null}
        {(result.data?.length ?? 0) > PAGE_SIZE ? (
          <Button colorScheme={colorScheme} disabled={busy} label="Más movimientos" onPress={() => setPage(value => value + 1)} variant="secondary" />
        ) : null}
      </View>
    </BottomSheet>
  );
}

/** The mark says which one is chosen, besides the colour. */
function Candidate({ account, candidate, checked, colorScheme, disabled, onPress }: {
  account: string;
  candidate: SubscriptionPaymentCandidate;
  checked: boolean;
  colorScheme: ColorScheme;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = colors[colorScheme];
  const { transaction, score, reasons } = candidate;
  const money = formatCurrency(transaction.amount, 'COP');
  const date = subscriptionTransactionDate(transactionDateKey(transaction));
  const match = score ? `Coincidencia ${score}/100` : undefined;
  const main = theme[checked ? 'onPrimaryContainer' : 'onSurface'];
  const secondary = theme[checked ? 'onPrimaryContainerVariant' : 'onSurfaceVariant'];
  return (
    <Pressable
      // The label replaces the texts inside, so the rest is a hint, as in the list of subscriptions.
      accessibilityHint={[spokenMoney(money, 'COP'), date, account, match, ...reasons].filter(Boolean).join(', ')}
      accessibilityLabel={`Seleccionar ${transaction.description}`}
      accessibilityRole="radio"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.candidate, { backgroundColor: checked ? theme.primaryContainer : theme.surfaceContainerHigh }]}>
      <Icon
        color={checked ? 'onPrimaryContainer' : 'onSurfaceVariant'}
        colorScheme={colorScheme}
        name={checked ? 'radio-button-checked' : 'radio-button-unchecked'}
      />
      <View style={styles.candidateText}>
        <Text style={[typography.titleMedium, { color: main }]}>{transaction.description}</Text>
        <Text style={[typography.titleMedium, tabularFigures, { color: main }]}>{money}</Text>
        <Text style={[typography.bodyMedium, { color: secondary }]}>{date} · {account}</Text>
        {[match, ...reasons].filter(Boolean).map(text => (
          <Text key={text} style={[typography.bodyMedium, { color: secondary }]}>{text}</Text>
        ))}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  candidate: {
    alignItems: 'center',
    borderRadius: shape.medium,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: minTouchTarget,
    padding: spacing.lg,
  },
  candidateText: { flex: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
