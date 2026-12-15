# Defectos financieros conocidos

Defectos confirmados con una reproducción `test.failing` versionada. Mientras la aceptación siga fallando, el defecto es preexistente: no lo atribuyas al cambio que revisas, salvo que lo agrave. Si el cambio toca esas líneas, contrástalo con las aceptaciones y menciónalo como preexistente en el informe. Si el cambio lo corrige, la reproducción debe pasar a la suite estable.

## D1: `paid_installments` nunca avanza y bloquea el cierre de la tarjeta
- Estado: confirmado
- Problema o decisión: ningún código de producción escribe `paid_installments` (solo la siembra demo). Tras pagar toda la deuda, cuota a cuota o con `fullDebt`, el plan sigue `active` con 0 cuotas pagadas y `deleteCreditCard` rechaza el cierre por «compras a cuotas vigentes». El motor en centavos no lee esa columna; la vista general y el cierre sí. Cuotas facturadas, cuotas pagadas y progreso guardado son tres números distintos: la regla de producto sigue abierta.
- Evidencia: `__tests__/reproductions/creditCardInstallmentProgress.repro.ts:75` y `:82` (`test.failing`); caracterizaciones en `:35` y `:49`; caso ambiguo en `:63`; `docs/linea-base-fase0.md:76`.
- Archivos y pruebas: `src/modules/creditCards/useCases/manageCreditCards.ts:179-181` (filtro `pendingInstallments > 0`), `src/modules/creditCards/useCases/getCreditCardsOverview.ts`, `src/modules/creditCards/database/originalInstallmentRevisions.ts` («legacy, is not read»).
- Aplicable mientras: las dos aceptaciones sigan en `test.failing` y nadie escriba `paid_installments` fuera de la siembra.
- Última validación: 2026-11-28 en a40a33b.
