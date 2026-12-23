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
import { Alert, AppState } from 'react-native';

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

type AppRoute =
  | 'dashboard'
  | 'aiAssistant'
  | 'transactions'
  | 'settings'
  | 'creditCards'
  | 'debitCards'
  | 'categories'
  | 'subscriptions';

export function AppNavigator() {
  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [database, setDatabase] = useState<SmartFinSQLiteDatabase>();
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
  const [subscriptionPaymentReturn, setSubscriptionPaymentReturn] = useState<SubscriptionCharge>();
  /**
   * Incrementing this key forces useDashboardSummary to re-fetch from SQLite.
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

        setRoute('dashboard');
      })
      .catch(() => {
        if (!isMounted) {
          return;
        }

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
    (enabled: boolean) => runSettingsTask(
      enabled ? 'Activando el asistente de IA...' : 'Desactivando el asistente de IA...',
      () => setAiConsent(enabled),
    ),
    [runSettingsTask, setAiConsent],
  );

  // ─── Handlers ─────────────────────────────────────────────────────────────

  const handleThemeChange = useCallback(
    async (theme: SettingsState['theme']) => {
      if (!settingsRepository) {
        await persistSettings({ ...settings, theme });
        return;
      }

      const nextSettings = await updateTheme(settingsRepository, settings, theme);
      setSettings(nextSettings);
    },
    [persistSettings, settings, settingsRepository],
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
      await runSettingsTask('Guardando credencial local...', async () => {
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

      await runSettingsTask('Desactivando PIN de acceso...', async () => {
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

  // ─── Render ───────────────────────────────────────────────────────────────

  if (route === 'aiAssistant') {
    return (
      <>
        <AiAssistantScreen
          accessLocked={accessLocked}
          activeTheme={settings.theme}
          aiEnabled={aiEnabled}
          database={database}
          onAiConsentChange={setAiConsent}
          onBack={() => setRoute('dashboard')}
          onCommitted={() => setDashboardRefreshKey(key => key + 1)}
        />
        <AppAccessGate
          colorScheme={settings.theme}
          isVisible={accessLocked}
          onUnlocked={() => setAccessLocked(false)}
          securityService={securityService}
          settings={settings}
        />
      </>
    );
  }

  if (route === 'subscriptions') {
    return (
      <>
        <SubscriptionsScreen
          initialPaymentCharge={subscriptionPaymentReturn}
          onInitialPaymentConsumed={() => setSubscriptionPaymentReturn(undefined)}
          onCreateTransaction={(charge, subscription) => {
            setSubscriptionPaymentReturn(charge);
            setTransactionsInitialDraft({
              action: 'subscriptionExpense',
              accountId: charge.accountId ?? '',
              amount: formatStoredCopBalance(charge.expectedAmount),
              merchantName: subscription?.merchantName ?? charge.subscriptionName,
              categoryId: subscription?.categoryId,
              subcategoryId: subscription?.subcategoryId,
            });
            setRoute('transactions');
          }}
          activeTheme={settings.theme}
          onChanged={() => setDashboardRefreshKey(key => key + 1)}
          onNavigateToHome={() => setRoute('dashboard')}
          onNavigateToTransactions={() => setRoute('transactions')}
          onOpenSettings={() => setRoute('settings')}
          onOpenCreditCards={() => setRoute('creditCards')}
          onOpenDebitCards={() => setRoute('debitCards')}
        />
        <AppAccessGate
          colorScheme={settings.theme}
          isVisible={accessLocked}
          onUnlocked={() => setAccessLocked(false)}
          securityService={securityService}
          settings={settings}
        />
      </>
    );
  }

  if (route === 'settings') {
    return (
      <>
        <SettingsScreen
          aiEnabled={aiEnabled}
          backupStatus={backupStatus}
          busyMessage={busyMessage}
          backupNotice={backupNotice}
          errorMessage={errorMessage}
          onAiConsentChange={handleAiConsentChange}
          onBack={() => setRoute('dashboard')}
          onNavigateToHome={() => setRoute('dashboard')}
          onNavigateToTransactions={() => setRoute('transactions')}
          onOpenCategories={() => setRoute('categories')}
          onOpenSubscriptions={() => setRoute('subscriptions')}
          onOpenCreditCards={() => setRoute('creditCards')}
          onOpenDebitCards={() => setRoute('debitCards')}
          onDeleteFinancialData={handleDeleteFinancialData}
          onChooseDriveBackupDirectory={handleChooseDriveBackupDirectory}
          onExportDriveBackup={handleExportDriveBackup}
          onSaveCredential={handleSaveCredential}
          onThemeChange={handleThemeChange}
          onToggleBiometrics={handleToggleBiometrics}
          onToggleLocalCredential={handleToggleLocalCredential}
          settings={settings}
        />
        <AppAccessGate
          colorScheme={settings.theme}
          isVisible={accessLocked}
          onUnlocked={() => setAccessLocked(false)}
          securityService={securityService}
          settings={settings}
        />
      </>
    );
  }

  if (route === 'categories') {
    return (
      <>
        <CategoriesScreen
          activeTheme={settings.theme}
          database={database}
          onNavigateBack={() => setRoute('settings')}
          onNavigateToHome={() => setRoute('dashboard')}
          onNavigateToTransactions={() => setRoute('transactions')}
          onOpenCreditCards={() => setRoute('creditCards')}
          onOpenDebitCards={() => setRoute('debitCards')}
          onOpenSettings={() => setRoute('settings')}
          onOpenSubscriptions={() => setRoute('subscriptions')}
        />
        <AppAccessGate
          colorScheme={settings.theme}
          isVisible={accessLocked}
          onUnlocked={() => setAccessLocked(false)}
          securityService={securityService}
          settings={settings}
        />
      </>
    );
  }

  if (route === 'transactions') {
    return (
      <>
        <TransactionsScreen
          activeTheme={settings.theme}
          database={database}
          initialDraft={transactionsInitialDraft}
          refreshKey={dashboardRefreshKey}
          onNavigateToHome={() => setRoute('dashboard')}
          onOpenSettings={() => setRoute('settings')}
          onOpenSubscriptions={() => setRoute('subscriptions')}
          onOpenCreditCards={() => setRoute('creditCards')}
          onOpenDebitCards={() => setRoute('debitCards')}
          onForceRefresh={() => setDashboardRefreshKey(k => k + 1)}
          onInitialDraftConsumed={() => setTransactionsInitialDraft(undefined)}
          onSubscriptionExpenseSaved={() => setRoute('subscriptions')}
        />
        <AppAccessGate
          colorScheme={settings.theme}
          isVisible={accessLocked}
          onUnlocked={() => setAccessLocked(false)}
          securityService={securityService}
          settings={settings}
        />
      </>
    );
  }

  if (route === 'creditCards') {
    return (
      <>
        <CreditCardsScreen
          activeTheme={settings.theme}
          database={database}
          refreshKey={dashboardRefreshKey}
          onNavigateToHome={() => setRoute('dashboard')}
          onNavigateToTransactions={() => setRoute('transactions')}
          onOpenDebitCards={() => setRoute('debitCards')}
          onOpenSettings={() => setRoute('settings')}
          onOpenSubscriptions={() => setRoute('subscriptions')}
        />
        <AppAccessGate
          colorScheme={settings.theme}
          isVisible={accessLocked}
          onUnlocked={() => setAccessLocked(false)}
          securityService={securityService}
          settings={settings}
        />
      </>
    );
  }

  if (route === 'debitCards') {
    return (
      <>
        <DebitCardsScreen
          activeTheme={settings.theme}
          database={database}
          refreshKey={dashboardRefreshKey}
          onNavigateToHome={() => setRoute('dashboard')}
          onNavigateToTransactions={() => setRoute('transactions')}
          onOpenCreditCards={() => setRoute('creditCards')}
          onOpenSettings={() => setRoute('settings')}
          onOpenSubscriptions={() => setRoute('subscriptions')}
          onOpenTransactionsDraft={draft => {
            setTransactionsInitialDraft(draft);
            setRoute('transactions');
          }}
        />
        <AppAccessGate
          colorScheme={settings.theme}
          isVisible={accessLocked}
          onUnlocked={() => setAccessLocked(false)}
          securityService={securityService}
          settings={settings}
        />
      </>
    );
  }

  return (
    <>
      <DashboardScreen
        activeTheme={settings.theme}
        database={database}
        refreshKey={dashboardRefreshKey}
        onOpenAiAssistant={() => setRoute('aiAssistant')}
        onOpenCreditCards={() => setRoute('creditCards')}
        onOpenDebitCards={() => setRoute('debitCards')}
        onOpenSettings={() => setRoute('settings')}
        onOpenSubscriptions={() => setRoute('subscriptions')}
        onNavigateToTransactions={() => setRoute('transactions')}
      />
      <AppAccessGate
        colorScheme={settings.theme}
        isVisible={accessLocked}
        onUnlocked={() => setAccessLocked(false)}
        securityService={securityService}
        settings={settings}
      />
    </>
  );
}
