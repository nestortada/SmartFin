import { useRef } from 'react';

/** True when the person changed what the form showed on opening. Leave out of `value` whatever the app fills in later. */
export function useHasDraft(open: boolean, value: unknown): boolean {
  const current = JSON.stringify(value);
  const initial = useRef<string | undefined>(undefined);
  if (!open) initial.current = undefined;
  else initial.current ??= current;
  return open && current !== initial.current;
}
