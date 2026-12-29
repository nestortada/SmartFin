# Componentes y estados

## Antes de migrar

Cada módulo tiene todavía su tema y sus piezas: `src/modules/settings/ui/components/primitives.tsx`, `src/modules/subscriptions/ui/subscriptionDesign.tsx`, `src/modules/creditCards/ui/creditCardsPalette.ts`, `src/modules/accounts/ui/debitCardsPalette.ts` y `src/modules/transactions/ui/transactionsTheme.ts`. No copies esas piezas a otro módulo: si dos las necesitan, el componente va a `src/shared/components/`.

## Componentes compartidos (4.4B)

En `src/shared/components/`. Todos reciben `colorScheme` (el tema de Ajustes, no el del sistema).

| Componente | Responsabilidad | Material |
|---|---|---|
| `Button` | Primario, secundario y texto; estados pulsado, deshabilitado y en curso (bloquea el doble envío mientras corre la promesa de `onPress`). No sustituye la protección `confirmed`/`unknown` de la pantalla | Opaco |
| `Card` | Agrupa contenido relacionado; tono neutro, `primary` o `debt` | Opaco |
| `MoneyText` | Muestra un importe con `formatCurrency`, un solo signo y su etiqueta accesible. No calcula ni redondea por su cuenta. Un agregado que pueda ser negativo usa `kind` neutro. Antes de usarlo en una lista larga se miden frames | Opaco |
| `MoneyField` | Entrada de importes sobre `src/shared/utils/copAmountInput.ts`. Entrega texto: la pantalla lo convierte y el caso de uso lo valida | Opaco |
| `BottomSheet` | Captura y selección; atrás la cierra, tocar fuera no. Mientras corre la operación, la pantalla pasa `busy` y nada la cierra. La acción principal va en `footer`, fuera del scroll | Opaco |
| `GlassSurface` | Único lugar que implementa el glass; con `opaque` («Reducir transparencia») pasa a `surfaceContainer` | Glass |
| `EmptyState` / `ErrorState` | Mensaje y siguiente paso. Sin `onRetry` si reintentar no es seguro | Opaco |
| `Icon` | `MaterialIcons` con tamaño y color por token; decorativo u objetivo con etiqueta | — |
| `Text` | Todo texto con un estilo de `typography`. Con letra ampliada usa la altura de línea natural: la del token recorta «g», «j» y «p» desde Android 14 | — |

Ninguna pantalla implementa su propio glass ni su propio campo de importe.

## Estados

| Estado | Qué debe verse |
|---|---|
| Carga | Indicador sin mostrar antes un vacío ni un `$ 0` que parezcan reales |
| Vacío | Qué falta y la acción para empezar |
| Error | Qué pasó en palabras del usuario, si se guardó algo y cómo reintentar |
| En curso | Acción bloqueada y con estado `busy` accesible |
| Éxito | Solo después de que el caso de uso confirme el COMMIT |

## Accesibilidad

- `accessibilityRole`, `accessibilityLabel` y `accessibilityState` en cada control; el icono decorativo se oculta al lector.
- La etiqueta de un importe dice qué es («Deuda total, 120.000 pesos»), no solo la cifra.
- Un objetivo visual menor de 48 dp se amplía con `hitSlop`, sin solaparse con el vecino.
- El texto crece hasta el 200 %: usa `minHeight`, no `height`, y permite varias líneas.
