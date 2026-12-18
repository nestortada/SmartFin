# Fase 2: cierre (cuentas y categorías base: «Otros» y «Tarjeta por clasificar»)

18 de diciembre de 2026, America/Bogota. Rama `fase-2`. La fase va de `cd4b1664` (= `origin/main` al empezar) a `c9ed296c`,
y el cierre (2.4) es solo documental, sin cambios de producto. Validación Android: no requerida (§4.6 de [PLAN.md](fase-2/PLAN.md)):
ninguna etapa cambió SQL, transacciones, esquema, migraciones ni código nativo (`android/` y `scripts/` sin cambios; en `src/database/`
solo se retiró `seedSmartFinDatabase`). Merge a `main`: pendiente de la autorización del propietario. El detalle de cada etapa, con sus cifras,
revisores y pendientes, está en [fase-2/PLAN.md](fase-2/PLAN.md) §8.

## 1. Estado inicial

- 2.0 (`cd4b1664`): 0 errores de TypeScript y de ESLint (9 advertencias), hooks 357/357; Jest 132 suites aprobadas y 7 omitidas,
  2252 pruebas aprobadas y 14 omitidas; reproducciones 5/5 suites y 14/14 pruebas. Esa línea base no valida el código de la fase.
- Defectos abiertos (§1 del plan): (1) una instalación nueva no tenía categorías ni «Otros»; (2) sin «Otros» no se podía borrar ninguna categoría;
  (3) el borrado financiero eliminaba «Otros»; (4) «Tarjeta por clasificar» se trataba como cuenta débito (aplazado de 1b, D-F); (5) seeds sin consumidores.

## 2. Qué cambió para el usuario

- **Categorías:** una instalación nueva, una actualización sin «Otros» y un borrado financiero dejan las 10 categorías base (o solo «Otros» si ya hay categorías).
  Nunca se sobrescribe ni se recrea una categoría del usuario. Borrar una categoría reasigna sus movimientos a «Otros», y «Otros» no se puede borrar.
- **«Tarjeta por clasificar»:** es una cuenta del sistema. No aparece en Cuentas débito, en el origen del pago de tarjeta ni en los selectores
  de gastos débito, ingresos, transferencias, gastos compartidos y suscripciones. Solo recibe compras a crédito sin tarjeta; todo lo que movería su saldo se rechaza sin escrituras.
  Si está cerrada con saldo 0, una compra la reactiva; con otro saldo, la compra se rechaza y sigue cerrada. Un alta débito con su banco y nombre ya no choca con ella.

## 3. Decisiones aplicadas

Todas están en §2 del plan con su fecha. **D-F1** (conjunto base de 10) y **D-F2** (`ensureBaseCategories` al abrir, tras el borrado confirmado y en `deleteCategory`), 2.1.
**D-F3** (cuenta del sistema, precisada el 2026-12-15) y **D-F4** (reactivar solo con saldo 0), 2.2, 2.2B y 2.2C. **D-F6** (seeds retirados; los mocks se quedan), 2.3.
**D-F5** y **D-F7** quedan registradas sin cambios de código (§6). Las etapas 2.2C y 2.3 constan en el tablero como pendientes de revisión del propietario.

## 4. Resultados de verificación

**Verificación final** (`3866855c`, el código de `c9ed296c` más la documentación; TZ America/Bogota; comandos de `/verificar` ejecutados por Claude uno a uno, 2026-12-18).
Desde el worktree, Jest y las reproducciones se ejecutaron con `--testPathIgnorePatterns '\\node_modules\\'`, porque la configuración ignora `.claude\worktrees`.

| Verificación | Resultado |
|---|---|
| `npm run typecheck` | Sin errores |
| `npm run lint` | 0 errores, 9 advertencias (las mismas que en 2.0) |
| `npm run skills:check` | Copias idénticas |
| Hooks (`node --test`, 4 suites) | 357/357 |
| `npm test -- --runInBand` | 135 suites aprobadas, 7 omitidas (142); 2308 pruebas aprobadas, 14 omitidas (2322); 0 fallidas; 682,0 s |
| `npm run test:reproductions -- --runInBand` | 4/4 suites, 6/6 pruebas |
| `git diff --check` | Limpio |

- **Reproducciones:** las 3 `test.failing` de `firstInstallCategories.repro.ts` se promovieron a `baseCategoriesPhase2.test.ts` (2.1), y las reproducciones de la 2.2, 2.2B y 2.2C
  a `unclassifiedCardProtectionPhase2.test.tsx` y `unclassifiedCardGuardsPhase2.test.tsx`. No queda ninguna `test.failing` de la Fase 2.
- **Revisores:** en 2.1, 2.2, 2.2B y 2.2C pasaron `financial-reviewer`, `test-reviewer` y `code-quality-reviewer`; en 2.3, `code-quality-reviewer` y `financial-reviewer`,
  y `security-privacy-reviewer` revisó la corrección de la memoria.
  Al final todos aprobaron, con condiciones cumplidas o pasadas a pendientes (§6). No quedan hallazgos críticos ni altos abiertos.
