import React from 'react';
import { ActivityIndicator, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { bottomNavigationTop, Button, EmptyState, ErrorState, Text } from '../../../shared/components';
import { colors, spacing, typography } from '../../../shared/theme';
import type { AppTheme } from '../../settings';
import { useHomeOverview } from '../hooks/useHomeOverview';
import { BalanceCard } from './components/BalanceCard';
import { DebtCard } from './components/DebtCard';
import { MonthCard } from './components/MonthCard';

type DashboardScreenProps = {
  activeTheme: AppTheme;
  database?: SmartFinSQLiteDatabase;
  /** The database could not be opened: there is nothing to retry from here. */
  databaseFailed?: boolean;
  refreshKey?: number;
  onAddAccount: () => void;
  onOpenAiAssistant: () => void;
  /** With the card to pay, or without it to see all of them. */
  onOpenCards: (cardId?: string) => void;
};

export function DashboardScreen({
  activeTheme,
  database,
  databaseFailed = false,
  refreshKey = 0,
  onAddAccount,
  onOpenAiAssistant,
  onOpenCards,
}: DashboardScreenProps) {
  const insets = useSafeAreaInsets();
  const theme = colors[activeTheme];
  const home = useHomeOverview(database, refreshKey);

  const renderContent = () => {
    if (databaseFailed) {
      return (
        <ErrorState
          colorScheme={activeTheme}
          message="No se pudo abrir la base de datos de este teléfono. Cierra la app y vuelve a abrirla."
        />
      );
    }
    if (home.status === 'error') {
      return (
        <ErrorState
          colorScheme={activeTheme}
          message="No se pudo leer tu resumen. Tus datos no cambiaron."
          onRetry={home.retry}
        />
      );
    }
    if (home.status === 'loading') {
      return (
        <View accessibilityLabel="Cargando tu resumen" accessibilityRole="progressbar" accessible style={styles.loading}>
          <ActivityIndicator color={theme.primary} size="large" />
          <Text style={[styles.loadingText, { color: theme.onSurfaceVariant }]}>Cargando tu resumen…</Text>
        </View>
      );
    }
    const { cards, overview } = home;
    if (overview.isEmpty) {
      return (
        <EmptyState
          actionLabel="Agregar cuenta"
          colorScheme={activeTheme}
          icon="account-balance-wallet"
          message="Agrega una cuenta para ver cuánto tienes y cuánto debes."
          onAction={onAddAccount}
          title="No tienes cuentas activas"
        />
      );
    }
    return (
      <>
        <BalanceCard colorScheme={activeTheme} summary={overview.summary} />
        <DebtCard cards={cards} colorScheme={activeTheme} onOpenCards={onOpenCards} overview={overview} />
        <MonthCard colorScheme={activeTheme} summary={overview.summary} today={overview.today} />
      </>
    );
  };

  return (
    // The inset is outside the scroll: the content never passes under the clock and the icons.
    <View style={[styles.screen, { backgroundColor: theme.surface, paddingTop: insets.top }]}>
      {/* Only while Home is mounted; from Android 15 on, the background is the one of the screen. */}
      <StatusBar backgroundColor={theme.surface} barStyle={activeTheme === 'dark' ? 'light-content' : 'dark-content'} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomNavigationTop(insets.bottom) + spacing.xl },
        ]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.onSurface }]}>Inicio</Text>
          <Button colorScheme={activeTheme} icon="auto-awesome" label="Asistente" onPress={onOpenAiAssistant} variant="text" />
        </View>
        {renderContent()}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { alignSelf: 'center', gap: spacing.md, maxWidth: 520, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, width: '100%' },
  header: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between' },
  loading: { alignItems: 'center', gap: spacing.md, padding: spacing.xl },
  loadingText: { ...typography.bodyMedium, textAlign: 'center' },
  screen: { flex: 1 },
  title: { ...typography.headlineMedium },
});
