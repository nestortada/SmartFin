import React, { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Switch, useWindowDimensions, View } from 'react-native';
import { BottomSheet, Button, Card, ChoiceChip, MoneyField, Text, TextField } from '../../../shared/components';
import { useHasDraft, useWriteGuard } from '../../../shared/hooks';
import { colors, minTouchTarget, spacing, typography, type ColorScheme } from '../../../shared/theme';
import { TOO_MANY_DECIMALS_MESSAGE } from '../../../shared/utils/copAmountValidation';
import type {
  Subscription,
  SubscriptionAccountMove,
  SubscriptionFormOptions,
  SubscriptionInput,
} from '../types';
import { useSubscriptionQuery } from '../hooks/useSubscriptionQuery';
import {
  accountMoveText,
  draftWithAnchorDate,
  previewSubscriptionDate,
  formatSubscriptionAmountInput,
  RECURRENCE_LABELS,
  selectableSubscriptionAccounts,
  subscriptionDate,
  subscriptionDraft,
  subscriptionInputFromDraft,
  type SubscriptionFormDraft,
} from '../useCases/subscriptionPresentation';
import { CivilDateField } from './components/CivilDateField';
import { SelectField } from './components/PickerField';
import { SubscriptionNotice, useAnnounce } from './components/SubscriptionNotice';
import { SheetAction } from './SubscriptionSheets';

const NEEDS_CATEGORY = 'Selecciona primero una categoría de gasto.';
// Their own field already shows them.
const SHOWN_BY_FIELD = [NEEDS_CATEGORY, TOO_MANY_DECIMALS_MESSAGE];

