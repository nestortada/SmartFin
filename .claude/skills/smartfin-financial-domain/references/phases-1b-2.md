# Fases 1b y 2: decisiones del propietario vigentes en el código

Resumen revisado el 18 de diciembre de 2026 sobre `aff047ca`. Las decisiones completas, con sus alternativas y precisiones, están en `docs/fase-1b/PLAN.md` §2 y `docs/fase-2/PLAN.md` §2; si este resumen y el código no coinciden, prevalece el código.

## Tarjetas y cuotas (1b.1, 1b.1B, 1b.1C)

| Id | Regla | Dónde se comprueba |
|---|---|---|
| D-B | Una tarjeta se cierra cuando su deuda conciliada y su cupo usado son 0, aunque queden cuotas pendientes en el calendario; esas cuotas quedan como historial. Desde B3 (Fase 4, D-U12) la fila guardada del extracto ya no bloquea; bloquean un importe negativo o inexacto al centavo entre sus compras y pagos, y una suma que no se pueda calcular exacta. | `src/modules/creditCards/useCases/manageCreditCards.ts` (comentarios D-B y B3); `__tests__/creditCardClosurePhase1b.test.ts` y `creditCardClosureB3.test.tsx` |
| D-Z | Una compra a cuotas necesita al menos un centavo por cuota; si no, se rechaza antes de cualquier escritura (manual e IA). Los planes existentes no se reescriben. | `src/shared/utils/copAmountValidation.ts`; `src/modules/transactions/useCases/saveManualTransaction.ts`; `__tests__/amountValidationPhase1b.test.ts` |
| D4 → B | Un plan queda liquidado desde la primera fecha t ≥ compra en la que la deuda conciliada de la tarjeta (sin recorte en 0) es ≤ 0. Desde entonces no factura cuotas en los ciclos que empiezan después de t y se muestra completo, con marca «anticipado» si ocurrió antes del ciclo de su última cuota. Derivado, nunca guardado; si algún importe no es exacto al centavo, no se liquida nada. | `src/modules/creditCards/useCases/installmentSettlement.ts`; `getCreditCardsOverview.ts` (`settledInstallment`); `__tests__/installmentSettlementPhase1b.test.ts` |
| C-1 | El total pendiente de un extracto es `max(0, min(cargos − pagos del ciclo, deuda conciliada))` en centavos exactos. Fuera del contrato de dos decimales se conserva el total sin tope. Los extractos guardados o cerrados no se reescriben. | `creditCardStatementCharges.ts` (`capStatementTotalAtDebt`); `__tests__/statementCapBilledProgressPhase1b.test.ts` |
| C-2 | Un plan activo no liquidado muestra «k de N cuotas facturadas», con k las cuotas del calendario del motor cuyo ciclo cerró antes de hoy (fecha civil de Bogotá). Sin calendario, con el movimiento cancelado, con 1 cuota o con un estado distinto de `active`, se usa el progreso guardado. | `getCreditCardsOverview.ts` (`billedInstallment`); mismo archivo de pruebas |
| D7 | `paid_installments` no se lee para el progreso derivado ni ningún caso de uso lo avanza. Qué significa «cuota pagada» sigue sin decidir (caracterización «ambiguous» en `__tests__/reproductions/creditCardInstallmentProgress.repro.ts`). | Igual que C-2 |

## Importes (1b.2, 1b.2B)

| Id | Regla | Dónde se comprueba |
|---|---|---|
| P | Un pago parcial de tarjeta con centavos se rechaza («Los pagos parciales se hacen en pesos enteros»), sin redondeo. «Pagar deuda» (`fullDebt`) sigue aceptando centavos. | `registerCreditCardPayment`; `__tests__/amountValidationPhase1b2B.test.ts` |
| H3 | Un importe guardado fuera de contrato solo se conserva al editar si tampoco cambian la cuenta (ni la de destino en transferencias y pagos de tarjeta), el tipo ni la forma de pago. | `saveManualTransaction.ts`; mismas pruebas |
| H6 | Los importes de cuentas creadas por la IA siguen la validación de importes: saldo inicial exacto al centavo (puede ser 0 o negativo). | `executeAiCommandPlan.ts`; mismas pruebas |

