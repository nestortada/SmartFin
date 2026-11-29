# C3A r6: inicialización del driver en el arnés Android (8 de noviembre de 2026)

Ciclo autorizado solo sobre el arnés sintético. **No cambian** producción, el resolvedor, Kotlin de producción, el driver
SQLite ni su parche `postinstall`. No se instaló ni se ejecutó nada en Android, no hubo commit ni push y no se avanzó a C3B.

## 1. Estado inicial de Git

| Elemento | Valor |
|---|---|
| Worktree | `claude/musing-nobel-e1fca2`, HEAD `fc0c114`, cambios sin commit (C3A r1–r5) |
| `main` | `c179e6e` (cambio externo del `pull` de las 12:22, solo `.claude/rules` y `CLAUDE.md`; no tocado) |
| Stash | `f49570ef` («Cambios antes de fusionar main»), conservado, no recuperado |
| Otros worktrees | `smartfin-contextual-rules-0e35e9` y `wfval-20261108` (este último apareció durante la sesión, `detached` en `c179e6e`). No se tocaron ni se atribuyen a C3A |
| Árbol LF r5 | `C:/sf-c3a-r5-src` (sin cambios) |
| Árbol LF r6 | `C:/sf-c3a-r6-src` = copia de `C:/sf-c3a-r5-src` + los archivos r6 (comprobado con `git status` y `diff -r`) |

## 2. Reproducción del fallo r5

`__tests__/phaseC3ADriverRuntimeR6.test.ts`, primer bloque, ejecuta el **JS real** de `react-native-sqlite-storage` 6.0.1
(`sqlite.js` + `lib/sqlite.core.js`, sin modificar) sobre un módulo nativo falso cuyas respuestas llegan por `setImmediate`.
Con la secuencia literal de r5 (apertura directa sin `enablePromise`):

1. `executeSql('CREATE TABLE …')` devuelve `undefined` (runtime de callbacks): el `await` no espera nada.
2. En Hermes la continuación del `await` queda detrás del `setImmediate` del driver que arranca la transacción; la prueba
   reproduce ese orden. El lote nativo no ha respondido: la transacción `CREATE` está **en curso**.
3. `close()` entra en la rama «transaction is in progress» de `lib/sqlite.core.js` y llama a su callback de error, que no
   se pasó: `TypeError` (en Hermes «undefined is not a function»), **línea 302**, el mismo punto del stack mapeado de r5 (§25 de r5).
4. La conexión `c3a-existing.db` queda abierta en el nativo: es el recurso que r5 dejó sin cerrar.

## 3. Causa comprobada

- La apertura directa está en el primer registro de `phasec3a-driver-open-existing`
  (`driver-reports-only-generic-open-failure`), que corre **antes** de cualquier apertura de producción en el proceso de la
  campaña (los registros previos, `isolation` y `runtime`, no abren la base).
- El modo promesa solo lo activa `openSmartFinDatabase` (`src/database/sqliteDatabase.ts`: `enablePromise(true)` una vez
  por proceso, bandera `promiseRuntimeEnabled`). El arnés r5 nunca lo activó: abrió en el runtime de callbacks.
- En ese runtime `executeSql`/`close` no devuelven promesa; la secuencia `await … executeSql` + `await … close()` mezcla
  ambos contratos y llega a `close()` con la transacción en curso y sin callback de error.

**Hallazgo adicional (no es otra causa del fallo, pero condiciona la corrección).** `enablePromise(true)` del driver es un
conmutador global de prototipos: `createPromiseRuntime` envuelve las funciones *actuales*, así que una segunda llamada las
envuelve dos veces, y `enablePromise(false)` restaura las originales. Si el arnés solo añadiera `enablePromise(true)`, el
`enablePromise(true)` posterior de producción en los registros 2 y 3 (`d.seed()`) dejaría el driver **doblemente envuelto**:
una configuración distinta de la de producción justo en la ruta D-5 que se valida. La prueba de control lo demuestra (el
`executeSql` original recibe 6 argumentos en vez de 4). Por eso la corrección activa el modo promesa antes de abrir y
devuelve el runtime de callbacks al terminar su sección, de modo que producción lo envuelve exactamente una vez.

