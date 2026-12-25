# Componentes y estados

## Lo que existe (2026-12-23)

`src/shared/components/` solo exporta `BottomNavigation` y `ModulePlaceholder`. Cada módulo tiene su tema y sus piezas: `src/modules/settings/ui/components/primitives.tsx`, `src/modules/subscriptions/ui/subscriptionDesign.tsx`, `src/modules/creditCards/ui/creditCardsPalette.ts`, `src/modules/accounts/ui/debitCardsPalette.ts` y `src/modules/transactions/ui/transactionsTheme.ts`. No copies esas piezas a otro módulo: si dos las necesitan, el componente va a `src/shared/components/`.

## Lo que se crea en 4.4B

| Componente | Responsabilidad | Material |
|---|---|---|
| `Button` | Primario, secundario y texto; estados pulsado, deshabilitado y en curso (bloquea el doble envío) | Opaco |
| `Card` | Agrupa contenido relacionado | Opaco |
| `MoneyText` | Muestra un importe con `formatCurrency` o `formatCurrencyWithCents`, su signo y su etiqueta accesible. No calcula ni redondea por su cuenta | Opaco |
| `MoneyField` | Entrada de importes sobre `src/shared/utils/copAmountInput.ts` | Opaco |
| `BottomSheet` | Captura y selección; atrás la cierra | Opaco |
| `GlassSurface` | Único lugar que implementa el glass, su fallback y «Reducir transparencia» | Glass |
| `EmptyState` / `ErrorState` | Mensaje y siguiente paso | Opaco |
| `Icon` | `MaterialIcons` con tamaño y color por token; decorativo u objetivo con etiqueta | — |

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
