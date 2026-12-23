# Tokens

Valores de Material 3 (documentación de `material-components-android` 1.14.0, consultada el 2026-12-23). Se implementan en la etapa 4.4 en `src/shared/theme/`, que aún no existe: `color`, `typography`, `shape`, `spacing` y `motion`. La paleta concreta se elige en 4.1.

## Color

Solo por rol. Cada superficie tiene su color de contenido:

| Rol | Contenido | Tono claro / oscuro |
|---|---|---|
| `primary` | `onPrimary` | 40 / 80 |
| `surface` | `onSurface` | |
| `surfaceContainer` | `onSurface` | 94 / 12 |
| `error` | `onError` | |

Mide cada pareja con `contrastRatio` de `__tests__/helpers/contrast.ts`. Los tokens entran en `__tests__/designTokens.test.ts` en 4.4.

Colores activos hoy, útiles como punto de partida: `#2848ee` en claro y `#bbc3ff` en oscuro (`src/modules/transactions/ui/transactionsTheme.ts`).

## Glass

El peor fondo posible es negro bajo un tinte claro y blanco bajo un tinte oscuro. Para 4,5:1 con los colores activos de hoy, la **opacidad mínima del tinte** es 85 % en claro (`#2848ee` sobre tinte blanco) y 73 % en oscuro (`#bbc3ff` sobre tinte `#12121a`). El blur no permite bajarla. Si cambia la paleta, se recalcula.

## Tipografía

Manrope en toda la app. Tamaños en sp: Display 57/45/36, Headline 32/28/24, Title 22/16/14, Body 16/14/12, Label 14/12/11.

Solo existen los pesos 400, 600, 700 y 800 (`android/app/src/main/assets/fonts/`): donde Material pide «Medium» (500), usa 600. Android elige el archivo por `fontFamily` (`Manrope-SemiBold`), no por `fontWeight`. **Sin comprobar:** que Manrope tenga cifras tabulares.

## Forma

Radios en dp: 0, 4, 8, 12, 16, 20, 28, 32, 48 y completa.

## Movimiento

Muelles de Material (amortiguación / rigidez), de rápido a lento:

| Tipo | Rápido | Normal | Lento |
|---|---|---|---|
| Espacial (posición, tamaño) | 0,9 / 1400 | 0,9 / 700 | 0,9 / 300 |
| Efectos (color, opacidad) | 1 / 3800 | 1 / 1600 | 1 / 800 |

La amortiguación de Material es una **razón**. `Animated.spring` recibe el coeficiente: con `mass` 1, `damping = 2 × razón × √rigidez`.

## Barra de navegación

64 dp de alto; indicador de 56 × 32 dp.