- **Prueba manual (§7):** la ejecutó Claude, a petición del propietario, en el **emulador** `SmartFin_Integrity_Synthetic_API35` (API 35), **no en un teléfono real**.
  Build de prueba `com.smartfin.prueba` (release, script de Gradle fuera del repositorio): de `c9ed296c` y, para los pasos 7 y 8, de `cd4b1664` con la de fase-2 instalada encima.
  Solo datos sintéticos; interacción por adb y lectura de la base en solo lectura.
  Resultado: **pasos 2, 3, 4, 5, 6, 7, 9 y 10 OK; 1 y 8 con observación.** Paso 1: sin aviso de respaldo en el primer arranque; «Deudas» e «Inversiones» se crean pero Categorías no las muestra.
  Paso 8: el rechazo con saldo distinto de 0 es correcto (cero escrituras, sigue cerrada), pero la pantalla muestra «Error guardando la transacción.» en vez del motivo.
  Paso 9: el primer intento (forzar cierre o HOME a tiempos fijos) no lo reprodujo: un `kill` cortó antes del COMMIT y dejó la app en `unknown` (§6, Fase 5).
  El reintento (`pm clear` y un vigilante que mata la app en cuanto se guarda el comprobante) lo dejó en `cleanupPending` con 0 categorías.
  Al reabrir: comprobante `completed`, «Último borrado confirmado. Limpieza Android completada.», las 10 categorías base, y borrar una categoría nueva reasignó su movimiento a «Otros».
  Evidencia fuera del repositorio: `C:\Users\nesto\Proyectos\evidencia-2-4-prueba-manual\` (`RESULTADOS.md`, capturas y lecturas de la base).

## 5. Validación Android

No requerida: no hay cambios de SQL, transacciones ni código nativo. La prueba manual en el emulador no es una campaña de equivalencia.

## 6. Riesgos y pendientes, por destino

**Fase 3 (IA):** (1) que la IA conserve el medio crédito al editar una compra heredada en «Tarjeta por clasificar» (hoy calcula «Débito» y se rechaza con un mensaje confuso);
(2) quitar esa cuenta de las opciones del planificador de IA (`aiCommandPlanner.ts`). Decisión del propietario, 2026-12-15. Siguen los de [cierre-fase1b.md](cierre-fase1b.md) §6.

**Fase 4 (UX):** (1) un rechazo de `saveManualTransaction` que no es de un tipo conocido se muestra como «Error guardando la transacción.» (`TransactionsScreen.tsx:753-758`, anterior a la fase; §7 paso 8);
(2) Categorías solo muestra Gastos e Ingresos, así que «Deudas» e «Inversiones» no se ven ni se pueden borrar desde la pantalla (`CategoriesScreen.tsx:162`; §7 paso 1).

**Fase 5 (restauración, respaldos, C3B y campaña Android):**
1. **D-F5:** `deleteCategoryAndReassign` ejecuta sus sentencias sin transacción explícita. Se corrige con la campaña Android de la Fase 5 (estado en §2: propuesta).
2. Un cierre del proceso entre la admisión nativa del borrado y su COMMIT deja la app en `unknown` («No repitas la eliminación; requiere verificar su comprobante»).
   Es el diseño a prueba de fallos de la 5E3 y no cambió en esta fase, pero no hay salida desde la app: en el emulador solo se resolvió con `pm clear`.
   Según el código, la admisión abierta también cierra la de respaldos y recordatorios (`SmartFinFinancialDeletion.kt`). Hay que decidir la salida.

**D-E (saldos fuera de contrato):** (1) si una instalación ya tiene «Tarjeta por clasificar» con saldo distinto de 0, no se corrige (D-F3 d); cerrada así, rechaza las compras sin tarjeta (§7 paso 8);
(2) una edición que solo cambia la descripción reconcilia y puede corregir en silencio una deuda guardada que no cuadre con los movimientos (2.2C, riesgo bajo, anterior a la fase).

**D-F7 (decisión pendiente):** las compras en «Tarjeta por clasificar» no suman a la deuda ni restan del patrimonio. Caracterizado en `unclassifiedCardGuardsPhase2.test.tsx`; cambia cifras de dinero y se decide en una fase posterior.

**Backlog técnico:**
1. Los repositorios mock y la versión síncrona de `getDashboardSummary` siguen (los usan pruebas y helpers de referencia; D-F6).
2. Carrera aceptada entre la lectura de `ensureBaseCategories` y el `INSERT OR REPLACE` de `saveCategories` (2.1); cerrarla exige SQL nuevo.
3. Vincular un movimiento heredado de «Tarjeta por clasificar» a un gasto compartido no se rechaza (no mueve saldos; 2.3).
4. Coberturas que faltan: borrado de un pago o transferencia heredados hacia la cuenta (2.2C); render de `TransactionsScreen` para sus valores por defecto y de `AppNavigator`
   para el arranque y la recuperación (los cubre solo la prueba manual, pasos 1, 4, 7, 9 y 10).

**1a.5, decisión A y backlog de la 1b:** sin cambios ([cierre-fase1b.md](cierre-fase1b.md) §6).

## 7. Siguiente etapa

La Fase 2 queda cerrada en `fase-2`, a la espera de la revisión del propietario y del merge a `main` (sin squash), que autoriza el propietario. La Fase 3 no se ha iniciado.
