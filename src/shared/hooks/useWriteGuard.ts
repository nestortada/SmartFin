import { createContext, useContext, useState } from 'react';
import { Alert } from 'react-native';
import { SQLiteCommandFailure } from '../../database/atomicSQLite';
import { sqliteConnectionState } from '../../database/managedSQLite';
import type { SmartFinSQLiteDatabase } from '../../database/sqliteDatabase';

const UNCERTAIN_MESSAGE = 'No se pudo confirmar si la última operación se guardó. '
  + 'Para no duplicarla, cierra SmartFin por completo, vuelve a abrirla y comprueba si aparece.';

/** Also a SQLiteCommandFailure, so the screens that already show those messages show this one. */
export class UncertainWriteError extends SQLiteCommandFailure {
  constructor(error: unknown) {
    super({ status: 'unknown', error });
    this.message = UNCERTAIN_MESSAGE;
  }
}

/**
 * Runs the writes of the screens and guards the ways out of them. After one whose COMMIT could not be confirmed, none runs again until the process
 * restarts: the row may be saved, and repeating it from this or another screen would duplicate it.
 */
export function createWriteGuard() {
  let running = 0;
  let uncertain: UncertainWriteError | undefined;
  return {
    isRunning: () => running > 0,
    /** Every way out of a form or screen: nothing while a write runs, and a question if there is an unsaved draft. */
    leave(hasDraft: boolean, exit: () => void) {
      if (running > 0) return;
      if (!hasDraft) exit();
      else Alert.alert('¿Descartar los cambios?', 'Lo que escribiste no se ha guardado.', [
        { text: 'Seguir editando', style: 'cancel' },
        { text: 'Descartar', style: 'destructive', onPress: exit },
      ], { cancelable: true });
    },
    /** Pass the connection when the write goes straight to a repository: it reports a lost COMMIT only by its state. */
    async write<T>(task: () => Promise<T>, database?: SmartFinSQLiteDatabase): Promise<T> {
      if (uncertain) throw uncertain;
      running += 1;
      try {
        return await task();
      } catch (error) {
        if ((error instanceof SQLiteCommandFailure && error.result.status === 'unknown')
          || (database && sqliteConnectionState(database)?.status === 'quarantined')) {
          uncertain = new UncertainWriteError(error);
          throw uncertain;
        }
        throw error;
      } finally {
        running -= 1;
      }
    },
  };
}

export type WriteGuard = ReturnType<typeof createWriteGuard>;

/** AppNavigator provides one guard for the whole app. A screen rendered on its own uses its own. */
export const WriteGuardContext = createContext<WriteGuard | undefined>(undefined);

export function useWriteGuard(): WriteGuard {
  const shared = useContext(WriteGuardContext);
  const [own] = useState(createWriteGuard);
  return shared ?? own;
}
