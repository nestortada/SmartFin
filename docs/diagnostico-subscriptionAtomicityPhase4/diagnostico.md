# Diagnóstico A: desbordamiento de pila en `subscriptionAtomicityPhase4` (2026-11-16)

Solo es una investigación: no se modificó el helper ni ningún test. El prototipo se aplicó únicamente en el árbol temporal `C:/sf-jestfix3-20261116`. La evidencia está en `evidencia/`.

## 1. Causa confirmada

Falla el caso «maintenance requests share one run…» con `RangeError: Maximum call stack size exceeded`. La causa es una recursión síncrona de unos 5 marcos de pila por sentencia:

1. `runSQLiteTransaction` (`src/database/atomicSQLite.ts`, líneas 129–152) avanza el programa desde el callback de éxito de cada sentencia: `advance` → `transaction.executeSql(sql, values, cb)` → `cb` → `advance`.
2. El proxy de `managedSQLite` (`src/database/managedSQLite.ts`, líneas 100–117) reenvía la llamada y envuelve el callback.
3. El helper de pruebas `realSQLite` (`__tests__/helpers/realSQLite.ts`, líneas 167–181) ejecuta la sentencia e invoca el callback **dentro de la misma llamada**: `const result = query(sql, values); callback?.(tx, result);`. Cada sentencia anida la siguiente.

La profundidad depende del tamaño del lote. `synchronizeSubscriptionState` genera hasta `remaining = 500` ocurrencias por lote (`subscriptionLifecycle.ts`, línea 513), con unas 3 sentencias cada una. Las transacciones medidas del mantenimiento tienen 1.510, 1.511 y 928 sentencias, es decir, unos 7.500 marcos encadenados (`A3-txsizes-full.txt`).

El driver real (`react-native-sqlite-storage`, `SQLitePluginTransaction.run`) no hace esto. Encola las sentencias, ejecuta el lote en nativo, invoca los callbacks después, en orden y de forma asíncrona, y envía lo encolado por los callbacks en el lote siguiente. Su pila no crece por sentencia.

**Conclusión:** no es un problema de producción, sino una infidelidad del helper de pruebas.

## 2. Evidencia reproducible (árbol LF limpio `C:/sf-jestfix2-20261116`)

| Experimento | Resultado |
|---|---|
| Jest completo, serie, caché caliente (3 ejecuciones) | 2 fallos (`Y`, `Y2`) y 1 aprobado |
| Suite aislada (5 ejecuciones) | 5 aprobadas |
| Suite aislada con `node --stack-size` | 984 y 900 KB aprueban; 800, 700 y 600 KB fallan (`Z-atomicity4-stack-*`) |
| **Solo ese caso (`-t "maintenance requests share"`), pila por defecto** | **3 de 3 fallan** y el proceso de Node termina con una excepción no capturada (`A2-*`) |

Ejecutado solo, el caso no tiene los 10 casos previos que calientan el JIT. Los marcos sin optimizar son más grandes y la misma recursión agota la pila de forma determinista. En ejecuciones largas el resultado depende del estado del JIT, y por eso es intermitente.

## 3. Archivos afectados

- La corrección afecta solo a `__tests__/helpers/realSQLite.ts`, en la función `transaction`.
- No hace falta tocar producción: `atomicSQLite.ts` y `managedSQLite.ts` ya son correctos con el driver real.

## 4. Propuesta de corrección mínima

Diff probado (`evidencia/prototype-realSQLite.diff`):

```diff
     transaction: async (operation: (tx: object) => void) => {
       let active = false;
+      // Statements run at call time (same order; failures still reach the caller), but success callbacks are queued and
+      // drained iteratively: chained programs must not grow the JS stack per statement (the driver never re-enters).
+      const pending: Array<() => void> = [];
       const tx = {
         executeSql: (...) => {
           const result = query(sql, values);
-          callback?.(tx, result);
+          if (callback) pending.push(() => callback(tx, result));
         },
       };
       try {
         run('BEGIN;', ...);
         operation(tx);
+        for (let index = 0; index < pending.length; index += 1) pending[index]!();
         run('COMMIT;', ...);
```

**Qué se conserva:**
- Cada sentencia se ejecuta en el momento de la llamada y en el mismo orden.
- Los fallos de SQL e inyectados siguen llegando como excepción a quien llama, es decir, al `try` de `advance`.
- Los callbacks se ejecutan antes de COMMIT, dentro de la transacción y sin `await`.
- Un callback que lanza un error sigue provocando ROLLBACK y el rechazo de la transacción.
- El manejador de `managedSQLite` sigue activo, porque su indicador se apaga al resolverse la transacción.

**Alternativas descartadas:**
- **Aumentar la pila, o `--stack-size`:** prohibido y solo oculta el problema.
- **Cola fiel al driver, con ejecución diferida de las sentencias:** cambia el lugar donde se lanzan los fallos de SQL. `financialAtomicityInfrastructure` exige que la sentencia de aborto aparezca tras un fallo inyectado, y esta opción la eliminaría.
- **Un `await` por sentencia:** viola la regla de no esperar dentro de una transacción y cambia la semántica de las barreras.
- **Reducir `remaining = 500`:** es producción y no corrige la causa.

## 5. Riesgos

