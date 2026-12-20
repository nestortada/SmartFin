import { useCallback, useEffect, useRef, useState } from 'react';

// By path: the native index also loads the speech recognizer, which Ajustes does not need.
import { clearGeminiApiKey, hasGeminiApiKey, saveGeminiApiKey } from '../../../native/geminiApiKey';

export type GeminiKeyStatus = 'checking' | 'stored' | 'missing' | 'unreadable';

/** D-G3 (fase 3): whether a Gemini key is stored in the Keystore. The key itself never enters this state. */
export function useGeminiApiKey() {
  const [keyStatus, setKeyStatus] = useState<GeminiKeyStatus>('checking');
  // Once a save or clear confirms, a late answer from the initial check must not overwrite it.
  const written = useRef(false);

  useEffect(() => {
    let mounted = true;
    hasGeminiApiKey()
      .then(stored => { if (mounted && !written.current) setKeyStatus(stored ? 'stored' : 'missing'); })
      .catch(() => { if (mounted && !written.current) setKeyStatus('unreadable'); });
    return () => { mounted = false; };
  }, []);

  /** State changes only after the native write confirms. */
  const saveKey = useCallback(async (value: string) => {
    await saveGeminiApiKey(value);
    written.current = true;
    setKeyStatus('stored');
  }, []);

  const clearKey = useCallback(async () => {
    await clearGeminiApiKey();
    written.current = true;
    setKeyStatus('missing');
  }, []);

  return { clearKey, keyStatus, saveKey };
}
