import { BACKUP_PUBLICATION_UI_ENABLED } from '../modules/settings/services/backupPublicationPolicy';
import { createSettingsTaskRunner, type SettingsTaskOwner } from '../modules/settings/services/settingsTaskOwner';
import { backupProgressMessage } from '../modules/settings/services/backupProgressPresentation';
import { getDriveBackupJobs, verifyDriveBackupJob, retainFailedDriveBackupJob } from '../modules/settings/services/androidDriveBackupService';
import { withExclusiveDatabase } from '../database/databaseCoordination';
import {
  awaitFinancialDeletionRecovery,
  recoverFinancialDeletion,
  type DeletionRecovery,
} from '../modules/settings/services/financialDeletionLifecycle';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  closeSmartFinDatabase,
  getFinancialDataRevision,
  openSmartFinDatabase,
  type SmartFinSQLiteDatabase,
} from '../database';
import { formatStoredCopBalance } from '../shared/utils/copAmountInput';
import { DashboardScreen } from '../modules/dashboard/ui/DashboardScreen';
import { DebitCardsScreen } from '../modules/accounts/ui/DebitCardsScreen';
import {
  TransactionsScreen,
  type TransactionsInitialDraft,
} from '../modules/transactions/ui/TransactionsScreen';
import { AiAssistantScreen } from '../modules/transactions/ui/AiAssistantScreen';
import {
  AppAccessGate,
  createSecurityService,
  disableBiometricAccess,
  disableLocalAccessSecret,
  enableBiometricAccess,
  setLocalAccessSecret,
} from '../modules/security';
import {
  createSqliteFinancialDataRepository,
  createSqliteSettingsRepository,
  deleteFinancialData,
  loadSettings,
  updateTheme,
  useAiConsent,
  type SettingsRepository,
  type SettingsState,
  DEFAULT_SETTINGS,
  chooseDriveBackupDirectory,
  exportDriveBackup,
  getDriveBackupStatus,
  type DriveBackupStatus,
} from '../modules/settings';
import { SettingsScreen } from '../modules/settings/ui/SettingsScreen';
import {
  CategoriesScreen,
  createSqliteCategoryRepository,
  ensureBaseCategoriesAfterDeletionRecovery,
  tryEnsureBaseCategories,
} from '../modules/categories';
import { SubscriptionsScreen } from '../modules/subscriptions/ui/SubscriptionsScreen';
import type { SubscriptionCharge } from '../modules/subscriptions';
import { CreditCardsScreen } from '../modules/creditCards/ui/CreditCardsScreen';
import { BottomNavigation, type BottomNavigationTab } from '../shared/components';
import { createWriteGuard, ScreenNavigationContext, WriteGuardContext, type ScreenNavigation } from '../shared/hooks';
import { closeRoute, HOME_STACK, openRoute, type AppRoute } from './routeStack';

const RECOVERY_RUNNING_MESSAGE = 'Recuperación en curso...';

/** Presentation only: an in-progress recovery by another owner is not an error. */
function presentDeletionRecovery(owner: SettingsTaskOwner, recovery: DeletionRecovery, moment: 'open' | 'foreground') {
  if (recovery.status === 'unknown') throw new Error(moment === 'open'
    ? 'Resultado del borrado desconocido. No repitas la eliminación; requiere verificar su comprobante.'
    : 'Resultado del borrado desconocido. No repitas la eliminación.');
  if (recovery.status === 'completed') owner.confirmed('Último borrado confirmado. Limpieza Android completada.');
  else if (recovery.status === 'cleanupPending') owner.confirmed(moment === 'open'
    ? 'Datos financieros eliminados. Limpieza de recursos Android pendiente; se reanudará al iniciar o mantener la aplicación.'
    : 'Datos financieros eliminados. Limpieza Android pendiente.');
  else if (recovery.status === 'running') owner.confirmed('Recuperación en curso en Android. El estado se actualizará al volver a la aplicación.');
}

// Outside the component: Android can recreate the activity, and with it this tree, while the JS process stays alive.
const writeGuard = createWriteGuard();