- **Orden con varios `executeSql` encolados desde una misma operación.** Las sentencias siguen ejecutándose en el orden de llamada, pero los callbacks pasan de anidados (en profundidad) a FIFO. FIFO es el orden del driver real. En `src/` el único llamador es `runSQLiteTransaction`, con una sola sentencia en vuelo, así que su secuencia no cambia.
- **Traza en caso de fallo.** La sentencia de aborto, que el helper actual repetía una vez por nivel de anidamiento (4 a 6 veces en la sonda), se ejecuta una sola vez. El error final y el rollback íntegro son idénticos (`E1-abort-*`). Ninguna prueba cuenta abortos: solo exigen que haya al menos uno.
- **Memoria:** el array `pending` crece hasta el número de sentencias de la transacción (unas 1.500 clausuras); es despreciable.
- **Cobertura del helper:** lo usan 61 suites y la corrección afecta a todas las que usan `transaction`. Por eso debe validarse con Jest completo.

## 6. Pruebas realizadas con el prototipo

- **Solo ese caso (`-t`):** aprueba con la pila por defecto y también con 400 y 200 KB (`B1-*`). Antes fallaba ya con 800 KB.
- **Secuencia de la traza del mantenimiento:** se normalizó (SQL, resultado, indicador de ejecución y número de parámetros) en 3.961 entradas. Es idéntica entre dos ejecuciones del helper original y dos del prototipo (`C2-*`). Los valores difieren también entre dos ejecuciones del original, por un identificador aleatorio de la suscripción.
- **Jest completo:** 5 ejecuciones (`D1`–`D5`: serie fría, paralelo frío y 3 en serie con caché caliente). En las 5: 116 suites aprobadas, 7 omitidas y 0 fallidas; 1.929 pruebas aprobadas, 14 omitidas y 0 fallidas. El caso tardó entre 682 y 2.966 ms.

**Pruebas necesarias al implementar:**
- una regresión en `__tests__/` que ejecute un programa de unas 3.000 sentencias por `runSQLiteTransaction` sobre `realSQLite` y apruebe sin depender del tamaño de la pila;
- las suites de atomicidad (`financialAtomicityInfrastructure`, `sharedSQLiteCoordination`, `subscriptionAtomicityPhase4`, `subscriptionMaintenanceComparison` y `creditCardAssociationScaling`);
- Jest completo en serie fría, en paralelo frío y al menos 3 veces en serie con caché caliente;
- la revisión de `test-reviewer` y `code-quality-reviewer`.

## 7. Criterios de aceptación

- Ejecutar solo ese caso con `-t` aprueba de forma determinista con la pila por defecto.
- Jest completo aprueba en el árbol LF en frío y al menos 3 veces seguidas en caliente.
- No cambian aserciones, timeouts, el tamaño de la pila ni producción.
- La secuencia normalizada de la traza del mantenimiento es idéntica a la del helper original.

## 8. Recomendación técnica

Aplicar el diff propuesto en el helper, que son 4 líneas, y añadir la prueba de regresión. Es el cambio mínimo que elimina la causa sin tocar producción y acerca el helper al driver real.

## 9. Implementación (2026-11-17, autorizada; sin commit)

- `__tests__/helpers/realSQLite.ts` (M). En `transaction`, la sentencia se sigue ejecutando en la llamada, pero el callback de éxito se encola en `pending` y se drena por índice, en orden FIFO, antes de COMMIT. Un indicador `settled`, que se activa en `finally`, hace que una llamada tardía con un manejador escapado lance `finalized` en vez de ejecutarse fuera de la transacción y dejar su callback sin invocar. El comentario declara como decisiones del helper, y no del driver, la ejecución inmediata y que un callback que lanza haga fallar la transacción. No se tocan producción, `atomicSQLite.ts` ni el driver.
- `__tests__/realSQLiteTransactionQueue.test.ts` (A), 14 pruebas:
  - 3.000 sentencias con la misma profundidad de pila en el paso 2 y en el 3.000;
  - programa vacío y de una sola sentencia;
  - resultado propio de cada paso;
  - error de dominio en la sentencia 1.500;
  - fallo inyectado antes y después de la escritura 1.000;
  - rollback financiero íntegro;
  - callbacks FIFO, cada uno una sola vez, incluido el encolado desde un callback;
  - callback que lanza;
  - `operation` que lanza después de encolar;
  - fallo de COMMIT antes y después de su ejecución;
  - cola vacía;
  - manejador escapado.
- **La misma prueba contra el helper original falla 6 de 11 casos** (antes de añadir los 3 últimos): desbordamiento con 3.000 sentencias, abortos repetidos 1.500 y 999 veces, orden en profundidad y manejador escapado.
- **Caso original solo (`-t`), en el worktree:** aprueba 3 de 3 con la pila por defecto y también con `--stack-size` de 400 y 200 KB. La prueba de 3.000 sentencias aprueba con 200 KB.
- **Validación integral** en un checkout LF limpio extraído por git (`C:/sf-final-20261116/clone-lf`) y en uno CRLF con la política nueva (`clone-crlf`):
  - 17 suites dirigidas: 291/291;
  - caso original solo: 3/3;
  - reproducciones: 29/29;
  - Jest completo (serie fría, paralelo frío, 3 en serie con caché caliente, paralelo frío CRLF y serie fría CRLF): las 7 ejecuciones con 124 suites (117 aprobadas, 7 omitidas, 0 fallidas) y 1.957 pruebas (1.943 aprobadas, 14 omitidas, 0 fallidas).
  - Frente al laboratorio, la única diferencia es la suite nueva (+1 suite y +14 pruebas). Las omitidas son las mismas 7 suites y las mismas 14 pruebas, y ninguna suite cambia su número de pruebas aprobadas (`coverage-compare.cjs`).
- **Revisiones:** `test-reviewer` APROBADO y `code-quality-reviewer` APROBADO, ambos sobre la versión final.
- **Riesgo residual distinto del desbordamiento:** en paralelo con caché fría el caso tarda entre 2,4 y 4,5 s por contención de CPU, frente al límite de 5 s. Ya ocurría antes de esta corrección (3,9–4,3 s con el helper original).