**Segundo hallazgo durante la preparación (corregido antes de compilar).** El `metro.config.js` del workspace sintético solo
mapea el nombre exacto `react-native-sqlite-storage` a `vendor/sqlite/sqlite.js`. Un `require` de un subarchivo del driver
(`react-native-sqlite-storage/lib/sqlite.core.js`) cargaría otra copia del núcleo desde `node_modules`, ajena al driver de
producción, y la detección del runtime habría fallado en el dispositivo (en Jest ambas rutas son el mismo módulo, por eso
no se veía). La versión final lee el runtime solo a través del objeto driver que recibe; una prueba estática lo exige y otra
demuestra que una segunda copia del driver no altera la detección.

**Característica del driver observada (sin corregir, fuera de alcance).** Un error nativo de `close()` llega a JS como
rechazo con valor `undefined`: `CallbackContext.error(String)` invoca el callback con un argumento y `close()` de
`lib/sqlite.core.js` reenvía el segundo (`myerror(t, e) → error(e)`). El rechazo no se pierde (el registro falla), pero sin
mensaje.

## 4. Corrección (diff exacto)

- Nuevo `scripts/c3a/phaseC3ADriverRuntime.js` (`diff/runtime-new.diff`): `createDriverRuntime(driver)` con
  `withPromiseRuntime(section)`, `open()`, `mode()`, `openConnections()` y `events`. Usa el `enablePromise` real del driver
  instalado; no importa nada; no captura errores (su único `.catch` reenvía al mismo `reject`).
- `scripts/c3a/phaseC3AHarness.js` (`diff/harness-r5-to-r6.diff`):
  - se elimina el `import {openDatabase}` directo; se importa `createDriverRuntime`;
  - `driverRuntime` se crea al cargar el módulo, sobre el mismo objeto `sqliteDriver` (el interceptor D-5 sigue en la ruta);
  - el registro 1 se ejecuta dentro de `driverRuntime.withPromiseRuntime(async open => { … })` con **todas sus aserciones
    sin cambiar de texto** (solo sangría) y añade comprobaciones: inicialización antes de la primera apertura, orden de
    llamadas, runtime devuelto y ninguna conexión `c3a-*` abierta en el driver;
  - registro 2: `const other = await driverRuntime.open('c3a-other.db');` (tras `d.seed()`, con el runtime de producción;
    `open()` rechaza cualquier otro runtime). El registro 3 no cambia.

## 5. Prueba de inicialización

`__tests__/phaseC3ADriverRuntimeR6.test.ts` (12 pruebas). El registro 1 se evalúa **desde el código fuente del arnés** sobre el
driver real. Secuencia exigida (registro ordenado de llamadas):

`arrange:reset → enablePromise(true) → native.open:c3a-missing.db → native.open:c3a-existing.db → native.batch → respuesta →
native.close → native.open:c3a-existing.db → native.batch → respuesta → native.close → enablePromise(false) → arrange:reset`

Mutaciones (`node/mutations.txt`), todas detectadas:

| Mutación | Resultado |
|---|---|
| M1: registro 1 sin `withPromiseRuntime` (apertura en callbacks) | 7 de 12 fallan |
| M2: módulo sin `enablePromise(true)` | 5 de 12 fallan |
| M3: módulo sin devolver el runtime (`enablePromise(false)`) | 5 de 12 fallan |
| M4: inicialización desplazada después de la primera apertura | 5 de 12 fallan |

La prueba es JS sobre Node: **no sustituye** la ejecución real en Kotlin/Android de la campaña.

## 6. Cierre y liberación de recursos

- `close()` por la API de promesas; el `await` termina tras la respuesta nativa (`native.close` después de
  `native.batch-answered`).
- Sin transacciones pendientes: en el runtime de promesas `executeSql` resuelve tras el éxito de la sentencia y
  `finish()` libera `txLock` en la misma devolución nativa.
- Al final: `SQLitePlugin.prototype.openDBs` vacío, ningún archivo abierto en el nativo falso, ningún lote retenido.
- Error de cierre: llega al registro (rechazo `undefined`, §3) y el runtime se devuelve igualmente.
- Rechazo esperado: `Could not open database`, `code 0`, sin crear `c3a-missing.db`.

## 7. Producción y driver

