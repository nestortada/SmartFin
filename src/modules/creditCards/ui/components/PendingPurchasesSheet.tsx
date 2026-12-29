import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import type { SmartFinSQLiteDatabase } from '../../../../database/sqliteDatabase';
import { BottomSheet, Button, Icon, MoneyText, Text } from '../../../../shared/components';
import { useWriteGuard } from '../../../../shared/hooks';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { formatCurrency } from '../../../../shared/utils/formatCurrency';
import { transactionDateKey } from '../../../../shared/utils/transactionDate';
import type { Account } from '../../../accounts';
import type { Transaction } from '../../../transactions';
import { createSqliteCreditCardRepository } from '../../repositories';
import { assignPendingPurchases } from '../../useCases';
import { formatShortDate } from '../creditCardFormatters';

export type PendingPurchasesRequest = {
  card: Account;
  purchases: Transaction[];
  /** Opened from the notice: saving the card could take these without asking, so the way back is the notice. */
  fromNotice?: boolean;
};

type PendingPurchasesSheetProps = {
  colorScheme: ColorScheme;
  database?: SmartFinSQLiteDatabase;
  /** Mounted only while there is something to confirm, so each time it starts with nothing marked. */
  request: PendingPurchasesRequest;
  onAssigned: (count: number) => void;
  onClose: () => void;
};

/** Purchases on «Tarjeta por clasificar» with a similar name: they add debt to the card only if the person marks them (D-U17). */
export function PendingPurchasesSheet({ colorScheme, database, request, onAssigned, onClose }: PendingPurchasesSheetProps) {
  const theme = colors[colorScheme];
  const guard = useWriteGuard();
  const [marked, setMarked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const { card, purchases, fromNotice } = request;

  const assign = async () => {
    if (!database) return;
    let count: number;
    setSaving(true);
    try {
      count = await guard.write(() => assignPendingPurchases({
        repository: createSqliteCreditCardRepository(database), accountId: card.id, transactionIds: marked,
      }), database);
    } catch (error) {
      Alert.alert('SmartFin', error instanceof Error ? error.message : 'No se pudieron asociar las compras.');
      return;
    } finally {
      setSaving(false);
    }
    try {
      onAssigned(count);
    } catch {
      Alert.alert('SmartFin', 'Las compras quedaron asociadas. No se pudo mostrar su confirmación.');
    }
  };

  return (
    <BottomSheet
      busy={saving}
      colorScheme={colorScheme}
      footer={
        <Button
          busy={saving}
          colorScheme={colorScheme}
          disabled={marked.length === 0}
          label={marked.length === 0 ? 'Marca las compras' : `Asociar ${marked.length} compra${marked.length === 1 ? '' : 's'}`}
          onPress={assign}
        />
      }
      onClose={onClose}
      title={`¿Son de «${card.name}»?`}
      visible>
      <Text style={[styles.body, { color: theme.onSurfaceVariant }]}>
        Marca las compras que pagaste con esta tarjeta: sumarán a su deuda. Las que no marques, o todas si cierras, siguen
        pendientes. Para verlas otra vez, {fromNotice ? 'toca de nuevo el aviso' : 'edita la tarjeta y guárdala'}.
      </Text>
      {/* shortcut: the rows are not virtualized, change to a list if someone keeps hundreds of pending purchases. */}
      {purchases.map(({ id, amount, creditCardHint, currency, merchantName, description, ...dates }) => {
        const checked = marked.includes(id);
        const name = merchantName || description;
        const day = transactionDateKey(dates);
        const date = `${formatShortDate(day).toLowerCase()} ${day.slice(0, 4)}`;
        const details = creditCardHint && creditCardHint !== name ? `${date} · Tarjeta escrita: ${creditCardHint}` : date;
        return (
          <Pressable
            accessibilityLabel={`${name}, ${formatCurrency(amount, currency)}, ${details}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked, disabled: saving }}
            disabled={saving}
            key={id}
            onPress={() => setMarked(current => checked ? current.filter(other => other !== id) : [...current, id])}
            style={[styles.row, { backgroundColor: checked ? theme.primaryContainer : theme.surfaceContainerHigh }]}>
            <Icon
              color={checked ? 'onPrimaryContainer' : 'onSurfaceVariant'}
              colorScheme={colorScheme}
              name={checked ? 'check-box' : 'check-box-outline-blank'}
            />
            <View style={styles.texts}>
              <Text style={[styles.name, { color: checked ? theme.onPrimaryContainer : theme.onSurface }]}>{name}</Text>
              <Text style={[styles.details, { color: checked ? theme.onPrimaryContainerVariant : theme.onSurfaceVariant }]}>{details}</Text>
              {/* The label of the row already says the amount. */}
              <View importantForAccessibility="no-hide-descendants">
                <MoneyText
                  colorScheme={colorScheme}
                  label="Importe"
                  labelHidden
                  money={{ amount, currency }}
                  tone={checked ? 'primary' : 'neutral'}
                  variant="titleMedium"
                />
              </View>
            </View>
          </Pressable>
        );
      })}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: typography.bodyMedium,
  details: typography.bodyMedium,
  name: typography.titleMedium,
  row: {
    alignItems: 'center',
    borderRadius: shape.medium,
    flexDirection: 'row',
    gap: spacing.md,
    minHeight: minTouchTarget,
    padding: spacing.lg,
  },
  texts: { flex: 1, gap: spacing.xs },
});
