import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Whether the system asks to reduce motion; undefined until it answers. */
export function useReduceMotion(): boolean | undefined {
  const [reduced, setReduced] = useState<boolean>();
  useEffect(() => {
    let waiting = true;
    const answer = (enabled: boolean) => {
      if (waiting) setReduced(enabled);
      waiting = false;
    };
    // A change is newer than the answer to the first question, which no longer counts.
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
      waiting = false;
      setReduced(enabled);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(answer, () => answer(false));
    return () => {
      waiting = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}
