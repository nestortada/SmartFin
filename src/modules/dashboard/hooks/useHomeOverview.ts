import { useCallback, useEffect, useState } from 'react';

import type { SmartFinSQLiteDatabase } from '../../../database/sqliteDatabase';
import { getCardDebtStatements } from '../../creditCards';
import { getHomeOverview, type HomeOverview } from '../useCases/getHomeOverview';
import { summarizeHomeCards, type HomeCards } from '../useCases/summarizeHomeCards';

/** What the cards owe by date comes after the balances: it reads their whole history. */
export type HomeCardsState = HomeCards | 'loading' | 'failed';

type HomeOverviewState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; overview: HomeOverview; cards: HomeCardsState };

/**
 * Loads Home when `database` opens and again when `refreshKey` changes. There are no figures until the first read ends,
 * so the screen cannot show a zero that is not real. A refresh keeps the previous figures; if it fails, they are removed.
 * Balances and debt come first and what the cards owe by date afterwards, never next to a debt of another moment.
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
    const load = async (): Promise<void> => {
      const overview = await getHomeOverview(database);
      if (cancelled) return;
      setState({ status: 'ready', overview, cards: overview.hasCardDebt ? 'loading' : {} });
      if (!overview.hasCardDebt) return;
      let cards: HomeCardsState;
      try {
        const read = await getCardDebtStatements(database);
        if (cancelled) return;
        // Something was saved after the balances were read, for example a payment: they are read again too.
        if (read.revision !== overview.revision) return load();
        cards = summarizeHomeCards(read.cards);
      } catch {
        cards = 'failed';
      }
      if (!cancelled) setState({ status: 'ready', overview, cards });
    };
    load().catch(() => { if (!cancelled) setState({ status: 'error' }); });
    return () => { cancelled = true; };
  }, [attempt, database, refreshKey]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt(current => current + 1);
  }, []);

  return { ...state, retry };
}
