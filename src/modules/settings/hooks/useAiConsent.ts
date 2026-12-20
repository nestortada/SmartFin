import { useCallback, useEffect, useState } from 'react';

import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import {
  AI_DISCLOSURE_VERSION,
  createSqliteAiConsentRepository,
  isAiConsentCurrent,
} from '../repositories/sqliteSettingsRepository';

/** D-G1 (fase 3): UI state of the AI consent. Missing, older or unreadable consent means disabled. */
export function useAiConsent(database: SmartFinSQLiteDatabase | undefined) {
  const [aiEnabled, setAiEnabled] = useState(false);

  useEffect(() => {
    let mounted = true;
    setAiEnabled(false);
    if (!database) return () => { mounted = false; };
    createSqliteAiConsentRepository(database).getAiConsentVersion()
      .then(version => { if (mounted) setAiEnabled(isAiConsentCurrent(version)); })
      .catch(() => { if (mounted) setAiEnabled(false); });
    return () => { mounted = false; };
  }, [database]);

  /** `true` stores the current disclosure version; `false` revokes. State changes only after the write. */
  const setAiConsent = useCallback(async (enabled: boolean) => {
    if (!database) throw new Error('La base de datos local aún no está lista.');
    await createSqliteAiConsentRepository(database).saveAiConsentVersion(enabled ? AI_DISCLOSURE_VERSION : null);
    setAiEnabled(enabled);
  }, [database]);

  return { aiEnabled, setAiConsent };
}
