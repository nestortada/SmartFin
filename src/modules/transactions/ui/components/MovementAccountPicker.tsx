import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Account } from '../../../accounts';
import { isSystemAccount } from '../../../accounts/useCases/systemAccounts';
import { Button, Icon, Text } from '../../../../shared/components';
import { colors, minTouchTarget, shape, spacing, typography, type ColorScheme } from '../../../../shared/theme';
import { MovementTextField } from './MovementTextField';

/** A credit purchase without a chosen card: it goes to the card with exactly this name, if any, or waits to be classified. */
export type OtherCard = { name: string; match?: Account };

type MovementAccountPickerProps = {
  colorScheme: ColorScheme;
  label: string;
  /** The ones offered, in this order. */
  accounts: Account[];
  /** The one of the movement, also when it is no longer offered. */
  selected?: Account;
  /** Set while the movement is paid with «Otra tarjeta». */
  otherCard?: OtherCard;
  /** Without it, «Otra tarjeta» is not offered. */
  onOtherCard?: (name: string) => void;
  /** Also with the marked one: tapping it is choosing it. */
  onSelect: (account: Account) => void;
  /** Whether it was created. */
  onCreateBank: (name: string) => Promise<boolean>;
  /** Without it, «Crear tarjeta» is not offered. */
  onCreateCreditCard?: () => void;
  /** The other side of a transfer: nothing proposes it, so it starts open while empty, and its bank is told apart. */
  isDestination?: boolean;
};

const CARD = { icon: 'credit-card', kind: 'Tarjeta de crédito' };
const UNCLASSIFIED = { icon: 'help-outline', kind: 'Tarjeta por clasificar' };

function describe(account: Account): { icon: string; kind: string } {
  // Its name already says what it is.
  if (isSystemAccount(account)) return { ...UNCLASSIFIED, kind: '' };
  const { icon, kind } = account.type === 'creditCard' ? CARD
    : account.type === 'cash' ? { icon: 'payments', kind: 'Efectivo' } : { icon: 'account-balance', kind: 'Cuenta débito' };
  return { icon, kind: account.institutionName && account.institutionName !== account.name ? `${kind} · ${account.institutionName}` : kind };
}

export function MovementAccountPicker({
  colorScheme, label, accounts, selected, otherCard, onOtherCard, onSelect, onCreateBank, onCreateCreditCard, isDestination = false,
}: MovementAccountPickerProps) {
  const theme = colors[colorScheme];
  const [open, setOpen] = useState(isDestination && !selected);
  const [bankName, setBankName] = useState('');
  const shown = otherCard ? { name: otherCard.name.trim() || 'Otra tarjeta', ...(otherCard.match ? CARD : UNCLASSIFIED) }
    : selected ? { name: selected.name, ...describe(selected) } : { name: 'Elige una cuenta', icon: 'account-balance', kind: '' };
  const closed = !otherCard && selected && selected.status !== 'active';

  const createBank = async () => {
    if (!bankName.trim() || !await onCreateBank(bankName.trim())) return;
    setBankName('');
    setOpen(false);
  };

  return (
    <View style={styles.block}>
      <Pressable
        accessibilityLabel={[label, shown.name, shown.kind, closed ? 'Cerrada' : ''].filter(Boolean).join(', ')}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(current => !current)}
        style={[styles.row, styles.field, { borderColor: theme.outline }]}>
        <Icon color="primary" colorScheme={colorScheme} name={shown.icon} />
        <View style={styles.text}>
          <Text style={[typography.labelLarge, { color: theme.onSurfaceVariant }]}>{label}</Text>
          <Text style={[typography.titleMedium, { color: theme.onSurface }]}>{shown.name}</Text>
          {shown.kind ? <Text style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>{shown.kind}</Text> : null}
        </View>
        <Icon color="onSurfaceVariant" colorScheme={colorScheme} name={open ? 'expand-less' : 'expand-more'} />
      </Pressable>
      {closed ? (
        <Text style={[typography.bodyMedium, { color: theme.error }]}>Está cerrada: para guardar cambios, elige una activa.</Text>
      ) : null}
      {open ? (
        <View style={[styles.panel, { borderColor: theme.outlineVariant }]}>
          {accounts.map(account => {
            const active = !otherCard && account.id === selected?.id;
            return (
              <AccountOption
                key={account.id}
                active={active}
                colorScheme={colorScheme}
                label={account.name}
                {...describe(account)}
                onPress={() => { onSelect(account); setOpen(false); }}
              />
            );
          })}
          {onOtherCard ? (
            <>
              <AccountOption
                active={Boolean(otherCard)}
                colorScheme={colorScheme}
                icon={UNCLASSIFIED.icon}
                kind="Una que no has creado"
                label="Otra tarjeta"
                onPress={() => { if (!otherCard) onOtherCard(''); }}
              />
              {otherCard ? (
                <View style={styles.block}>
                  <MovementTextField colorScheme={colorScheme} label="Nombre de la tarjeta" onChangeText={onOtherCard}
                    placeholder="Tarjeta no creada" value={otherCard.name} />
                  <Text accessibilityLiveRegion="polite" style={[typography.bodyMedium, { color: theme.onSurfaceVariant }]}>
                    {otherCard.match ? `Ya tienes «${otherCard.match.name}»: la compra irá a esa tarjeta.`
                      : 'La compra quedará en «Tarjeta por clasificar» hasta que crees la tarjeta.'}
                  </Text>
                  <Button colorScheme={colorScheme} label="Usar esta tarjeta" onPress={() => setOpen(false)} variant="secondary" />
                </View>
              ) : null}
            </>
          ) : null}
          {onCreateCreditCard ? (
            <Button colorScheme={colorScheme} icon="add-card" label="Crear tarjeta" onPress={onCreateCreditCard} variant="text" />
          ) : null}
          <MovementTextField colorScheme={colorScheme} label={isDestination ? 'Nuevo banco o cuenta de destino' : 'Nuevo banco o cuenta'} onChangeText={setBankName} value={bankName} />
          <Button colorScheme={colorScheme} label={isDestination ? 'Crear banco de destino' : 'Crear banco'} onPress={createBank} variant="secondary" />
        </View>
      ) : null}
    </View>
  );
}

function AccountOption({ active, colorScheme, icon, kind, label, onPress }: {
  active: boolean; colorScheme: ColorScheme; icon: string; kind: string; label: string; onPress: () => void;
}) {
  const theme = colors[colorScheme];
  const content = active ? 'onPrimaryContainer' : 'onSurface';
  return (
    <Pressable
      accessibilityLabel={`${label}, ${kind}`}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.row, styles.option, active ? { backgroundColor: theme.primaryContainer } : null]}>
      <Icon color={active ? 'onPrimaryContainer' : 'primary'} colorScheme={colorScheme} name={icon} />
      <View style={styles.text}>
        <Text style={[typography.titleMedium, { color: theme[content] }]}>{label}</Text>
        <Text style={[typography.bodyMedium, { color: active ? theme.onPrimaryContainerVariant : theme.onSurfaceVariant }]}>{kind}</Text>
      </View>
      {active ? <Icon color="onPrimaryContainer" colorScheme={colorScheme} name="check" /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  field: { borderRadius: shape.medium, borderWidth: 1 },
  option: { borderRadius: shape.medium },
  panel: { borderRadius: shape.large, borderWidth: 1, gap: spacing.sm, padding: spacing.sm },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: minTouchTarget, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  text: { flex: 1 },
});
