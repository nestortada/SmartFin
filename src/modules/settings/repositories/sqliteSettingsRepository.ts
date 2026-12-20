import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import {
  readString,
  resultSetToRows,
  type SQLiteRow,
} from '../../../database/sqliteRows';
import {
  DEFAULT_SETTINGS,
  type AppTheme,
  type SettingsState,
} from '../types';

export type SettingsRepository = {
  getSettings: () => Promise<SettingsState>;
  saveSettings: (settings: SettingsState) => Promise<void>;
};

type PersistedSettingKey = keyof SettingsState;

const SETTING_KEYS: PersistedSettingKey[] = [
  'theme',
  'biometricsEnabled',
  'localCredentialEnabled',
];

function isAppTheme(value: string): value is AppTheme {
  return value === 'dark' || value === 'light';
}

function parseBoolean(value: string): boolean {
  return value === 'true';
}

function settingRowToPair(row: SQLiteRow): [string, string] {
  return [readString(row, 'setting_key'), readString(row, 'setting_value')];
}

function mergePersistedSettings(rows: SQLiteRow[]): SettingsState {
  const persisted = new Map(rows.map(settingRowToPair));
  const theme = persisted.get('theme');

  return {
    theme: theme && isAppTheme(theme) ? theme : DEFAULT_SETTINGS.theme,
    biometricsEnabled: parseBoolean(
      persisted.get('biometricsEnabled') ??
        String(DEFAULT_SETTINGS.biometricsEnabled),
    ),
    localCredentialEnabled: parseBoolean(
      persisted.get('localCredentialEnabled') ??
        String(DEFAULT_SETTINGS.localCredentialEnabled),
    ),
  };
}

function serializeSetting(settings: SettingsState, key: PersistedSettingKey): string {
  return String(settings[key]);
}

// D-G1 (fase 3): bump whenever the disclosure text changes, so the assistant asks for consent again.
export const AI_DISCLOSURE_VERSION = '2026-12-19';
// Kept out of SETTING_KEYS on purpose: saveSettings rewrites every key from a possibly stale state.
const AI_CONSENT_KEY = 'aiConsentVersion';

export type AiConsentRepository = {
  getAiConsentVersion: () => Promise<string | undefined>;
  /** `null` revokes the consent. */
  saveAiConsentVersion: (version: string | null) => Promise<void>;
};

/** The assistant may reach the network only when the stored version equals the current disclosure. */
export function isAiConsentCurrent(version: string | undefined): boolean {
  return version === AI_DISCLOSURE_VERSION;
}

export function createSqliteAiConsentRepository(
  database: SmartFinSQLiteDatabase,
): AiConsentRepository {
  return {
    getAiConsentVersion: async () => {
      const [resultSet] = await database.executeSql(
        'SELECT setting_value FROM app_settings WHERE setting_key = ?;',
        [AI_CONSENT_KEY],
      );
      const [row] = resultSetToRows(resultSet);
      return row ? readString(row, 'setting_value') : undefined;
    },
    saveAiConsentVersion: async version => {
      if (version === null) {
        await database.executeSql('DELETE FROM app_settings WHERE setting_key = ?;', [AI_CONSENT_KEY]);
        return;
      }
      await database.executeSql(
        'INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?);',
        [AI_CONSENT_KEY, version, new Date().toISOString()],
      );
    },
  };
}

export function createSqliteSettingsRepository(
  database: SmartFinSQLiteDatabase,
): SettingsRepository {
  return {
    getSettings: async () => {
      const [resultSet] = await database.executeSql(
        `SELECT setting_key, setting_value
        FROM app_settings
        WHERE setting_key IN (?, ?, ?);`,
        SETTING_KEYS,
      );

      return mergePersistedSettings(resultSetToRows(resultSet));
    },
    saveSettings: async settings => {
      const updatedAt = new Date().toISOString();

      for (const key of SETTING_KEYS) {
        await database.executeSql(
          `INSERT OR REPLACE INTO app_settings (
            setting_key,
            setting_value,
            updated_at
          ) VALUES (?, ?, ?);`,
          [key, serializeSetting(settings, key), updatedAt],
        );
      }
    },
  };
}
