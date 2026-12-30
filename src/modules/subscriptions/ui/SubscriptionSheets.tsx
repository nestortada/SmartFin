import React from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { BottomSheet, Button, MoneyField, MoneyText, Text, TextField } from '../../../shared/components';
import { colors, spacing, typography, type ColorScheme } from '../../../shared/theme';
import { transactionDateKey } from '../../../shared/utils/transactionDate';
import type { Subscription, SubscriptionCharge, SubscriptionHistoryItem, SubscriptionSyncResult } from '../types';
import { formatSubscriptionAmountInput, subscriptionDate, subscriptionTransactionDate } from '../useCases/subscriptionPresentation';
import { SubscriptionNotice } from './components/SubscriptionNotice';

type SheetProps = { colorScheme: ColorScheme; onClose: () => void };
type ActionSheetProps = SheetProps & { busy: boolean; error?: string; onConfirm: () => Promise<void> };

/** The error stays next to the action that failed, also with a long content above. */
export function SheetAction({ busy, colorScheme, disabled, error, label, onPress }: {
  busy: boolean;
  colorScheme: ColorScheme;
  disabled?: boolean;
  error?: string;
  label: string;
  onPress: () => Promise<void>;
}) {
  return (
    <View style={styles.footer}>
      {error ? (
        <ScrollView nestedScrollEnabled style={styles.error}><SubscriptionNotice colorScheme={colorScheme} error text={error} /></ScrollView>
      ) : null}
      <Button busy={busy} colorScheme={colorScheme} disabled={disabled} label={label} onPress={onPress} />
    </View>
  );
}

function Paragraph({ children, colorScheme }: { children: React.ReactNode; colorScheme: ColorScheme }) {
  return <Text style={[typography.bodyMedium, { color: colors[colorScheme].onSurfaceVariant }]}>{children}</Text>;
}

/** Which charge the sheet is about. */
export function ChargeSummary({ charge, colorScheme, account }: { charge: SubscriptionCharge; colorScheme: ColorScheme; account?: string }) {
  return (
    <View style={styles.block}>
      <MoneyText colorScheme={colorScheme} label={charge.subscriptionName} money={{ amount: charge.expectedAmount, currency: 'COP' }} />
      <Paragraph colorScheme={colorScheme}>{[subscriptionDate(charge.expectedDate, true), account].filter(Boolean).join(' · ')}</Paragraph>
    </View>
  );
}

export function ChargeAmountSheet({ amount, amountError, busy, charge, colorScheme, error, onChangeAmount, onClose, onConfirm }: ActionSheetProps & {
  amount: string;
  amountError?: string;
  charge: SubscriptionCharge;
  onChangeAmount: (amount: string) => void;
}) {
  return (
    <BottomSheet
      busy={busy}
      colorScheme={colorScheme}
      footer={<SheetAction busy={busy} colorScheme={colorScheme} error={error} label="Guardar importe de este cobro" onPress={onConfirm} />}
      onClose={onClose}
      title="Importe de este cobro"
      visible>
      <ChargeSummary charge={charge} colorScheme={colorScheme} />
      <MoneyField
        colorScheme={colorScheme}
        disabled={busy}
        error={amountError}
        label="Importe esperado de este cobro"
        onChangeText={onChangeAmount}
        value={formatSubscriptionAmountInput(amount)}
      />
      <Paragraph colorScheme={colorScheme}>
        Cambia únicamente el importe esperado de esta fecha. El precio contractual, otros meses y el importe del movimiento real se conservan.
      </Paragraph>
    </BottomSheet>
  );
}

export function SkipChargeSheet({ busy, charge, colorScheme, error, notes, onChangeNotes, onClose, onConfirm }: ActionSheetProps & {
  charge: SubscriptionCharge;
  notes: string;
  onChangeNotes: (notes: string) => void;
}) {
  return (
    <BottomSheet
      busy={busy}
      colorScheme={colorScheme}
      footer={<SheetAction busy={busy} colorScheme={colorScheme} error={error} label="Confirmar salto" onPress={onConfirm} />}
      onClose={onClose}
      title="Saltar este cobro"
      visible>
      <ChargeSummary charge={charge} colorScheme={colorScheme} />
      <Paragraph colorScheme={colorScheme}>
        Este cobro se marcará como saltado. La suscripción continuará con el siguiente periodo.
      </Paragraph>
      <TextField colorScheme={colorScheme} disabled={busy} label="Nota opcional" multiline onChangeText={onChangeNotes} value={notes} />
    </BottomSheet>
  );
}

const STATUS_ACTIONS = {
  pause: {
    title: 'Pausar suscripción',
    confirm: 'Confirmar pausa',
    text: 'Los pendientes futuros se marcarán como saltados por pausa y dejarán de proyectarse. Sus recordatorios se cancelarán. Los cobros de hoy y anteriores se conservan.',
  },
  resume: {
    title: 'Reanudar suscripción',
    confirm: 'Confirmar reanudación',
    text: 'Se calculará el siguiente cobro desde hoy. No se recuperarán periodos transcurridos durante la pausa.',
  },
  cancel: {
    title: 'Cancelar compromiso',
    confirm: 'Cancelar compromiso definitivamente',
    text: 'Esta acción es definitiva dentro de SmartFin. Los pendientes futuros dejarán de proyectarse y se cancelarán sus recordatorios. El historial y los cobros de hoy o anteriores se conservan.',
  },
};