export function AppNavigator() {
  const [stack, setStack] = useState(HOME_STACK);
  const route = stack[stack.length - 1]!;
  const [moreMenuVisible, setMoreMenuVisible] = useState(false);
  const [barHidden, setBarHidden] = useState(false);
  const activeScreen = useRef(new Set<{ current: ScreenNavigation }>());
  const screenHost = useMemo(() => ({
    register: (screen: { current: ScreenNavigation }) => {
      activeScreen.current.add(screen);
      return () => { activeScreen.current.delete(screen); };
    },
    setBarHidden,
  }), []);
  const insets = useSafeAreaInsets();
  const [database, setDatabase] = useState<SmartFinSQLiteDatabase>();
  const [databaseFailed, setDatabaseFailed] = useState(false);
  const [settingsRepository, setSettingsRepository] =
    useState<SettingsRepository>();
  const [settings, setSettings] = useState<SettingsState>(DEFAULT_SETTINGS);
  const [busyMessage, setBusyMessage] = useState<string>();
  const [backupNotice, setBackupNotice] = useState<string>();
  const [errorMessage, setErrorMessage] = useState<string>();
  const settingsTaskRunner = useRef<ReturnType<typeof createSettingsTaskRunner> | null>(null);
  if (!settingsTaskRunner.current) {
    settingsTaskRunner.current = createSettingsTaskRunner({ busy: setBusyMessage, error: setErrorMessage, notice: setBackupNotice });
  }

  const [accessLocked, setAccessLocked] = useState(false);
  const [backupStatus, setBackupStatus] = useState<DriveBackupStatus>();
  const backupStatusRequest = useRef(0);
  const [transactionsInitialDraft, setTransactionsInitialDraft] = useState<TransactionsInitialDraft>();
  const [subscriptionPaymentReturn, setSubscriptionPaymentReturn] = useState<{ charge: SubscriptionCharge; expenseId?: string }>();
  /** Card that Home asks to pay; Tarjetas opens with it selected. */
  const [cardToPay, setCardToPay] = useState<string>();
  /** Home asked for a new account; Débito opens with its form. */
  const [addingAccount, setAddingAccount] = useState(false);
  /**
   * Incrementing this key forces useHomeOverview to re-fetch from SQLite.
   * We bump it after any operation that mutates financial data:
   * Increment after operations that mutate financial data so the dashboard
   * reloads its SQLite-backed summary.
   */
  const [dashboardRefreshKey, setDashboardRefreshKey] = useState(0);
  const lastPromptedBackupRevision = useRef<number | undefined>(undefined);

  const securityService = useMemo(() => createSecurityService(), []);

  // ─── Open database on mount ───────────────────────────────────────────────

  useEffect(() => {
    let isMounted = true;

    openSmartFinDatabase()
      .then(async openedDatabase => {
        if (!isMounted) {
          return;
        }

        const repository = createSqliteSettingsRepository(openedDatabase);
        const persistedSettings = await loadSettings(repository);
        let recoveryRunning = false;
        await settingsTaskRunner.current!('Comprobando limpieza financiera...', async owner => {
          const recovery = await recoverFinancialDeletion();
          if (!isMounted) return;
          recoveryRunning = recovery.status === 'running';
          presentDeletionRecovery(owner, recovery, 'open');
        });
        // Another Android owner is recovering: open now and follow its result.
        if (recoveryRunning && isMounted) {
          void settingsTaskRunner.current!(RECOVERY_RUNNING_MESSAGE, async owner => {
            const recovery = await awaitFinancialDeletionRecovery({ isCurrent: () => isMounted });
            if (!isMounted) return;
            presentDeletionRecovery(owner, recovery, 'open');
            // The other owner's deletion may have emptied categories after the startup ensure below ran.
            await ensureBaseCategoriesAfterDeletionRecovery(recovery.status, createSqliteCategoryRepository(openedDatabase));
          });
        }

        // D-F2 (a): never blocks opening; a failure is retried by deleteCategory and the next launch.
        if (!isMounted) return;
        await tryEnsureBaseCategories(createSqliteCategoryRepository(openedDatabase));
        if (!isMounted) return;

        setDatabase(openedDatabase);
        setSettingsRepository(repository);
        setSettings(persistedSettings);
        setAccessLocked(
          persistedSettings.biometricsEnabled ||
            persistedSettings.localCredentialEnabled,
        );

        setStack(HOME_STACK);
      })
      .catch(() => {
        if (!isMounted) {
          return;
        }

        setDatabaseFailed(true);
        setErrorMessage('No se pudo abrir la base de datos local.');
      });

    return () => {
      isMounted = false;
      void withExclusiveDatabase(closeSmartFinDatabase);
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      if (
        nextState === 'active' &&
        (settings.biometricsEnabled || settings.localCredentialEnabled)
      ) {
        setAccessLocked(true);
      }
    });

    return () => {
      subscription.remove();
    };
  }, [settings.biometricsEnabled, settings.localCredentialEnabled]);

  // ─── Settings helpers ─────────────────────────────────────────────────────

  const persistSettings = useCallback(
    async (nextSettings: SettingsState) => {
      setSettings(nextSettings);

      if (!settingsRepository) {
        return;
      }

      await settingsRepository.saveSettings(nextSettings);
    },
    [settingsRepository],
  );

  const runSettingsTask = settingsTaskRunner.current;
  const { aiEnabled, setAiConsent } = useAiConsent(database);
  const handleAiConsentChange = useCallback(
    async (enabled: boolean) => {
      await runSettingsTask(
        enabled ? 'Activando el asistente de IA...' : 'Desactivando el asistente de IA...',
        () => setAiConsent(enabled),
      );
    },
    [runSettingsTask, setAiConsent],
  );

  // ─── Handlers ─────────────────────────────────────────────────────────────

  const handleThemeChange = useCallback(
    async (theme: SettingsState['theme']) => {
      // It saves the access settings too: during another settings task it would bring back their old values.
      await runSettingsTask('Cambiando el tema...', async () => {
        if (!settingsRepository) {
          await persistSettings({ ...settings, theme });
          return;
        }

        const nextSettings = await updateTheme(settingsRepository, settings, theme);
        setSettings(nextSettings);
      });
    },
    [persistSettings, runSettingsTask, settings, settingsRepository],
  );

  const handleToggleBiometrics = useCallback(
    async (enabled: boolean) => {
      await runSettingsTask(
        enabled ? 'Activando biometría...' : 'Desactivando biometría...',
        async () => {
          if (!settingsRepository) {
            await persistSettings({ ...settings, biometricsEnabled: enabled });
            return;
          }

          const nextSettings = enabled
            ? await enableBiometricAccess(
              settingsRepository,
              securityService,
              settings,
            )
            : await disableBiometricAccess(settingsRepository, settings);

          setSettings(nextSettings);
        },
      );
    },
    [
      persistSettings,
      runSettingsTask,
      securityService,
      settings,
      settingsRepository,
    ],
  );

  const handleSaveCredential = useCallback(
    async (secret: string) => {
      return runSettingsTask('Guardando credencial local...', async () => {
        if (!settingsRepository) {
          await persistSettings({
            ...settings,
            localCredentialEnabled: secret.trim().length >= 4,
          });
          return;
        }

        const nextSettings = await setLocalAccessSecret(
          settingsRepository,
          securityService,
          settings,
          secret,
        );
        setSettings(nextSettings);
      });
    },
    [
      persistSettings,
      runSettingsTask,
      securityService,
      settings,
      settingsRepository,
    ],
  );

  const handleToggleLocalCredential = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        return;
      }

      await runSettingsTask('Desactivando PIN de acceso...', async owner => {
        if (!settingsRepository) {
          await persistSettings({
            ...settings,
            localCredentialEnabled: false,
          });
          return;
        }

        const nextSettings = await disableLocalAccessSecret(
          settingsRepository,
          securityService,
          settings,
          () => owner.confirmed('PIN desactivado, pero no se pudo borrar la clave guardada. SmartFin ya no la pide ni la usa.'),
        );
        setSettings(nextSettings);
      });
    },
    [
      persistSettings,
      runSettingsTask,
      securityService,
      settings,
      settingsRepository,
    ],
  );

  const handleDeleteFinancialData = useCallback(async () => {
    await runSettingsTask('Eliminando datos financieros...', async owner => {
      backupStatusRequest.current++;
      if (!database) {
        throw new Error('La base de datos local aún no está lista.');
      }

      const result = await deleteFinancialData(createSqliteFinancialDataRepository(database));
      if (result.status === 'unknown') throw new Error('Resultado del borrado desconocido. No repitas la eliminación. Reinicia para comprobar su intención durable.');
      if (result.status === 'rejected') throw result.error;
      if (result.status === 'rolledBack') throw new Error(result.admissionPending
        ? 'El borrado se revirtió íntegramente. Los datos y recordatorios originales se conservaron; la coordinación sigue pendiente de verificación.'
        : 'El borrado se revirtió íntegramente. Los datos y recordatorios originales se conservaron.');
      owner.confirmed(result.cleanup === 'completed'
        ? 'Datos financieros eliminados. Limpieza Android completada. Los respaldos externos se conservan como históricos.'
        : 'Datos financieros eliminados. Limpieza Android pendiente; se reanudará sin repetir el borrado. Los respaldos externos se conservan.');
      // D-F2 (b): after the confirmation, so it never delays it; a failure is retried by deleteCategory and the next launch.
      await tryEnsureBaseCategories(createSqliteCategoryRepository(database));
      backupStatusRequest.current++;
      setBackupStatus(undefined);

      // Refresh dashboard so it reflects the now-empty DB immediately
      setDashboardRefreshKey(k => k + 1);
    });
  }, [database, runSettingsTask]);

  const refreshDriveBackupStatus = useCallback(
    async (activeDatabase: SmartFinSQLiteDatabase) => {
      const request = ++backupStatusRequest.current;
      const revision = await getFinancialDataRevision(activeDatabase);
      const status = await getDriveBackupStatus(revision);
      if (request === backupStatusRequest.current) setBackupStatus(status);
      return status;
    },
    [],
  );

  const performDriveBackup = useCallback(async (owner: SettingsTaskOwner) => {
    if (!BACKUP_PUBLICATION_UI_ENABLED) {
      throw new Error('La publicación por generaciones requiere aceptar la transición de lectores externos y los tiempos de captura. Los respaldos históricos se conservan.');
    }
    if (!database) throw new Error('La base de datos local aún no está lista.');
    const pending = (await getDriveBackupJobs()).filter(job => !job.revoked && !['verified', 'failed'].includes(job.state));
    if (pending.length) {
      const job = pending[0]!;
      try {
        await verifyDriveBackupJob(job.id, progress => owner.report(backupProgressMessage(progress)));
        owner.confirmed('Generación verificada mediante SAF. Sincronización remota sin confirmar.');
      }
      catch (error) {
        Alert.alert('Trabajo sin verificar',
          'Se conserva toda la evidencia. Puedes volver a verificar o dejar este trabajo sin reanudar para preparar otra generación con una nueva captura.',
          [{ text: 'Conservar pendiente', style: 'cancel' }, {
            text: 'Conservar sin reanudar', onPress: () => {
              void runSettingsTask('Conservando evidencia...', async () => {
                await retainFailedDriveBackupJob(job.id);
                await refreshDriveBackupStatus(database);
              });
            },
          }]);
        throw error;
      }
      await refreshDriveBackupStatus(database);
      return;
    }
    await exportDriveBackup({
      onDatabase: recovered => {
        setDatabase(recovered);
        setSettingsRepository(recovered ? createSqliteSettingsRepository(recovered) : undefined);
      },
      onProgress: progress => owner.report(backupProgressMessage(progress)),
    });
    owner.confirmed('Generación verificada mediante SAF. Sincronización remota sin confirmar.');
    await refreshDriveBackupStatus(await openSmartFinDatabase());
  }, [database, refreshDriveBackupStatus, runSettingsTask]);

  const handleExportDriveBackup = useCallback(async () => {
    await runSettingsTask('Actualizando respaldo en Google Drive...', performDriveBackup);
  }, [performDriveBackup, runSettingsTask]);

  const handleChooseDriveBackupDirectory = useCallback(async () => {
    await runSettingsTask('Preparando respaldo mediante Android...', async owner => {
      const selection = await chooseDriveBackupDirectory();
      await performDriveBackup(owner);
      if (!selection.permissionPersistent) {
        Alert.alert(
          'Acceso temporal a la carpeta',
          'El respaldo se creó, pero Google Drive no permitió conservar el acceso permanentemente. Si Android lo solicita después de reiniciar, vuelve a elegir la misma carpeta.',
        );
      }
    });
  }, [performDriveBackup, runSettingsTask]);

  useEffect(() => {
    if (!database) return;

    void refreshDriveBackupStatus(database).catch(() => {
      // Drive can be temporarily unavailable while Android is offline.
    });
  }, [database, dashboardRefreshKey, refreshDriveBackupStatus, route]);

  useEffect(() => {
    let listening = true;
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active' && database) {
        void runSettingsTask('Comprobando limpieza financiera...', async owner => {
          const recovery = await awaitFinancialDeletionRecovery({
            isCurrent: () => listening,
            onRunning: () => owner.report(RECOVERY_RUNNING_MESSAGE),
          });
          if (!listening) return;
          presentDeletionRecovery(owner, recovery, 'foreground');
          await ensureBaseCategoriesAfterDeletionRecovery(recovery.status, createSqliteCategoryRepository(database));
        });
        void refreshDriveBackupStatus(database).catch(() => {
          // The selected Drive provider can be unavailable while offline.
        });
      }
    });

    return () => { listening = false; subscription.remove(); };
  }, [database, refreshDriveBackupStatus, runSettingsTask]);

  useEffect(() => {
    if (
      !BACKUP_PUBLICATION_UI_ENABLED ||
      !backupStatus?.configured ||
      backupStatus.accessNeedsRenewal ||
      !backupStatus.outdated ||
      accessLocked ||
      lastPromptedBackupRevision.current === backupStatus.localRevision
    ) {
      return;
    }

    lastPromptedBackupRevision.current = backupStatus.localRevision;
    Alert.alert(
      'Respaldo de Google Drive desactualizado',
      'Hay cambios financieros locales que todavía no están en los archivos de Drive.',
      [
        { style: 'cancel', text: 'Después' },
        { onPress: () => { void handleExportDriveBackup(); }, text: 'Actualizar ahora' },
      ],
    );
  }, [accessLocked, backupStatus, handleExportDriveBackup]);

  // ─── Navigation ───────────────────────────────────────────────────────────

  const open = useCallback((next: AppRoute) => setStack(current => openRoute(current, next)), []);
  const goBack = useCallback(() => setStack(closeRoute), []);

  // The ways out that the person chooses: Back, the arrow of a screen and the bar.
  const leave = useCallback((exit: () => void) => writeGuard.leave([...activeScreen.current].some(screen => screen.current.hasDraft), exit), []);
  const handleBack = useCallback(() => leave(goBack), [goBack, leave]);

  // The menu belongs to the visible bar: it does not outlive a change of screen nor stay open behind a hidden bar.
  useEffect(() => setMoreMenuVisible(false), [barHidden, route]);

  // A form that Movements did not get to open is not kept for the next visit.
  useEffect(() => { if (route !== 'transactions') setTransactionsInitialDraft(undefined); }, [route]);

  // An open Modal receives Android Back itself (onRequestClose); this handles everything else.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (writeGuard.isRunning()) leave(() => undefined); // It only says that it is saving.
      else if (moreMenuVisible) setMoreMenuVisible(false);
      else if ([...activeScreen.current].some(screen => screen.current.back?.())) return true;
      else if (stack.length > 1) handleBack();
      else return false; // Only Home leaves the app.
      return true;
    });
    return () => subscription.remove();
  }, [handleBack, leave, moreMenuVisible, stack]);

  // Only the visit that Home started opens with its card.
  useEffect(() => { if (route !== 'creditCards') setCardToPay(undefined); }, [route]);
  useEffect(() => { if (route !== 'debitCards') setAddingAccount(false); }, [route]);

  const activeTab: BottomNavigationTab = route === 'dashboard' ? 'home'
    : route === 'transactions' ? 'transactions'
      : route === 'creditCards' || route === 'debitCards' ? 'cards' : 'more';
  const handleTabPress = (tab: BottomNavigationTab) => {
    if (tab === activeTab) return;
    leave(() => open(tab === 'home' ? 'dashboard' : tab === 'cards' ? 'creditCards' : 'transactions'));
  };
  const handleAdd = () => leave(() => {
    // The first tap wins: a second one before the form opens would count as made in Movements.
    setTransactionsInitialDraft(pending => pending?.action === 'create' ? pending
      : { accountId: '', action: 'create', stay: route === 'transactions' });
    open('transactions');
  });

  // ─── Render ───────────────────────────────────────────────────────────────

  const renderScreen = () => {
    switch (route) {
      case 'aiAssistant':
        return (
          <AiAssistantScreen
            accessLocked={accessLocked}
            activeTheme={settings.theme}
            aiEnabled={aiEnabled}
            database={database}
            onAiConsentChange={setAiConsent}
            onBack={handleBack}
            onCommitted={() => setDashboardRefreshKey(key => key + 1)}
          />
        );
      case 'subscriptions':
        return (
          <SubscriptionsScreen
            initialPaymentCharge={subscriptionPaymentReturn?.charge}
            initialPaymentTransactionId={subscriptionPaymentReturn?.expenseId}
            onInitialPaymentConsumed={() => setSubscriptionPaymentReturn(undefined)}
            onCreateTransaction={(charge, subscription) => {
              setSubscriptionPaymentReturn({ charge });
              setTransactionsInitialDraft({
                action: 'subscriptionExpense',
                accountId: charge.accountId ?? '',
                amount: formatStoredCopBalance(charge.expectedAmount),
                merchantName: subscription?.merchantName ?? charge.subscriptionName,
                categoryId: subscription?.categoryId,
                subcategoryId: subscription?.subcategoryId,
              });
              open('transactions');
            }}
            activeTheme={settings.theme}
            onChanged={() => setDashboardRefreshKey(key => key + 1)}
          />
        );
      case 'settings':
        return (
          <SettingsScreen
            aiEnabled={aiEnabled}
            backupStatus={backupStatus}
            busyMessage={busyMessage}
            backupNotice={backupNotice}
            errorMessage={errorMessage}
            onAiConsentChange={handleAiConsentChange}
            onBack={handleBack}
            onOpenCategories={() => leave(() => open('categories'))}
            onDeleteFinancialData={handleDeleteFinancialData}
            onChooseDriveBackupDirectory={handleChooseDriveBackupDirectory}
            onExportDriveBackup={handleExportDriveBackup}
            onSaveCredential={handleSaveCredential}
            onThemeChange={handleThemeChange}
            onToggleBiometrics={handleToggleBiometrics}
            onToggleLocalCredential={handleToggleLocalCredential}
            settings={settings}
          />
        );
      case 'categories':
        return (
          <CategoriesScreen
            activeTheme={settings.theme}
            database={database}
            onNavigateBack={handleBack}
          />
        );
      case 'transactions':
        return (
          <TransactionsScreen
            activeTheme={settings.theme}
            database={database}
            databaseFailed={databaseFailed}
            initialDraft={transactionsInitialDraft}
            refreshKey={dashboardRefreshKey}
            onForceRefresh={() => setDashboardRefreshKey(k => k + 1)}
            onInitialDraftConsumed={() => setTransactionsInitialDraft(undefined)}
            // The save may finish after the person left Movements: only that screen is closed.
            onDraftClosed={expenseId => {
              if (expenseId) setSubscriptionPaymentReturn(current => current && { ...current, expenseId });
              setStack(current => current[current.length - 1] === 'transactions' ? closeRoute(current) : current);
            }}
          />
        );
      case 'creditCards':
        return (
          <CreditCardsScreen
            activeTheme={settings.theme}
            database={database}
            databaseFailed={databaseFailed}
            initialCardId={cardToPay}
            refreshKey={dashboardRefreshKey}
            onOpenDebitCards={() => leave(() => open('debitCards'))}
          />
        );
      case 'debitCards':
        return (
          <DebitCardsScreen
            activeTheme={settings.theme}
            database={database}
            databaseFailed={databaseFailed}
            refreshKey={dashboardRefreshKey}
            startWithForm={addingAccount}
            onOpenCreditCards={() => leave(() => open('creditCards'))}
            onOpenSettings={() => open('settings')}
            onOpenTransactionsDraft={draft => {
              setTransactionsInitialDraft(draft);
              open('transactions');
            }}
          />
        );
      default:
        return (
          <DashboardScreen
            activeTheme={settings.theme}
            database={database}
            databaseFailed={databaseFailed}
            refreshKey={dashboardRefreshKey}
            onAddAccount={() => { setAddingAccount(true); open('debitCards'); }}
            onOpenAiAssistant={() => open('aiAssistant')}
            onOpenCards={cardId => { setCardToPay(cardId); open('creditCards'); }}
          />
        );
    }
  };

  return (
    <View style={styles.root}>
      <WriteGuardContext.Provider value={writeGuard}>
        <ScreenNavigationContext.Provider value={screenHost}>
          {/* Its own layer: a button of a screen must not cover the menu of the bar. */}
          <View collapsable={false} style={styles.root}>{renderScreen()}</View>
        </ScreenNavigationContext.Provider>
      </WriteGuardContext.Provider>
      {route === 'aiAssistant' || barHidden ? null : (
        <BottomNavigation
          activeTab={activeTab}
          bottomInset={insets.bottom}
          colorScheme={settings.theme}
          moreMenuVisible={moreMenuVisible}
          onAdd={handleAdd}
          onMoreActionPress={next => leave(() => open(next))}
          onMoreMenuVisibleChange={setMoreMenuVisible}
          onTabPress={handleTabPress}
        />
      )}
      <AppAccessGate
        colorScheme={settings.theme}
        isVisible={accessLocked}
        onUnlocked={() => setAccessLocked(false)}
        securityService={securityService}
        settings={settings}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
