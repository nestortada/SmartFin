export type AppRoute =
  | 'dashboard'
  | 'aiAssistant'
  | 'transactions'
  | 'settings'
  | 'creditCards'
  | 'debitCards'
  | 'categories'
  | 'subscriptions';

/** Home is always the base; opening a route already in the stack moves it to the top, so the stack never grows. */
export const HOME_STACK: readonly AppRoute[] = ['dashboard'];

export function openRoute(stack: readonly AppRoute[], route: AppRoute): readonly AppRoute[] {
  return route === 'dashboard' ? HOME_STACK : [...stack.filter(open => open !== route), route];
}

export function closeRoute(stack: readonly AppRoute[]): readonly AppRoute[] {
  return stack.length > 1 ? stack.slice(0, -1) : stack;
}
