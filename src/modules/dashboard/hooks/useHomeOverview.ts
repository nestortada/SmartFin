import { useCallback, useEffect, useState } from 'react';

import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { getHomeOverview, type HomeOverview } from '../useCases/getHomeOverview';

type HomeOverviewState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; overview: HomeOverview };

/**
 * Loads Home when `database` opens and again when `refreshKey` changes. There are no figures until the first read ends,
 * so the screen cannot show a zero that is not real. A refresh keeps the previous figures; if it fails, they are removed.
 */
export function useHomeOverview(
  database: SmartFinSQLiteDatabase | undefined,
  refreshKey: number,
): HomeOverviewState & { retry: () => void } {
  const [state, setState] = useState<HomeOverviewState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!database) return undefined;
    let cancelled = false;
    getHomeOverview(database).then(
      overview => { if (!cancelled) setState({ status: 'ready', overview }); },
      () => { if (!cancelled) setState({ status: 'error' }); },
    );
    return () => { cancelled = true; };
  }, [attempt, database, refreshKey]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt(current => current + 1);
  }, []);

  return { ...state, retry };
}
