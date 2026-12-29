import type { AppTheme } from '../../settings';

export type TransactionsThemeColors = {
  background: string;
  border: string;
  card: string;
  muted: string;
  primary: string;
  text: string;
};

export function getTransactionsThemeColors(activeTheme: AppTheme): TransactionsThemeColors {
  const isDark = activeTheme === 'dark';

  return {
    background: isDark ? '#0d0b14' : '#f4f3f8',
    text: isDark ? '#f1f0ff' : '#19191d',
    muted: isDark ? '#c5c5d9' : '#686678',
    border: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(35, 42, 65, 0.12)',
    card: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 255, 255, 0.72)',
    primary: isDark ? '#bbc3ff' : '#2848ee',
  };
}