export function StatusSheet({ action, busy, colorScheme, error, onClose, onConfirm, subscription }: ActionSheetProps & {
  action: keyof typeof STATUS_ACTIONS;
  subscription: Subscription;
}) {
  const { confirm, text, title } = STATUS_ACTIONS[action];
  return (
    <BottomSheet
      busy={busy}
      colorScheme={colorScheme}
      footer={<SheetAction busy={busy} colorScheme={colorScheme} error={error} label={confirm} onPress={onConfirm} />}
      onClose={onClose}
      title={title}
      visible>
      <Text style={[typography.titleMedium, { color: colors[colorScheme].onSurface }]}>{subscription.name}</Text>
      <Paragraph colorScheme={colorScheme}>{text}</Paragraph>
      <Paragraph colorScheme={colorScheme}>Esta acción no cancela ni modifica el servicio con su proveedor.</Paragraph>
    </BottomSheet>
  );
}

export function CommitmentInfoSheet({ colorScheme, onClose }: SheetProps) {
  return (
    <BottomSheet colorScheme={colorScheme} onClose={onClose} title="Compromiso mensual equivalente" visible>
      <Paragraph colorScheme={colorScheme}>
        Es una estimación que distribuye los compromisos activos a lo largo del año. No representa el gasto real de este mes ni dinero
        descontado.
      </Paragraph>
      <Paragraph colorScheme={colorScheme}>
        Las recurrencias mensuales se anualizan según su intervalo. Las semanales y diarias usan el promedio gregoriano de 365,2425 días; el
        mensual se calcula desde el anual.
      </Paragraph>
    </BottomSheet>
  );
}

export function RemindersSheet({ busy, colorScheme, error, notice, onClose, onSync, reminders }: SheetProps & {
  busy: boolean;
  error?: string;
  notice?: string;
  onSync: (requestPermission?: boolean) => Promise<void>;
  reminders?: SubscriptionSyncResult['reminders'];
}) {
  return (
    <BottomSheet busy={busy} colorScheme={colorScheme} onClose={onClose} title="Recordatorios del dispositivo" visible>
      <SubscriptionNotice
        colorScheme={colorScheme}
        live
        text={!reminders?.available
          ? 'Este dispositivo no ofrece recordatorios compatibles. El módulo de suscripciones continúa funcionando.'
          : reminders.permission === 'granted'
            ? 'Notificaciones permitidas. Los avisos siguen la hora local del dispositivo.'
            : 'Notificaciones bloqueadas. La intención de programación se conserva.'}
      />
      {error ? <SubscriptionNotice colorScheme={colorScheme} error text={error} /> : null}
      {notice ? <SubscriptionNotice colorScheme={colorScheme} text={notice} /> : null}
      <Paragraph colorScheme={colorScheme}>
        Activa o modifica los avisos desde el formulario de cada suscripción. En pantalla bloqueada el contenido es genérico.
      </Paragraph>
      {reminders?.available ? (
        <>
          <Button colorScheme={colorScheme} disabled={busy} label="Solicitar permiso de notificaciones" onPress={() => onSync(true)} />
          <Button
            colorScheme={colorScheme}
            label="Abrir ajustes del dispositivo"
            onPress={() => Linking.openSettings().catch(() => undefined)}
            variant="secondary"
          />
          <Button colorScheme={colorScheme} disabled={busy} label="Reintentar programación" onPress={() => onSync()} variant="secondary" />
        </>
      ) : null}
    </BottomSheet>
  );
}

export function LinkedMovementSheet({ account, colorScheme, onClose, transaction }: SheetProps & {
  account: string;
  transaction: NonNullable<SubscriptionHistoryItem['transaction']>;
}) {
  return (
    <BottomSheet colorScheme={colorScheme} onClose={onClose} title="Movimiento vinculado" visible>
      <View style={styles.block}>
        <MoneyText colorScheme={colorScheme} label={transaction.description} money={{ amount: transaction.amount, currency: 'COP' }} />
        <Paragraph colorScheme={colorScheme}>{subscriptionTransactionDate(transactionDateKey(transaction), true)}</Paragraph>
        <Paragraph colorScheme={colorScheme}>Cuenta: {account}</Paragraph>
        {transaction.notes ? <Paragraph colorScheme={colorScheme}>{transaction.notes}</Paragraph> : null}
      </View>
      <Paragraph colorScheme={colorScheme}>Este movimiento ya está registrado. La vinculación no genera otro gasto.</Paragraph>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.xs },
  // With large text and the keyboard open, a long error scrolls instead of pushing the action out of the sheet.
  error: { flexGrow: 0, maxHeight: 160 },
  footer: { gap: spacing.sm },
});
