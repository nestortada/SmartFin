import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';

export type ScreenNavigation = {
  /** Steps back inside the screen. Returns false when there is nothing to step back from. */
  back?: () => boolean;
  /** Something typed in the screen itself, outside its modals, would be lost by leaving it. */
  hasDraft?: boolean;
};

type ScreenNavigationHost = {
  /** A screen may register more than once, such as each section of Settings with its own draft. Returns the removal. */
  register: (screen: { current: ScreenNavigation }) => () => void;
  setBarHidden: (hidden: boolean) => void;
};

/** Provided by AppNavigator. Without it (a screen rendered on its own) registering does nothing. */
export const ScreenNavigationContext = createContext<ScreenNavigationHost | undefined>(undefined);

/** Lets the mounted screen answer Android Back before the navigator does, and hide the bottom bar. */
export function useScreenNavigation(screen: ScreenNavigation, barHidden = false) {
  const host = useContext(ScreenNavigationContext);
  const current = useRef(screen);
  current.current = screen;
  useEffect(() => host?.register(current), [host]);
  useLayoutEffect(() => {
    host?.setBarHidden(barHidden);
    return () => host?.setBarHidden(false);
  }, [barHidden, host]);
}
