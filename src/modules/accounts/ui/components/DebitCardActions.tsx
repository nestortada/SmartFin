import React from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Button, Icon } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';

type DebitCardQuickActionsProps = {
  colorScheme: ColorScheme;
  onMovements: () => void;
  onPayment: () => void;
  onTopUp: () => void;
  onTransfer: () => void;
};

export function DebitCardQuickActions({
  colorScheme,
  onMovements,
  onPayment,
  onTopUp,
  onTransfer,
}: DebitCardQuickActionsProps) {
  const theme = colors[colorScheme];
  const { fontScale } = useWindowDimensions();
  const actions = [
    { icon: 'swap-horiz', label: 'Transferir', onPress: onTransfer },
    { icon: 'payments', label: 'Pagar', onPress: onPayment },
    { icon: 'add-card', label: 'Recargar', onPress: onTopUp },
    { icon: 'receipt-long', label: 'Movimientos', onPress: onMovements },
  ];

  return (
    <View style={styles.quickActions}>
      {actions.map(action => (
        <Pressable
          accessibilityLabel={action.label}
          accessibilityRole="button"
          key={action.label}
          onPress={action.onPress}
          // Two in a row; with large text «Movimientos» needs the whole width.
          style={[styles.quickAction, { backgroundColor: theme.primaryContainer, flexBasis: fontScale > 1.2 ? '100%' : '40%' }]}>
          <Icon color="onPrimaryContainer" colorScheme={colorScheme} name={action.icon} size="small" />
          <Text style={[styles.quickActionLabel, { color: theme.onPrimaryContainer }]}>{action.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

type DebitCardManageActionsProps = {
  colorScheme: ColorScheme;
  onDelete: () => void;
  onEdit: () => void;
};

export function DebitCardManageActions({ colorScheme, onDelete, onEdit }: DebitCardManageActionsProps) {
  return (
    <View style={styles.manageActions}>
      {/* Without the name of the account: a long one would send «Eliminar» to another line, and the screen would jump between accounts. */}
      <Button colorScheme={colorScheme} icon="edit" label="Editar" onPress={onEdit} variant="text" />
      <Button colorScheme={colorScheme} icon="delete" label="Eliminar" onPress={onDelete} variant="text" />
    </View>
  );
}

const styles = StyleSheet.create({
  manageActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  quickAction: {
    alignItems: 'center',
    borderRadius: shape.large,
    flexDirection: 'row',
    flexGrow: 1,
    gap: spacing.sm,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    padding: spacing.md,
  },
  quickActionLabel: { ...typography.labelLarge, flexShrink: 1 },
  quickActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