- `originalHashes` de la atestación r6 = r5 (391 fuentes, idéntico byte a byte); `productionTreeSha256` sin cambio.
- Workspace r6: árbol completo idéntico al de r5 salvo `phaseC3AHarness.js` y `phaseC3ADriverRuntime.js` (comprobación de
  todo el árbol, no solo de los archivos atestados).
- Driver: `vendor/sqlite` (`package.json`, `sqlite.js`, `lib/sqlite.core.js`) y `SQLitePlugin.java` parcheado iguales a la
  tabla de fidelidad; `driverFidelity` de la atestación igual a r5.

## 8. Verificaciones Node

Ejecutadas en el árbol LF `C:/sf-c3a-r6-src`, como en r2–r5. En el worktree, el checkout de Git convierte a CRLF las
referencias históricas y 5 pruebas de 1a.4B fallan por hash. Esa es una propiedad conocida del entorno y no un fallo de r6:
no se tocaron esas referencias.

| Verificación | Resultado | Evidencia |
|---|---|---|
| Prueba nueva del arnés | 12/12 | `node/jest-full.txt` |
| Arnés r5 (estático D-5), resolvedor C3A (r1, r2), D-5, fidelidad del simulador, aperturas estáticas, adopción r4, diagnóstico r3, parche open-existing | aprobadas | `node/jest-full.txt` |
| C2 (`restoreValidationC2`), C1 (`restoreProtocolPocC1`), auditoría C (`backupRestoreAuditPhaseC`) | aprobadas | `node/jest-full.txt` |
| Regresiones financieras 1a.4B (equivalencia Android, aislamiento, clasificación de errores r5, diagnóstico r2, pago extraordinario) | aprobadas | `node/jest-full.txt` |
| **Jest completo** | **107 suites, 1736 aprobadas, 14 omitidas, 0 fallos** | `node/jest-full.txt` |
| Reproducciones | 6 suites, 29/29 | `node/reproductions.txt` |
| TypeScript | exit 0 | `node/tsc.txt` |
| ESLint | 0 errores, 5 advertencias, las mismas de r5 (`phase5e3`, `phase6a`, `phase6b`) | `node/lint.txt` |
| `git diff --check` | sin errores (seguidos y archivos r6) | `node/diff-check.txt` |
| Mutaciones | 4/4 detectadas | `node/mutations.txt` |

Omitidas: las mismas 7 suites y 14 pruebas que en r5 (pruebas de volumen y `test.failing` fuera de la suite normal). No hubo
fallos intermitentes. `node/jest-full-preliminary-stopped.txt` es una ejecución completa que detuve a mitad porque usaba una
versión anterior de la prueba r6; no cuenta como evidencia de resultado. No se regeneró ningún oráculo.

## 9. Guards, oráculos, migraciones y evidencias anteriores

- Inventario r6 (`authorization/inputs.sha256.json`, capturado sobre `C:/sf-c3a-r6-src`) frente al inventario C3A r5:
  - cambia solo `scripts/c3a/phaseC3AHarness.js`;
  - se añaden la prueba, el módulo de runtime y las 6 herramientas r6;
  - producción, guards, oráculos, migraciones y evidencias: sin cambios.
- `verify` tras la compilación (`authorization/integrity-after.json`): todo sin cambios.
- `git-integrity.json`:
  - ningún archivo de r1–r5 se escribió durante r6;
  - los seis logs con finales de línea cambiados conservan los hashes registrados en r5;
  - no se tocó ningún documento de fase anterior;
  - HEAD `fc0c114`, `main` `c179e6e` y stash `f49570ef` sin cambios.
- No se modificaron hooks, guards, `main` ni otros worktrees.

## 10. Workspace, compilación y APK r6