export function SubscriptionForm({
  colorScheme,
  subscription,
  options,
  busy,
  sheetError,
  onClearError,
  onSheetChange,
  onSave,
  onCreateReference,
  onDraftChange,
  readAccountMove,
  revision,
}: {
  colorScheme: ColorScheme;
  subscription?: Subscription;
  options: SubscriptionFormOptions;
  busy: boolean;
  /** Shown in the sheet of a new category; the screen shows the one of the form. */
  sheetError?: string;
  onClearError?: () => void;
  onSheetChange?: (open: boolean) => void;
  onSave: (input: SubscriptionInput) => Promise<boolean>;
  onCreateReference?: (
    name: string,
    categoryId?: string,
  ) => Promise<string | undefined>;
  onDraftChange?: (hasDraft: boolean) => void;
  /** The unpaid charges that would change to that account when saving. */
  readAccountMove?: (accountId?: string) => Promise<SubscriptionAccountMove>;
  revision?: number;
}) {
  const theme = colors[colorScheme];
  const secondary = [typography.bodyMedium, { color: theme.onSurfaceVariant }];
  const [draft, setDraft] = useState(() => subscriptionDraft(subscription));
  const hasDraft = useHasDraft(true, draft);
  // The saved day counts as chosen; an emptied field does not.
  const [dayChosen, setDayChosen] = useState(!!subscription);
  useEffect(() => onDraftChange?.(hasDraft), [hasDraft, onDraftChange]);
  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState<'category' | 'subcategory'>();
  const sheetOpen = creating !== undefined;
  useEffect(() => {
    onSheetChange?.(sheetOpen);
    return () => onSheetChange?.(false);
  }, [onSheetChange, sheetOpen]);
  const [referenceName, setReferenceName] = useState('');
  const guard = useWriteGuard();
  // Said here and not by the notice, so that a second try with the same mistake is heard too.
  const fail = (message: string) => {
    setError(message);
    AccessibilityInfo.announceForAccessibility(message);
  };
  const startCreate = (kind: 'category' | 'subcategory') => {
    setReferenceName('');
    setError(undefined);
    setCreating(kind);
  };
  const createReference = async () => {
    if (!onCreateReference || !creating || busy) return;
    const id = await onCreateReference(
      referenceName,
      creating === 'subcategory' ? draft.categoryId : undefined,
    );
    if (id) {
      setDraft(current =>
        creating === 'category'
          ? { ...current, categoryId: id, subcategoryId: '' }
          : { ...current, subcategoryId: id },
      );
      setCreating(undefined);
    }
  };
  const update = <K extends keyof SubscriptionFormDraft>(
    key: K,
    value: SubscriptionFormDraft[K],
  ) => setDraft(current => ({ ...current, [key]: value }));
  let preview: string | undefined;
  try {
    preview = subscriptionDate(previewSubscriptionDate(draft), true);
  } catch {
    /* Incomplete drafts have no preview. */
  }
  const monthly =
    !['weekly', 'biweekly'].includes(draft.periodicity) &&
    (draft.periodicity !== 'custom' || draft.unit === 'months');
  const accountId = draft.accountId || undefined;
  const accountChanged = !!subscription && accountId !== subscription.accountId;
  const move = useSubscriptionQuery(
    useCallback(
      async () => accountChanged && readAccountMove ? { accountId, counts: await readAccountMove(accountId) } : undefined,
      [accountChanged, accountId, readAccountMove],
    ),
    revision,
  );
  // Never the answer of the account chosen before.
  const moveCounts = accountChanged && move.data?.accountId === accountId ? move.data?.counts : undefined;
  const moveText = moveCounts && accountMoveText(
    moveCounts,
    accountId && (options.accounts.find(value => value.id === accountId)?.name ?? 'Cuenta no disponible'),
  );
  const moveError = accountChanged && move.error ? 'No se pudo comprobar qué cobros cambian de cuenta.' : undefined;
  useAnnounce(moveText ?? moveError, accountChanged && move.loading);
  const save = async () => {
    onClearError?.();
    let input: SubscriptionInput;
    try {
      input = subscriptionInputFromDraft(draft);
    } catch (reason) {
      fail(reason instanceof Error ? reason.message : 'Revisa los datos.');
      return;
    }
    setError(undefined);
    await onSave(input);
  };
  const accounts = selectableSubscriptionAccounts(options);
  // The one of the subscription, also when it can no longer be chosen: the form never changes it by itself.
  const account = options.accounts.find(value => value.id === draft.accountId);
  const accountWarning = !draft.accountId || accounts.some(value => value.id === draft.accountId) ? undefined
    : account && account.status !== 'active'
      ? `Está ${account.status === 'closed' ? 'cerrada' : 'inactiva'}. Se conserva mientras no elijas otra.`
      : 'Ya no se puede elegir para una suscripción.';
  const field = { colorScheme, disabled: busy };
  // With large text and the keyboard open, a fixed button leaves no room for the field: there it scrolls with it.
  const largeText = useWindowDimensions().fontScale > 1.3;
  const saveReference = (
    <SheetAction busy={busy} colorScheme={colorScheme} error={sheetError} label="Guardar categoría o subcategoría" onPress={createReference} />
  );
  const heading = (text: string) => (
    <Text accessibilityRole="header" style={[styles.heading, { color: theme.onSurface }]}>{text}</Text>
  );
  return (
    <>
      <Text style={secondary}>Una suscripción es un cobro esperado. Guardarla no crea un gasto ni descuenta dinero.</Text>
      <Card colorScheme={colorScheme}>
        {heading('Datos del servicio')}
        <TextField {...field} label="Nombre" onChangeText={value => update('name', value)} placeholder="Ej. Netflix" value={draft.name} />
        <TextField {...field} label="Comercio (opcional)" onChangeText={value => update('merchantName', value)} value={draft.merchantName} />
        <MoneyField
          {...field}
          label="Importe en COP"
          onChangeText={value => update('amount', value)}
          value={formatSubscriptionAmountInput(draft.amount)}
        />
      </Card>
      <Card colorScheme={colorScheme}>
        {heading('Organización')}
        <SelectField
          {...field}
          label="Cuenta (opcional)"
          onChange={value => update('accountId', value)}
          options={[{ id: '', name: 'Sin cuenta asignada' }, ...accounts]}
          shown={account?.name ?? 'Cuenta no disponible'}
          value={draft.accountId}
          warning={accountWarning}
        />
        {moveText ? <SubscriptionNotice colorScheme={colorScheme} text={moveText} />
          : moveError ? (
            <SubscriptionNotice
              action="Reintentar"
              colorScheme={colorScheme}
              error
              onPress={() => { void move.reload(); }}
              text={moveError}
            />
          ) : null}
        <SelectField
          {...field}
          createLabel="Crear categoría"
          label="Categoría de gasto (opcional)"
          onChange={value =>
            setDraft(current => ({
              ...current,
              categoryId: value,
              subcategoryId: '',
            }))
          }
          onCreate={onCreateReference ? () => startCreate('category') : undefined}
          options={[
            { id: '', name: 'Sin categoría' },
            ...options.categories.filter(value => value.type === 'expense'),
          ]}
          value={draft.categoryId}
        />
        <SelectField
          {...field}
          createLabel="Crear subcategoría"
          label="Subcategoría (opcional)"
          onChange={value => update('subcategoryId', value)}
          onCreate={
            onCreateReference
              ? () => {
                  if (!draft.categoryId) fail(NEEDS_CATEGORY);
                  else startCreate('subcategory');
                }
              : undefined
          }
          options={[
            { id: '', name: 'Sin subcategoría' },
            ...options.subcategories.filter(
              value => value.isActive && value.categoryId === draft.categoryId,
            ),
          ]}
          value={draft.subcategoryId}
          warning={error === NEEDS_CATEGORY && !draft.categoryId ? error : undefined}
        />
      </Card>
      <Card colorScheme={colorScheme}>
        {heading('Programación')}
        <CivilDateField
          {...field}
          label="Fecha contractual de anclaje"
          onChange={value => setDraft(current => draftWithAnchorDate(current, value, dayChosen))}
          value={draft.anchorDate}
        />
        <SelectField
          {...field}
          label="Periodicidad"
          onChange={value => update('periodicity', value as SubscriptionFormDraft['periodicity'])}
          options={Object.entries(RECURRENCE_LABELS).map(([id, name]) => ({ id, name }))}
          value={draft.periodicity}
        />
        {draft.periodicity === 'custom' ? (
          <>
            <TextField
              {...field}
              keyboardType="number-pad"
              label="Cada cuántos periodos"
              onChangeText={value => update('interval', value)}
              value={draft.interval}
            />
            <SelectField
              {...field}
              label="Unidad"
              onChange={value => update('unit', value as SubscriptionFormDraft['unit'])}
              options={[
                { id: 'days', name: 'Días' },
                { id: 'weeks', name: 'Semanas' },
                { id: 'months', name: 'Meses' },
              ]}
              value={draft.unit}
            />
          </>
        ) : null}
        {monthly ? (
          <TextField
            {...field}
            hint="En meses más cortos se utiliza el último día disponible y se conserva el día contractual."
            keyboardType="number-pad"
            label="Día contractual (1–31)"
            onChangeText={value => {
              setDayChosen(value.trim() !== '');
              update('billingDay', value);
            }}
            value={draft.billingDay}
          />
        ) : null}
        <Card colorScheme={colorScheme} tone="primary">
          <View accessible>
            <Text style={[typography.labelLarge, { color: theme.onPrimaryContainerVariant }]}>Próxima fecha contractual</Text>
            <Text style={[typography.titleMedium, { color: theme.onPrimaryContainer }]}>{preview ?? 'Completa una programación válida'}</Text>
          </View>
        </Card>
      </Card>
      <Card colorScheme={colorScheme}>
        <View style={styles.switchRow}>
          {heading('Recordatorios')}
          <Switch
            accessibilityLabel="Activar recordatorios"
            disabled={busy}
            onValueChange={value => update('enabled', value)}
            style={styles.switch}
            thumbColor={theme[draft.enabled ? 'onPrimary' : 'onSurfaceVariant']}
            trackColor={{ true: theme.primary, false: theme.outlineVariant }}
            value={draft.enabled}
          />
        </View>
        {draft.enabled ? (
          <>
            <Text style={secondary}>Elige cuándo recibir avisos en este dispositivo.</Text>
            <View style={styles.chips}>
              {[...new Set([0, 1, 3, 5, ...draft.offsets])]
                .sort((a, b) => a - b)
                .map(offset => (
                  <ChoiceChip
                    key={offset}
                    {...field}
                    label={offset === 0 ? 'Mismo día' : `${offset} ${offset === 1 ? 'día' : 'días'} antes`}
                    onPress={() =>
                      update(
                        'offsets',
                        draft.offsets.includes(offset)
                          ? draft.offsets.filter(value => value !== offset)
                          : [...draft.offsets, offset],
                      )
                    }
                    selected={draft.offsets.includes(offset)}
                  />
                ))}
            </View>
            <TextField
              {...field}
              label="Hora local (HH:mm)"
              onChangeText={value => update('time', value)}
              placeholder="09:00"
              value={draft.time}
            />
          </>
        ) : (
          <Text style={secondary}>Los cobros seguirán registrados sin avisos.</Text>
        )}
      </Card>
      {subscription ? (
        <Text style={secondary}>
          Los pagos anteriores conservarán sus importes. Precio y programación nuevos afectan únicamente pendientes posteriores a hoy.
        </Text>
      ) : null}
      {error && !SHOWN_BY_FIELD.includes(error) ? <SubscriptionNotice colorScheme={colorScheme} error text={error} /> : null}
      <Button
        busy={busy}
        colorScheme={colorScheme}
        // What moves is said before saving.
        disabled={accountChanged && !moveCounts}
        icon="check-circle"
        label={busy ? 'Guardando…' : subscription ? 'Guardar cambios' : 'Crear suscripción'}
        onPress={save}
      />
      {creating ? (
        <BottomSheet
          busy={busy}
          colorScheme={colorScheme}
          footer={largeText ? undefined : saveReference}
          onClose={() => guard.leave(referenceName.trim() !== '', () => setCreating(undefined))}
          title={creating === 'category' ? 'Nueva categoría de gasto' : 'Nueva subcategoría'}
          visible>
          <TextField {...field} label="Nombre de la categoría o subcategoría" onChangeText={setReferenceName} value={referenceName} />
          {largeText ? saveReference : null}
        </BottomSheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  heading: { ...typography.titleMedium, flexShrink: 1 },
  switch: { minHeight: minTouchTarget, minWidth: minTouchTarget },
  switchRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, justifyContent: 'space-between', minHeight: minTouchTarget },
});
