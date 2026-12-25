# Tokens

Implementados en `src/shared/theme/` (etapa 4.4A, 2026-12-25): `colors`, `typography`, `tabularFigures`, `moneyFontSize`, `shape`, `spacing`, `minTouchTarget` y `motion`. Los valores están en el código; aquí, las reglas de uso. Escalas de Material 3 según `material-components-android` 1.14.0 (consultada el 2026-12-23).

## Color

Solo por rol, en `colors.light` y `colors.dark`. Parejas permitidas:

| Superficie | Contenido |
|---|---|
| `surface`, `surfaceContainer`, `surfaceContainerHigh` | `onSurface`, `onSurfaceVariant`, `primary`, `tertiary` (ingreso), `error`; borde de control `outline` |
| `primary` | `onPrimary` |
| `primaryContainer` | `onPrimaryContainer`, `onPrimaryContainerVariant` |
| `debtContainer` | `onDebtContainer`; dentro, el botón usa la pareja invertida |
| `error` | `onError` |
| `glass` | `primary` (activa) y `onSurface` (inactiva) |

`outlineVariant`, `glassOutline` y `scrim` son decorativos: nunca identifican un control por sí solos. Tampoco basta `surfaceContainerHigh` para marcar el elegido (≈1,1–1,3 frente a su fondo): añade color de contenido, peso o icono, y `accessibilityState`. Un rol o una pareja nuevos se añaden a `__tests__/designTokens.test.ts`, que mide todas las parejas en ambos temas.

## Glass

Tinte blanco al 90 % en claro y `#1c1d25` al 86 % en oscuro, sin blur. El peor fondo posible es negro bajo el claro y blanco bajo el oscuro: la etiqueta activa da 5,15 y 6,40. La **opacidad mínima** para 4,5:1 es 85 % en claro y 77 % en oscuro (antes 73 %, con la paleta anterior). Si cambia la paleta, se recalcula. El FAB no es glass: es `primary` opaco. Con «Reducir transparencia», el glass pasa a `surfaceContainer`.

## Tipografía

Manrope en toda la app. Solo existen los pesos 400, 600, 700 y 800 (`android/app/src/main/assets/fonts/`): donde Material pide «Medium» (500), se usa 600. Android elige el archivo por `fontFamily` (`Manrope-SemiBold`), no por `fontWeight`.

Los importes añaden `tabularFigures`; el archivo de la fuente incluye esas cifras, sin comprobar en pantalla. Un importe nunca se trunca: encoge hasta `moneyFontSize.min` (16 sp), después baja a su propia línea y, solo si aún no cabe, encoge hasta `moneyFontSize.lastResort` (12 sp).

## Forma

`shape`: radios en dp 0, 4, 8, 12, 16, 20, 28, 32, 48 y completa.

## Espaciado

`spacing`: 4, 8, 12, 16, 24 y 32 dp. `minTouchTarget`: 48 dp.

## Movimiento

Muelles de Material (amortiguación / rigidez), de rápido a lento:

| Tipo | Rápido | Normal | Lento |
|---|---|---|---|
| Espacial (posición, tamaño) | 0,9 / 1400 | 0,9 / 700 | 0,9 / 300 |
| Efectos (color, opacidad) | 1 / 3800 | 1 / 1600 | 1 / 800 |

La amortiguación de Material es una **razón**. `Animated.spring` recibe el coeficiente: con `mass` 1, `damping = 2 × razón × √rigidez`. `motion` ya lo trae convertido.

## Barra de navegación

64 dp de alto; indicador de 56 × 32 dp.