| Elemento | Valor |
|---|---|
| Workspace | `C:/sf-c3a-r6-20261108` (desde el workspace r5 verificado; `node_modules` por junction) |
| Paquete | `com.smartfin.snapshot5b2.tests` (release, no depurable, minSdk 24, targetSdk 36) |
| Compilación | `gradlew.bat --offline --no-daemon --max-workers=2 assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64`: **BUILD SUCCESSFUL en 8 m 24 s**. Las 21 advertencias Kotlin son las mismas de r5 (ninguna en archivos de producción) |
| **APK SHA-256** | **`eb2f02d1bbdc31bf5d46c6ae773c903950877aa8f2518571cec6277c8a043712`**, 33 935 048 bytes |
| **Atestación** | **`96ffbe916294fc276c9182f479540ae7960d4e7e5d24cc75cf4efac3cb8ceda4`**, embebida byte a byte en el APK |
| Hermes | bytecode `c61fbc03`; el bundle contiene las cadenas D-5 y las nuevas del runtime r6 |
| Kotlin y driver compilado | `classes.dex` y `classes2.dex` **idénticos a r5** (`authorization/apk-r5-r6-entries.json`) |
| Otras diferencias del APK | El bundle y la atestación. Además, 4 `.so` del codegen C++ de React Native con el mismo tamaño, idénticos salvo los 20 bytes del GNU build-id (`authorization/native-libs-r5-r6.json`) |
| Rechazos | `apk-identity-c3a-r6.cjs` rechaza el APK `248ab0bf…` y la atestación `f58996c9…` de r5 |

Inventario de archivos de la atestación:
- 396 archivos atestados en el workspace: los 395 de r5 más `phaseC3ADriverRuntime.js`, con `phaseC3AHarness.js` cambiado;
- 391 fuentes de producción del checkout, iguales a r5.

## 11. Runners preparados (no ejecutados)

Herramientas derivadas de las r5 fijadas por sustitución exacta (`prepare` escrito a mano). Desde `C:/sf-c3a-r6-src`:

- `run-all-c3a-r6.ps1 -Serial emulator-5554 -Api 24`:
  - las 28 campañas C3A desde el principio, con `phasec3a-driver-open-existing` en el lugar 22 y D-2 (`phasec3a-stale`);
  - captura, `init-interrupted`/`init-resume`, `restart-stage`/`restart-verify`;
  - después, las 32 regresiones financieras sin cambios.
  
  Se detiene al primer error, así que las regresiones solo se ejecutan si aprueba C3A.
- `run-all-c3a-r6.ps1 -Serial AXCC6R3919012932 -Api 35`: la misma cobertura y el mismo APK, solo tras aprobar API 24
  por completo.
- `run-android-c3a-r6.ps1` comprueba, antes de instalar:
  - el serial, la API y la identidad del AVD o del HONOR;
  - el hash del APK y de la atestación frente a `authorization/apk-identity.json`;
  - la ruta exacta de la evidencia en `docs/validacion-resolvedor-c3a-r6/android/api<N>/`, sin sobrescribir.
- El reinicio completo del dispositivo (`phasec3a-reboot-verify`) sigue siendo manual y fuera de `run-all`.

## 12. Riesgos pendientes

- La corrección se probó en Node sobre el JS real del driver, **no en Kotlin/Hermes**. El orden real de Hermes y la ruta
  nativa solo se confirman al ejecutar la campaña en API 24 y API 35.
- La detección del runtime depende de que el módulo del arnés cargue antes de cualquier apertura de producción. Se cumple
  porque producción solo activa el modo promesa dentro de `openSmartFinDatabase`, y el registro `runtime` lo deja en la
  evidencia (`driverRuntime`, `runtimeAfter`).
- Un error nativo de `close()` llega sin mensaje (rechazo `undefined`), una característica del driver no corregida (§3).
- Siguen abiertos, sin cambios desde r5:
  - reutilización de inodos;
  - sustitución en el sitio de una base SQLite válida;
  - D-3 (`st_dev`);
  - identidad persistente del conjunto de datos;
  - vínculo residual tras ciertos fallos de inicialización (L-3);
  - instalación nueva con `recoveryRequired=true` (L-4);
  - divergencia T1 del simulador.
- `C:/sf-c3a-r5-lf` (intento abandonado) sigue pendiente de que lo borres tú.

## 13. Veredicto de preparación

C3A r6 queda **preparada para Android**:
- la inicialización del driver en el arnés reproduce la de producción, sin doble envoltura;
- `close()` usa el contrato de promesas y la sonda no deja conexiones, transacciones ni lotes abiertos;
- las aserciones D-5 no cambian;
- producción y driver son idénticos a r5 (fuentes y DEX);
- las pruebas Node aprueban, Kotlin compila y el APK nuevo está atestado;
- guards, migraciones y oráculos están intactos.

C3A r6 **no está validada en Android**: no se instaló ni se ejecutó nada. C3B no se considera resuelta.