## Cuentas débito (1b.3)

| Id | Regla | Dónde se comprueba |
|---|---|---|
| D-S | Editar una cuenta débito nunca cambia su saldo guardado; la pantalla lo muestra en solo lectura y un saldo distinto (también de la IA) se rechaza con cero escrituras. | `src/modules/accounts/useCases/manageDebitCards.ts` (`saveDebitCardFromForm`); `__tests__/accountFormsPhase1b3.test.tsx` |
| A1 | El alta nunca sobrescribe otra cuenta: banco y nombre iguales a los de una cuenta débito activa se rechazan; si solo coincide una cerrada, se crea otra fila con un ID libre (sufijo `-N`). | `__tests__/debitAccountDuplicatePhase1b3B.test.tsx` |
| E1 / E2 | Actualizar conserva el estado (nunca reactiva una cuenta cerrada); renombrar a una identidad que ya tiene otra cuenta activa se rechaza. | `__tests__/debitAccountUpdatePhase1b3C.test.tsx` |
| E3 | Las acciones de la IA sobre una cuenta débito solo apuntan a cuentas `bankAccount` o `savingsAccount` del usuario. | `src/modules/transactions/useCases/aiDebitAccountTarget.ts`; `__tests__/debitAccountTargetPhase1b3D.test.ts` |

## Cuentas y categorías base (Fase 2)

| Id | Regla | Dónde se comprueba |
|---|---|---|
| D-F1, D-F2 | `ensureBaseCategories` crea las 10 categorías base si la tabla está vacía; si no, solo «Otros» si falta, sin recrear las que el usuario borró ni sobrescribir nombre o color. Corre al abrir la app, tras el borrado financiero confirmado y dentro de `deleteCategory`. Sin migración. | `src/modules/categories/useCases/baseCategories.ts`; `__tests__/baseCategoriesPhase2.test.ts` |
| D-F3 | «Tarjeta por clasificar» (`UNCLASSIFIED_CREDIT_CARD_ACCOUNT_ID`) es una cuenta del sistema, identificada por ID con `isSystemAccount`, nunca por tipo. Solo recibe compras a crédito: se excluye de los selectores débito, de transferencias, gastos compartidos, suscripciones y del origen de pagos de tarjeta, y toda operación que movería su saldo, la cerraría o la editaría se rechaza con cero escrituras. Un movimiento heredado sobre ella solo admite cambios descriptivos y se puede borrar. Pendiente para la Fase 3: el planificador de IA todavía la ofrece y el saldo total de Movimientos todavía la incluye. | `src/modules/accounts/useCases/systemAccounts.ts`; `__tests__/unclassifiedCardGuardsPhase2.test.tsx` y `unclassifiedCardProtectionPhase2.test.tsx` |
| D-F4 | Si está cerrada, `ensureUnclassifiedCreditCardAccount` la reactiva (solo `status` y `updated_at`) cuando una compra a crédito la necesita, y solo con saldo guardado 0; con otro saldo, la compra se rechaza. Editar una compra cuya tarjeta real está cerrada se rechaza; nunca pasa sola a «Tarjeta por clasificar». | `src/modules/creditCards/useCases/creditCardTransactionRelations.ts` |
| D-F5 | `deleteCategory` asegura «Otros» y reasigna sin compartir transacción: pendiente registrado para la Fase 5. No lo presentes como corregido. | `src/modules/categories/useCases/manageCategories.ts` |
| D-F6 | Se retiraron `seedSmartFinDatabase` y `seedCreditCardDemoData`; un seed de arranque nuevo invalidaría la memoria F5 de `financial-reviewer`. | — |
| D-F7 | Las compras a crédito en «Tarjeta por clasificar» no suman a la deuda ni restan del patrimonio del dashboard, porque la cuenta es `bankAccount`. Registrado, no corregido: cambiarlo es un cambio financiero funcional. | Caracterización en `__tests__/unclassifiedCardGuardsPhase2.test.tsx` y `unclassifiedCardProtectionPhase2.test.tsx` |
