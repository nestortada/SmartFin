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