## 14. Ejecución Android r6, intento 1 (9 de noviembre de 2026): detenida en `phasec3a-driver-open-existing`, registro 3

### 14.1 Comprobaciones previas (solo lectura)

`android-run/preflight.json`: todo correcto (`allOk: true`).

- **Identidad:**
  - APK `eb2f02d1…` de 33.935.048 bytes, con la atestación `96ffbe91…` embebida y la copia en `assets` idénticas;
  - paquete `com.smartfin.snapshot5b2.tests`, release, no depurable, minSdk 24.
- **Sin deriva:** 396 archivos del workspace, 391 fuentes y 4 fuentes del arnés.
- **Igual que r5:** producción y driver (tabla de fidelidad), y DEX idénticos a r5.
- **Hermes:** contiene las 6 cadenas del runtime r6.
- **Driver compartido:** el mapa de fuentes del bundle incluye **una sola** `sqlite.core.js` y una sola `sqlite.js`, ambas de `vendor/sqlite`.
- **Runners:** con los bytes fijados de r6, sin rutas r5 en el código.
- **Inventario:** 2.065 entradas, sin cambios (verificado sin reescribir `integrity-after.json`).
- **Git:** guards del worktree sin modificar; HEAD `fc0c114`, `main` `c179e6e` y stash `f49570ef` sin cambios. El checkout
  principal tiene 22 cambios sin commit con fecha del 7 de noviembre, anteriores a r5 y r6; no se tocaron.
- **Sin ejecuciones activas:** ningún runner, Jest ni campaña.

**Comprobación especial: el borrado bloqueado.**

- **Qué protección actuó.** Fue la comprobación de seguridad integrada de Claude Code contra `rm` sobre una expansión de
  variable de shell: `rm -f $D/*.diff`. No fue un hook ni un guard del proyecto.
- **Qué se sobrescribió.** Solo `docs/validacion-resolvedor-c3a-r6/diff/harness-r5-to-r6.diff` y `runtime-new.diff`, dos
  evidencias provisionales creadas en este mismo ciclo r6.
- **Si estaba permitido.** Sí: los archivos estaban dentro del worktree, sin seguimiento en Git, fuera de la atestación y de
  los directorios protegidos. La escritura con `>` no está sujeta a esa comprobación.
- **Integridad.** Su contenido actual es igual, byte a byte, al diff regenerado desde los workspaces. No se alteró ningún
  archivo protegido. La atestación conserva su hash.

### 14.2 API 24 (`emulator-5554`, `SmartFin_Guard_Synthetic_API24`, arranque nuevo con `-no-snapshot-save`)

`run-all-c3a-r6.ps1 -Serial emulator-5554 -Api 24` ([log](validacion-resolvedor-c3a-r6/android-run/android-api24.log)), de
02:00:10Z a 02:04:33Z. **Aprobadas 21 de 28 campañas C3A**:

| Campaña | Resultado |
|---|---|
| `phasec3a-native` | 9/9 registros. Matrices 113/113: `resolverMatrix` 65, `confirmationMatrix` 4, `verifyOpenedMatrix` 6, `classificationMatrix` 14, `identityMatrix` 9, `concurrencyMatrix` 2, `nativeOpenersMatrix` 13 |
| `phasec3a-js-fresh` | ✓ |
| Pares `adopt`, `adopt-wal`, `same-process` (6 campañas) | ✓, veredicto del host `approved: true` en los tres |
| `phasec3a-refused-*` (13) | ✓ |
| **`phasec3a-driver-open-existing`** | **✗ en el registro 3 (§14.3)** |
| `stale` (D-2), `capture`, `init-interrupted`/`-resume`, `restart-stage`/`-verify` y las 32 regresiones | No ejecutadas |

**Corrección r6 confirmada con Hermes y el driver real** (registro 1, `driver-reports-only-generic-open-failure`, ✓):

- `driverRuntime = [enablePromise(true), open:c3a-missing.db, open:c3a-existing.db, open:c3a-existing.db, enablePromise(false)]`;
  `runtimeAfter: callback`.
- El rechazo genérico real es `Could not open database`, `code 0`; el mensaje nativo
  (`SmartFin: registered database missing; not created`) solo aparece en logcat. No se creó ningún archivo.
