/**
 * Colour by role, direction A «Saldo claro» (docs/fase-4/PLAN.md, D-U9).
 * `__tests__/designTokens.test.ts` measures every allowed pair in both themes: a new role needs its pair there.
 */
export type ColorTokens = {
  /** App background. */
  surface: string;
  /** Cards, lists, sheets and form fields; also the glass fallback when transparency is reduced. */
  surfaceContainer: string;
  /** Unselected chips, icon tiles and the pressed state of the navigation bar. */
  surfaceContainerHigh: string;
  onSurface: string;
  onSurfaceVariant: string;
  /** Border that identifies a control, such as a text field. */
  outline: string;
  /** Decorative divider: it has no contrast minimum, so it never carries meaning alone. */
  outlineVariant: string;
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  onPrimaryContainerVariant: string;
  /** Income, on the surface roles. Always with a sign, text or icon. */
  tertiary: string;
  debtContainer: string;
  /** Text on `debtContainer`; inverted, the button inside it. */
  onDebtContainer: string;
  error: string;
  onError: string;
  /** Behind dialogs and sheets. */
  scrim: string;
  /** Translucent tint of the floating layer, without blur (D-U4). Labels on it: `primary` active, `onSurface` inactive. */
  glass: string;
  /** Decorative edge of the glass. */
  glassOutline: string;
};

export type ColorScheme = 'light' | 'dark';

export const colors: Record<ColorScheme, ColorTokens> = {
  light: {
    surface: '#f5f4fb',
    surfaceContainer: '#ffffff',
    surfaceContainerHigh: '#e9e8f4',
    onSurface: '#1a1b22',
    onSurfaceVariant: '#565767',
    outline: '#565767',
    outlineVariant: '#c9c8d8',
    primary: '#2848ee',
    onPrimary: '#ffffff',
    primaryContainer: '#dde1ff',
    onPrimaryContainer: '#0b1a66',
    onPrimaryContainerVariant: '#35438f',
    tertiary: '#00693a',
    debtContainer: '#ffe0c2',
    onDebtContainer: '#4b2600',
    error: '#a3261f',
    onError: '#ffffff',
    scrim: 'rgba(0, 0, 0, 0.32)',
    glass: 'rgba(255, 255, 255, 0.9)',
    glassOutline: 'rgba(255, 255, 255, 0.8)',
  },
  dark: {
    surface: '#111218',
    surfaceContainer: '#1c1d25',
    surfaceContainerHigh: '#2a2b35',
    onSurface: '#e6e4ee',
    onSurfaceVariant: '#c0bfd0',
    outline: '#c0bfd0',
    outlineVariant: '#444554',
    primary: '#bbc3ff',
    onPrimary: '#0c1f8f',
    primaryContainer: '#2b3a9e',
    onPrimaryContainer: '#ffffff',
    onPrimaryContainerVariant: '#d5daff',
    tertiary: '#5fdd97',
    debtContainer: '#5c3a12',
    onDebtContainer: '#ffdcbb',
    error: '#ffb4ab',
    onError: '#690005',
    scrim: 'rgba(0, 0, 0, 0.32)',
    glass: 'rgba(28, 29, 37, 0.86)',
    glassOutline: 'rgba(255, 255, 255, 0.14)',
  },
};
