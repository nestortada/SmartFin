import { useLayoutEffect, useRef } from 'react';
import { editCopAmountInput } from '../utils/copAmountInput';

/**
 * Edits a COP amount field that shows `shown`. With fast typing React Native delivers several texts before rendering, so
 * each edit starts from the last edited text and not from the last rendered one.
 */
export function useCopAmountEdit(shown: string): (text: string) => string {
  const latest = useRef(shown);
  useLayoutEffect(() => { latest.current = shown; });
  return text => {
    latest.current = editCopAmountInput(latest.current, text);
    return latest.current;
  };
}