- `close()` se completó y no quedaron conexiones `c3a-*` en el driver.
- Después, la siembra de producción del registro 2 (`openSmartFinDatabase`, con su propio `enablePromise(true)`) funcionó.
  Esta es la prueba en dispositivo de que el runtime se devolvió sin doble envoltura.

**D-5, pérdida entre resolución y apertura** (registro 2, ✓, con Kotlin y el driver reales):

- `DATABASE_LOST` tipado, en 13 ms;
- base no recreada; vínculo nativo y registro de tentativas liberados (`jsBinding` nulo, `pendingOpenAttempts` 0);
- metadatos intactos;
- segunda tentativa `DATABASE_LOST` en 4 ms, sin volver a llegar al driver;
- conexión concurrente `c3a-other.db` intacta.

### 14.3 Fallo: defecto del arnés (el registro 3 contradice una garantía de producción)

- **Registro.** `registered-database-corrupted-between-resolution-and-open-is-not-lost`. Error sin tipo
  `SQLite connection belongs to an obsolete database generation`, lanzado durante `d.seed()`, antes de armar la carrera.
- **Pila Hermes** traducida con el mapa del build release:
  - `managedSQLite.ts:52` (`validate`);
  - `managedSQLite.ts:185` (`borrowSQLiteDatabase`);
  - `sqliteDatabase.ts:135` (préstamo de inicialización dentro de `openSmartFinDatabase`).
- **Mecanismo:**
  1. El registro 2 sembró y **activó** una generación G2 en este proceso (`current = G2` en `databaseLocation.ts`).
  2. El registro 3 ejecuta `arrange('reset')`, que borra metadatos y archivos nativos, y vuelve a sembrar en el **mismo
     proceso**.
  3. Kotlin resuelve una instalación nueva con otra generación G3.
  4. JS rechaza G3 porque `isDatabaseBindingCurrent` solo acepta la generación activa del proceso.
- **Es la garantía «rechazo de cambio de generación en el mismo proceso».** La campaña `phasec3a-js-adopt-same-process`
  exige exactamente ese mensaje y **aprobó** en esta misma ejecución. Producción hace lo diseñado.
- **Origen del defecto.** Los registros 2 y 3 se añadieron en r5 y el 3 nunca se había ejecutado en un dispositivo: r5 se
  detuvo en el registro 1. Las pruebas Node no recorren la secuencia real de registros del arnés en un solo proceso.
- **Clasificación:** defecto del arnés. No es un defecto de producción, del driver ni del entorno.
- **Observación para C3B (no es un fallo de garantía).** En este escenario el rechazo llega **después** de que el driver
  abre, y en instalación nueva crea, el archivo de G3. No se ejecutaron esquema ni migraciones: `validate` actúa antes de
  `verifyOpenedDatabase` y `applySchema`. La conexión se descartó y la apertura quedó con el bloqueo de reinicio
  (`openingFailure`). `assertResolutionUsable` solo mira generaciones invalidadas, no la diferencia con `current`. Fuera de
  las pruebas no hay forma conocida de llegar ahí sin reiniciar el proceso (borrar los datos mata el proceso), pero conviene
  revisarlo en C3B.

**Propuesta (no aplicada; requiere autorización y un ciclo r7 solo de arnés, con atestación y APK nuevos).** Ejecutar el
caso de corrupción en su **propio proceso**:
- moverlo a una campaña nueva, `phasec3a-driver-open-corrupt`, añadida a `PHASE_C3A_CAMPAIGNS`, a la lista del runner y a
  `run-all` justo después de `phasec3a-driver-open-existing`;
- mantener sin cambios todas sus aserciones (`DATABASE_INVALID`, nunca `DATABASE_LOST`, bytes y archivo físico conservados,
  estado nativo liberado, metadatos intactos);
- añadir una prueba estática que impida a una campaña sembrar dos generaciones en el mismo proceso.

C3A pasaría a tener 29 campañas. No hay cambios de producción.

### 14.4 Estado final

- Emulador apagado. El HONOR **no recibió ninguna orden** (no se pasó a API 35).
- `com.smartfin` no está instalado en el emulador; `production-package-unchanged.json` vale `true` en todas las campañas.
- Inventario sin cambios; atestación y APK con sus hashes; ningún archivo de r1–r5 escrito durante la ejecución.
- Sin commit ni push.
