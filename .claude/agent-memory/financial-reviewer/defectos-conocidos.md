# Defectos financieros conocidos

Defectos confirmados con una reproducción `test.failing` versionada. Mientras la aceptación siga fallando, el defecto es preexistente: no lo atribuyas al cambio que revisas, salvo que lo agrave. Si el cambio toca esas líneas, contrástalo con las aceptaciones y menciónalo como preexistente en el informe. Si el cambio lo corrige, la reproducción debe pasar a la suite estable.

## D1: `paid_installments` nunca avanza y bloquea el cierre de la tarjeta
- Estado: confirmado
- Problema o decisión: ningún código de producción escribe `paid_installments` (solo la siembra demo). Tras pagar toda la deuda, cuota a cuota o con `fullDebt`, el plan sigue `active` con 0 cuotas pagadas y `deleteCreditCard` rechaza el cierre por «compras a cuotas vigentes». El motor en centavos no lee esa columna; la vista general y el cierre sí. Cuotas facturadas, cuotas pagadas y progreso guardado son tres números distintos: la regla de producto sigue abierta.
- Evidencia: `__tests__/reproductions/creditCardInstallmentProgress.repro.ts:75` y `:82` (`test.failing`); caracterizaciones en `:35` y `:49`; caso ambiguo en `:63`; `docs/linea-base-fase0.md:76`.
- Archivos y pruebas: `src/modules/creditCards/useCases/manageCreditCards.ts:179-181` (filtro `pendingInstallments > 0`), `src/modules/creditCards/useCases/getCreditCardsOverview.ts`, `src/modules/creditCards/database/originalInstallmentRevisions.ts` («legacy, is not read»).
- Aplicable mientras: las dos aceptaciones sigan en `test.failing` y nadie escriba `paid_installments` fuera de la siembra.
- Última validación: 2026-11-28 en a40a33b.

## D2: editar una cuenta débito con saldo negativo lo pone a 0 sin movimiento
- Estado: confirmado
- Problema o decisión: `saveDebitCardFromForm` guarda `Math.max(0, input.currentBalance)`, así que renombrar una cuenta con saldo negativo cambia saldo y patrimonio sin ningún movimiento. Caso ambiguo aparte: el campo «Saldo actual» muestra el saldo redondeado a pesos y confirmarlo reescribe los centavos. No es defecto: un renombrado con saldo positivo conserva el `REAL` exacto. Si una cuenta débito puede quedar en negativo es una decisión de producto abierta.
- Evidencia: `__tests__/reproductions/debitAccountEdit.repro.tsx:85` (`test.failing`); caracterización en `:76`; redondeo en `:63`; renombrado positivo en `:52`; `docs/linea-base-fase0.md:79`.
- Archivos y pruebas: `src/modules/accounts/useCases/manageDebitCards.ts:84`.
- Aplicable mientras: exista el `Math.max(0, …)` y la aceptación siga en `test.failing`.
- Última validación: 2026-11-28 en a40a33b.

## D3: «Otros» (`category-other`) no existe en una instalación nueva ni tras el borrado financiero
- Estado: confirmado
- Problema o decisión: una base nueva (`applySchema` y migraciones) no tiene categorías, así que borrar una categoría personalizada falla con «No existe la categoria Otros para reasignar movimientos.» (las FK quedan íntegras). El borrado financiero total también elimina «Otros» y el fallo vuelve. Con «Otros» presente, la reasignación funciona.
- Evidencia: `__tests__/reproductions/firstInstallCategories.repro.ts:133`, `:138` y `:146` (`test.failing`); caracterizaciones en `:61`, `:91` y `:116`; caso correcto en `:103`; `docs/linea-base-fase0.md:78`.
- Archivos y pruebas: `src/modules/categories/useCases/manageCategories.ts:160-161`, `src/modules/settings/repositories/sqliteFinancialDataRepository.ts` (borra `subcategories` y `categories`).
- Aplicable mientras: ninguna migración o siembra garantice «Otros» y sigan las tres aceptaciones en `test.failing`.
- Última validación: 2026-11-28 en a40a33b.
