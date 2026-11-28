# Integridad antes de las migraciones r1: diagnóstico del intento 1 (Android)

## Resultado

El intento 1 se detuvo en la primera campaña, API 24 (`emulator-5554`, AVD `SmartFin_Guard_Synthetic_API24`),
`phaseint-healthy`, caso `A1-up-to-date`, con el error `SQLite state verification receipt timed out`. La base era nueva
y pequeña, así que no es un problema de rendimiento. Según la política de detención, no se reintentó ni se recompiló
nada durante la campaña, y ninguna aserción cambió. El intento 2 no pasó al siguiente dispositivo.

| Elemento | Valor |
|---|---|
| APK del intento 1 | `0eb99966650be89eb417fef114a327508c3ac0bf5ae76ecd93eeab31c3c9d518` (34.060.348 bytes) |
| Atestación | `276a3a984a58b888e40e6f099bb95cebf94c5b094508b80d43d0bd9d856fe362` |
| Workspace | `C:/sf-integrity-r1-20261122` (conservado) |
| Evidencia | `android/attempt1/api24/phaseint-healthy/` (`result.json`, logcat y entorno) |

## Causa raíz: defecto del arnés, no de producción

`scripts/integrity/r1/phaseIntegrityHarness.js` envolvía el `executeSql` de la conexión que el driver entrega a
producción para registrar la traza SQL. El envoltorio llamaba al método original con cuatro argumentos fijos
`(sql, values, success, error)`, aunque producción solo pasa `(sql, values)`, de modo que los dos últimos eran
`undefined`.

En el runtime de promesas, el driver (`react-native-sqlite-storage/sqlite.js`, `createPromiseRuntime`) añade sus propios
callbacks después de los argumentos que recibe: `originalFn.call(this, ...args, success, error)`. Con los dos
`undefined` explícitos, sus callbacks quedaron en las posiciones 5 y 6, fuera de la firma `executeSql(sql, values,
success, error)`. La promesa nunca se resolvió y el plazo de 10 s del recibo `state verification` venció.

La producción (`src/database/sqliteDatabase.ts`) no interviene. Sin el envoltorio del arnés, la misma llamada recibe los
callbacks en su posición, como demuestran todas las campañas anteriores.

## Corrección (intento 2)

`scripts/integrity/r1/attempt2/phaseIntegrityHarness.js` aplica dos cambios:
- reenvía exactamente los argumentos recibidos (`rawExecute(...args)`);
- en las sentencias dentro de una transacción, conserva intactos los argumentos y callbacks de producción, cuya semántica
  de error depende del runtime de promesas, y solo registra el texto.

La consecuencia es que no se mide la duración individual de cada sentencia de transacción. El tiempo de las migraciones
se toma de la promesa de la transacción completa.

El resto del arnés, el probe, la producción y las aserciones no cambian. El intento 2 tiene workspace
(`C:/sf-integrity-r1b-20261122`), APK, atestación y carpeta de evidencias (`android/attempt2/`) nuevos. Los archivos del
intento 1 se conservan sin modificar.
