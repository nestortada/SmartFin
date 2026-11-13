# SmartFin C3A r5: error tipado de D-5 y liberación segura de aperturas fallidas

Fecha: 8 de noviembre de 2026. Alcance: opción A autorizada (resolvedor JS + contrato nativo Kotlin, sin tocar el driver ni su
parche postinstall). Estado: **corrección y pruebas Node aprobadas; APK r5 preparado y atestado; Android no instalado ni
ejecutado.** C3A sigue abierta hasta la validación en dispositivo.

Evidencia: `docs/validacion-resolvedor-c3a-r5/`.

## 1. Origen del rechazo y decisión de §2.1

- El rechazo `SmartFin: registered database missing; not created` se lanza **dentro del código del parche postinstall** (caso
  a): `scripts/sqliteAndroidOpenExistingPatch.js` inserta en `SQLitePlugin.openDatabase` un `throw new Exception(...)` cuando
  `smartfinOpenExisting` y `!dbfile.isFile()`. No llama a código SmartFin.
- Registrar la clasificación en ese punto exigiría modificar el parche (opción B). **No se hizo.**
- La clasificación es **posterior al rechazo** y se basa únicamente en el registro de la tentativa creado al resolver
  (generación, archivo e identidad física `st_dev:st_ino` registrada), comparado con el estado actual de la ruta mediante
  `Os.stat` y su `errno`. Nunca se basa solo en si el archivo existe (§6).

## 2. Base de Git de r5 y diferencias con r4

| | |
|---|---|
| Base r5 | `fc0c11462eeeea7f4825034e6c98263785f029e7` (HEAD del worktree) |
| ¿Incluye el merge de main de las 23:30? | **Sí.** `fc0c114` es el fast-forward a `main` hecho por el actor externo tras el `git stash` (`reflog`: `reset: moving to HEAD` 23:30:39, `merge main: Fast-forward` 23:30:52) |
| Base atestada de r4 | `0f566ee` |
| Diferencias de producción `0f566ee..fc0c114` | **Ninguna** (solo configuración de agentes, hooks/guards, skills, CI y documentación) |
| `main` actual | `9a5d8cc` (skills, `syncAgentSkills`, `package.json` scripts). **No incorporado** |
| Operaciones de Git ajenas durante r5 | Ninguna (reflog sin entradas nuevas; stash `f49570ef` sigue presente y no se tocó) |

Las diferencias de `0f566ee..fc0c114` que tocan entradas revisadas (16 archivos de agentes: hooks, `settings.json`,
`AGENTS.md`, `CLAUDE.md`) están **declaradas en la atestación** (`r5DeclaredBaseDifferences.ownerMergeAgentFiles`) y el
preparador comprueba que ninguna entra en el workspace. `package.json` difiere del inventario 1a.4B r5 solo en finales de
línea (`lineEndingsOnly`); el workspace usa el `package.json` de la base 1a.4B r5.

Árbol fuente LF de r5: `C:/sf-c3a-r5-src` (clon independiente en `fc0c114` + el conjunto de cambios del worktree, con los
bytes de los archivos no cambiados alineados al checkout principal como en r2–r4: 10.852 archivos que solo difieren en finales
de línea; 0 diferencias de contenido). `C:/sf-c3a-r5-lf` es un primer intento abandonado: `ln -s` de Git Bash copió
`node_modules` en lugar de enlazarlo y un guard bloqueó su borrado; **no se eludió** y queda para que lo borres tú.

## 3. Fidelidad del simulador frente al driver real

Driver `react-native-sqlite-storage` 6.0.1 (tabla y hashes en `__tests__/helpers/c3a/driverFidelity.json`):

| Archivo | SHA-256 |
|---|---|
| `package.json` | `d5c1a64e…a04ea714` |
| `sqlite.js` | `5ea55a85…84752267` |
| `lib/sqlite.core.js` | `5220157c…185919e4` |
| `SQLitePlugin.java` (instalado; incluye el parche previo de sesiones) | `dba0b39c…5d5a69b59b6` |
| `CallbackContext.java` | `54e8c110…0433acc10f4ec` |
| `SQLitePlugin.java` + parche C3A (el que compila el APK) | `196e56b6…1365d4359` (igual en r2, r3, r4 y r5) |

| Ruta | Driver real | Simulador anterior (r2–r4) | Simulador r5 |
|---|---|---|---|
| O1 apertura correcta | promesa provisional resuelta antes del open nativo; `success(db)` | resolvía con la base | igual que el real |
| O2 nombre ya abierto | `success` sin llamada nativa | no modelado | igual |
| **O3 fallo nativo (cualquier causa)** | promesa provisional **resuelta**; `error(Error('Could not open database'))`, `code 0`; **mensaje nativo descartado** (solo logcat); borra `openDBs`; aborta transacciones; el `DBRunner` se elimina después de publicar el error | **rechazaba la promesa con el texto nativo** (`SmartFin: registered database missing…`) | igual que el real; el texto nativo solo va a `nativeLog` |
| O4 `DBRunner` aún registrado | «database started» sin abrir nada; su SQL nunca responde | no modelado | igual (`runnerLingers`) |
| O5 sin nombre | la promesa provisional rechaza con `Error` `code 0` | no modelado | igual |
| S1 error SQL | rechaza con **objeto plano** `{message, code: 0}` | `Error` | igual que el real |
| S2 SQL sin `DBRunner` | nunca se resuelve (error de lote solo registrado) | no modelado | igual |
| S3 SQL con el handle cerrado o tras un open fallido | nunca se resuelve (transacción «[stuck]» sin callback de error) | no modelado | igual |
| C1 cierre | resuelve `[undefined]` | resolvía | igual |
| C2 cierre sin abrir | rechaza con la **cadena** `'cannot close: database is not open'` | no modelado | igual |
| C3 cierre con transacción | `Error` `code 0` | no modelado | igual |
| C4 fallo nativo del cierre | rechaza con `undefined` | no modelado | igual |
| T1 transacciones | semántica WebSQL | `realSQLite` | **delegadas** en `realSQLite` (divergencia conocida: rechaza con `Error`; fuera de D-5, riesgo residual §23) |

Prueba de contrato: `__tests__/driverSimulatorFidelityC3AR5.test.ts` (19 pruebas) falla si cambia cualquier hash, si
desaparece del código real el ancla de una ruta, si el simulador deja de reproducir una ruta o si alguna ruta de la tabla no
tiene prueba. Los cuatro suites C3A (C3A, R2, R4 y D-5) usan ahora este simulador.

## 4. Reproducción inicial de D-5

`__tests__/databaseOpenFailureC3AR5.test.ts` se escribió antes de corregir. Ejecutada contra el JS de producción de r4
(`sqliteDatabase.ts`/`databaseLocation.ts` de `C:/sf-c3a-r2-lf`, hashes en
`node/reproduction-pre-fix-sources.sha256`): **14 de 16 fallan por sus aserciones** (`node/reproduction-pre-fix.txt`). Las
dos que pasan son la especificación Kotlin (12b) y la regresión de D-1. La de la carrera:

- Kotlin (modelo) rechaza la base registrada desaparecida y no crea el archivo;
- el driver entrega solo `Error('Could not open database')`, `code 0`;
- el código de r4 no produce `DATABASE_LOST`;
- queda `openingFailure` fijado y el vínculo nativo registrado;
- el segundo intento devuelve el mismo error generico enclavado, sin resolver de nuevo.

## 5. Capas responsables del bloqueo observado en r4

| Capa | Estado tras un open fallido | ¿Responsable? |
|---|---|---|
| a) `sqlite.core.js` | `openerrorcb` borra `openDBs[dbname]` y aborta las transacciones pendientes; el `DBRunner` nativo se retira solo | **No** (se limpia sola; prueba O3 del simulador) |
| b) resolvedor JS | `openingFailure` fijado en el `.catch` final: toda apertura posterior relanza el error hasta reiniciar | **Sí: el bloqueo** |
| c) registro Kotlin | `jsBinding` no se liberaba (el `.catch` dependía del texto que nunca llega) | **Sí: el vínculo colgado** |

El bloqueo está en (b) y (c), ambas de SmartFin: no hizo falta tocar el driver.

## 6. Causa raíz

`sqliteDatabase.ts` identificaba el rechazo por el texto `SmartFin: registered database missing`, que la capa JS del driver
nunca transmite. El simulador Node lo transmitía, así que las pruebas no lo detectaron. Sin coincidencia, el error genérico
caía en el `.catch` final, que fijaba `openingFailure` y no liberaba el vínculo nativo.

## 7. Contrato de error tipado

- `resolveForJs` devuelve `attemptId` (UUID) con cada resolución `open`/`create`; JS lo exige (`RESOLUTION_INVALID` si falta).
- Nuevo método nativo mínimo `classifyOpenFailure(token, attemptId)` (bajo `withParticipant`), y `classifyOpenFailure()` en
  `databaseLocation.ts` que valida la respuesta como `unknown`; una respuesta ilegible es `RESOLUTION_INVALID`, nunca pérdida.
- Clasificación (`SmartFinDatabaseLocation.classifyAttempt`, en este orden):

| Condición | Código |
|---|---|
| tentativa desconocida, ya consumida o desalojada | `OPEN_ATTEMPT_UNKNOWN` |
| diario de restauración presente | `RESTORE_PENDING` (mecanismo existente) |
| metadatos ausentes / ilegibles / no soportados | `METADATA_MISSING` / `METADATA_*` |
| los metadatos ya no nombran esa generación, archivo o identidad | `GENERATION_CHANGED` |
| instalación nueva (sin identidad registrada) | `DATABASE_OPEN_FAILED` |
| `Os.stat` → `ENOENT` | **`DATABASE_LOST`** (único origen) |
| `EACCES`/`EPERM`, o sin lectura/escritura | `DATABASE_ACCESS_DENIED` |
| otro `errno`, o `IOException` al leer la cabecera, o cualquier excepción inesperada | `DATABASE_IO_ERROR` |
| otra identidad física | `FILE_IDENTITY_MISMATCH` |
| contenido (reglas D-1: vacío, no SQLite, esquema ajeno) | `DATABASE_EMPTY` / `DATABASE_INVALID` / `SCHEMA_UNRECOGNIZED` |
| el mismo archivo SmartFin y legible, pero el open falló | `DATABASE_OPEN_FAILED` |

El texto `Could not open database` nunca se interpreta (prueba 2b).

## 8. Correlación con la tentativa

- `attempts`: mapa acotado `attemptId → {generación, archivo, identidad}` (`MAX_OPEN_ATTEMPTS = 8`, se desaloja el más antiguo);
  la lectura lo consume. Una tentativa desalojada nunca puede dar `DATABASE_LOST`.
- `jsBindings`: `attemptId → generationId`. La clasificación elimina solo el de esa tentativa; `releaseJsBinding(generación)`
  (cierre o rechazo) elimina los de la generación y sus registros. Sin variable global de «último error».
- JS clasifica **solo** lo que el driver notificó por su callback de error: `sqliteLifecycle.ts` marca esos objetos en un
  `WeakSet` (`isDriverReportedOpenFailure`), sin cambiar el valor del rechazo. Un timeout de recibo (aunque falle la
  cuarentena), una excepción síncrona del driver o cualquier otro rechazo **no** se clasifican y conservan el bloqueo existente
  (hallazgo M-1 de los revisores, corregido).

## 9. Mecanismo de liberación

Ante un fallo notificado por el driver, antes de existir conexión:

1. capa (a): ya limpia (el driver borró su estado);
2. capa (c): Kotlin consume el registro y quita el vínculo de esa tentativa, en la misma sección `synchronized`;
3. capa (b): no se fija `openingFailure`; `databasePromise` vuelve a `undefined`; la siguiente llamada empieza con una
   **resolución explícita** (sin reintento automático).

Se conservan los metadatos; no se activa otra generación; no se toca la base; nada queda abierto. La comprobación de estructura
de solo lectura se ejecuta ahora bajo `sqliteLifecycleReceipt('structure verification')`: un reintento inmediato que
encontrara el `DBRunner` moribundo (ruta O4) termina en el timeout con cuarentena y bloqueo, nunca en una espera ilimitada
(prueba 12c).

## 10. Garantías conservadas de D-1, D-2 y D-4

- **D-1:** resolución, `inspect`, apertura sin `CREATE`, `verifyOpenedDatabase` y estructura antes de cualquier esquema o
  migración: sin cambios. Pruebas D-1 del suite r5, R2 y C3A aprobadas; la base vacía o ajena se rechaza antes del driver.
- **D-2:** el conjunto `invalidated` de JS no se toca; `assertResolutionUsable` sigue antes del driver. Prueba 15: tras
  liberar una apertura fallida y volver el archivo con la misma identidad, la generación invalidada sigue rechazada dos veces
  sin llegar al driver.
- **D-4:** `parse()` sin cambios (`formatVersion` solo `Int 1`); prueba 17/17b de R2 aprobadas.

## 11. Archivos modificados

Producción (5): `src/database/sqliteDatabase.ts`, `src/database/databaseLocation.ts`, `src/database/sqliteLifecycle.ts`,
`android/.../SmartFinDatabaseLocation.kt`, `android/.../SmartFinDatabaseLifecycleModule.kt`.

Pruebas y simulador: `__tests__/databaseOpenFailureC3AR5.test.ts` (nuevo, 20), `__tests__/driverSimulatorFidelityC3AR5.test.ts`
(nuevo, 19), `__tests__/phaseC3AHarnessR5.test.ts` (nuevo, 18), `__tests__/helpers/c3a/driverSimulator.ts` y
`driverFidelity.json` (nuevos), `__tests__/helpers/c3a/locationModel.ts` (port de la clasificación), y los dobles de
`databaseResolverC3A`, `databaseResolverC3AR2`, `phaseC3AAdoptionR4` y `localSnapshotCoordination`.

Arnés: `scripts/c3a/PhaseC3AProbe.kt` (`classificationMatrix`, arreglos `race-delete`/`race-corrupt`, `pendingOpenAttempts`),
`scripts/c3a/phaseC3AHarness.js` (campaña `phasec3a-driver-open-existing` r5). Herramientas r5 derivadas por sustitución exacta
de las r4 fijadas: `prepare-android-c3a-r5.cjs`, `apk-identity-c3a-r5.cjs`, `inventory-c3a-r5.cjs`, `run-android-c3a-r5.ps1`,
`run-c3a-twostage-r5.ps1`, `run-all-c3a-r5.ps1`.

No modificados: driver y parche postinstall, migraciones, tablas, triggers, cálculos financieros, interfaz, respaldos
(`BACKUP_PUBLICATION_UI_ENABLED = false`), guards, hooks, oráculos.

## 12. Diff de producción

`docs/validacion-resolvedor-c3a-r5/diff/production-r4-to-r5.diff` (respecto de las fuentes atestadas en r4):

| Archivo | + | − |
|---|---|---|
| `SmartFinDatabaseLocation.kt` | 76 | 7 |
| `databaseLocation.ts` | 26 | 4 |
| `sqliteDatabase.ts` | 23 | 8 |
| `sqliteLifecycle.ts` | 12 | 1 |
| `SmartFinDatabaseLifecycleModule.kt` | 4 | 0 |

## 13. Pruebas específicas y capa de ejecución

Capas: **Node** (Jest, código de producción real, SQLite real, simulador fiel del driver y especificación Kotlin);
**dispositivo** (Kotlin real, driver real): preparado, no ejecutado. **Kotlin JVM:** no existe infraestructura de pruebas JVM en
el proyecto; la conformidad del Kotlin real se mide en el dispositivo con `classificationMatrix`.

| § 9 | Prueba | Capa |
|---|---|---|
| 1, 3, 4, 5, 6, 7 | D-5 «1-7» | Node; dispositivo: `registered-database-lost-between-resolution-and-open` + matriz |
| 2 | D-5 «1-7» y «2b»; fidelidad O3 | Node; dispositivo: `driver-reports-only-generic-open-failure` |
| 8 | D-5 «8» | Node; dispositivo: `…corrupted…-is-not-lost` (negativo) + matriz |
| 9 | D-5 «9-11» (EACCES, sin permisos) | Node; dispositivo: matriz (`chmod 000`) |
| 10 | D-5 «9-11» (EIO, cabecera) | Node (no inyectable en dispositivo) |
| 11 | D-5 «9-11» (desconocida) | Node; dispositivo: matriz |
| 12 | D-5 «12», «12b», «12c», «12d», «12e» | Node; dispositivo: matriz (aislamiento) |
| 13 | D-5 «13» | Node; dispositivo: matriz (consumo, límite) |
| 14 | D-5 «14» | Node; dispositivo: conexión concurrente `c3a-other.db` |
| 15 | D-5 «15»; R2 14-16 | Node; dispositivo: `phasec3a-stale` |
| 16, 17 | D-5 «16-17»; R2 18-19 | Node; dispositivo: `nativeOpenersMatrix` |
| 18 | D-5 «18»; R2 1 | Node; dispositivo: `phasec3a-js-fresh` |
| 19, 20 | `phaseC3AAdoptionR4` | Node; dispositivo: pares de dos procesos |
| 21 | `driverSimulatorFidelityC3AR5` | Node |

## 14. Resultados de Jest

| Ejecución | Resultado |
|---|---|
| Suite D-5 | 20/20 |
| C3A, C1, C2 y auditoría C (13 suites) | 256/256 (`node/jest-c3a-c1-c2.txt`) |
| Reproducciones | 29/29 |
| **Jest completo (final)** | **106 suites, 1724 aprobadas, 14 omitidas, 0 fallos** (`node/jest-full-final.txt`) |

Una ejecución completa anterior tuvo un fallo de `transactionsScreen.test.tsx` por timeout de 5 s bajo carga paralela; pasa
aislado y en la ejecución final.

Expectativas actualizadas legítimamente por D-5 (no regresiones):

- `databaseResolverC3A` «inicialización interrumpida»: `rejects.toThrow` → `rejects.toMatchObject({message, code: 0})`, porque
  el driver real rechaza un error SQL con un objeto plano (ruta S1); el hecho comprobado (fallo con ese mensaje) es el mismo.
- R2 y R4: el vínculo nativo se lee de la especificación Kotlin (`openJsBinding`) en vez de una variable local; misma aserción.
- `localSnapshotCoordination`: el doble nativo añade `attemptId` y `classifyOpenFailure` (nunca alcanzado).

Ningún oráculo regenerado ni aserción histórica relajada.

## 15. TypeScript y ESLint

`npm run typecheck`: exit 0. `npm run lint`: 0 errores, 5 avisos preexistentes en scripts de fases 5E3/6A/6B ajenos.
`git diff --check` en el worktree: limpio (en el árbol LF solo aparece `scripts/patchReactNativeSqliteStorage.js`, con CRLF desde
r2 e idéntico a la atestación r4).

## 16. Estado de Git

Sin commit, push ni integración. Worktree en `fc0c114` con el trabajo C3A sin confirmar; stash `f49570ef` conservado; `main` en
`9a5d8cc` sin tocar; checkout principal sin modificar.

## 17. Integridad histórica

`docs/validacion-resolvedor-c3a-r5/git-integrity.json`:

- 64 de 70 evidencias r2/r3 registradas antes del stash: **idénticas byte a byte**.
- 6 (logs de runners r2/r3 y cuatro `logcat.txt`): **texto conservado, hash cambiado**; su contenido es igual al blob del stash
  ignorando `\r`. Causa: la normalización de finales de línea del stash externo del 7 de noviembre.
- r5 no escribió ningún archivo en las carpetas de evidencia r1–r4.
- Recomendación (no implementada): marcar los logs de evidencia como `-text` en `.gitattributes`
  (p. ej. `docs/validacion-*/**/*.log -text` y `docs/validacion-*/**/logcat.txt -text`).

## 18. Compilación Kotlin

`./gradlew.bat --offline --no-daemon --max-workers=2 assembleRelease '-PreactNativeArchitectures=arm64-v8a,x86_64'` en
`C:/sf-c3a-r5-20261108/android`: **BUILD SUCCESSFUL** en 6 min 42 s, 275 tareas (`build/gradle-build.txt`). Ningún aviso en
`SmartFinDatabaseLocation.kt` ni en `SmartFinDatabaseLifecycleModule.kt`; los avisos existentes son de dependencias y de los
paquetes sintéticos (APIs obsoletas, nombres de parámetros), como en r4.

## 19. APK e identidad SHA-256

`apk-identity-c3a-r5.cjs` → `authorization/apk-identity.json`:

| | |
|---|---|
| Ruta | `C:/sf-c3a-r5-20261108/android/app/build/outputs/apk/release/app-release.apk` |
| SHA-256 | `248ab0bfd03b6c7890cbc69e964e1dcae4ed9a1742c780484f54ce9edd6d31f1` |
| Tamaño | 33.931.548 bytes |
| Paquete | `com.smartfin.snapshot5b2.tests`, release, no depurable, minSdk 24, targetSdk 36 |
| Atestación embebida | idéntica byte a byte (`f58996c9…`) |
| Bundle | Hermes (`c61fbc03`); contiene `classifyOpenFailure`, `attemptId`, `DriverOpenRefused`, `structure verification` y las campañas r5; **no** contiene `registered database missing` |
| Dex | clases C3A y `SmartFinDatabaseLocation$OpenAttempt`; códigos D-5; `classificationMatrix`, `race-delete`, `race-corrupt` |
| Rechaza | todos los APK y atestaciones anteriores, incluidos los de r4 (`694d77ad…`, `e2be08ef…`) |

Correspondencia: el preparador comprobó fuentes Kotlin, JS y driver contra la atestación; la herramienta de identidad volvió a
verificar el workspace, el árbol fuente y las fuentes del arnés antes de leer el APK. Inventario r5 `verify`: sin cambios.

## 20. Nueva atestación

`C:/sf-c3a-r5-20261108/source-fingerprints.json`, SHA-256 `f58996c98a0d49bc4153460e10c09fa803387fb7bd435cc9b22b63c407ad5d44`
(fase `C3A r5`; 395 archivos atestados, 391 fuentes). Diferencias con la atestación r4 (`e2be08ef…`): exactamente las 5
fuentes de producción de D-5 y los 2 archivos del arnés. Árbol de producción `f751e1d9…` (r4: `1e81c7d9…`). Driver comprobado
contra la tabla de fidelidad. Inventario r5: `authorization/inputs.sha256.json` (oráculos, migraciones y evidencia previa sin
cambios; guards solo por el merge del propietario, declarado).

## 21. Preparación de API 24

`run-all-c3a-r5.ps1 -Serial emulator-5554 -Api 24`, desde `C:/sf-c3a-r5-src`: las 28 campañas C3A desde el principio con
detención en el primer fallo, y después las 32 regresiones. Cambios de cobertura:

- `phasec3a-native`: 9 registros (añade `classificationMatrix`, 14 casos de Kotlin real).
- `phasec3a-driver-open-existing` (3 registros): error genérico del driver; pérdida entre resolución y apertura → `DATABASE_LOST`,
  tres capas liberadas, segundo intento rechazado en < 5 s sin llegar al driver, ningún archivo creado, conexión concurrente
  intacta; **caso negativo**: base sobrescrita con bytes no SQLite en la ruta registrada → `DATABASE_INVALID`, bytes conservados.
  La ventana entre resolución y apertura se alcanza envolviendo en el arnés la exportación `openDatabase` del driver; la
  campaña exige que el driver real fuera llamado y notificara exactamente un error.
- `phasec3a-stale`: D-2 en dispositivo.
- **Desviación declarada:** la inyección se hace dentro del proceso del APK sintético (mismo uid que concedería `run-as`),
  porque el APK es release no depurable y `run-as` no está disponible en él.

## 22. Preparación de API 35

El mismo APK, `run-all-c3a-r5.ps1 -Serial AXCC6R3919012932 -Api 35`, con la misma cobertura. Sin reinicio físico del HONOR; la
comprobación de `phasec3a-reboot-verify` requiere autorización específica.

## 23. Riesgos restantes

- Kotlin real sin ejecutar en dispositivo (la compilación solo prueba tipos); la matriz y la campaña lo medirán.
- El simulador delega las transacciones en `realSQLite`, que rechaza con `Error` y no con objeto plano (ruta T1); fuera de D-5.
- Tras un rechazo, un reintento inmediato puede encontrar el `DBRunner` moribundo y esperar ~10 s antes de exigir reinicio
  (falla cerrado).
- L-3: un vínculo puede quedar registrado tras `failedInitialization`; a tener en cuenta en C3B. L-4: una instalación nueva que
  falla al crear devuelve `recoveryRequired=true`; decisión de UX pendiente.
- D-3, identidad persistente del dataset y reutilización de inodo (C3B); postinstall del parche en producción; integración de la
  rama.

Revisiones independientes: `android-native-reviewer` y `financial-reviewer`: **aprobado con condiciones, sin bloqueos**. Sus
hallazgos M-1, L-1, L-2 y L-5 y el error de tipos que señalaron están corregidos y reverificados por ellos.

## 24. Veredicto para ejecutar Android

**Preparado para ejecutar Android, pendiente de tu autorización** (esta tarea no autoriza instalar ni ejecutar):

- D-5 reproducido con el simulador fiel y corregido; `DATABASE_LOST` sin depender del texto del driver y correlacionado con la
  tentativa; errores desconocidos nunca clasificados como pérdida; estado liberado en las capas responsables; D-1, D-2 y D-4
  conservados; sin estado persistente nuevo; reglas financieras sin cambios.
- Jest, regresiones, TypeScript y ESLint aprobados; Kotlin compila; APK nuevo identificado y atestado sobre `fc0c114`; la
  campaña incluye un caso negativo de clasificación en dispositivo; guards y oráculos intactos.

**Detención por §2.2:** al final de la tarea se detectó una operación de Git que no hice: `main` avanzó de `9a5d8cc` a
`c179e6e` por un `git pull` (fast-forward) a las 12:22 que trajo el PR #2 del propietario (`634f5ca`: `.claude/rules/*.md` y una
línea de `CLAUDE.md`). No afecta al worktree, a la base `fc0c114`, al árbol fuente ni al workspace (archivos de agentes, fuera
del workspace). Por la política de detención no se hizo nada más tras detectarlo.

## 25. Ejecución Android r5, intento 1 (8 de noviembre de 2026): detenida en `phasec3a-driver-open-existing`

### 25.1 Comprobaciones previas (solo lectura)

- Cambio externo en `main`: `9a5d8cc → c179e6e` por `pull: Fast-forward` (reflog del checkout principal, 12:22:26). Trae `634f5ca`
  y el merge del PR #2 (commits firmados con la cuenta `nestortada`; el reflog no registra quién ejecutó el `pull`). Toca solo
  `.claude/rules/*.md` (6 nuevos) y una línea de `CLAUDE.md`: ninguno está en la atestación ni en el workspace.
- `android-run/preflight.json`: APK `248ab0bf…` (33.931.548 bytes), atestación `f58996c9…`, copia embebida idéntica, 395 archivos
  del workspace, 391 fuentes, arnés y driver sin deriva; worktree igual al árbol fuente; guards del worktree sin modificar;
  `BACKUP_PUBLICATION_UI_ENABLED = false`. Inventario r5 `verify`: sin cambios.
- Worktree en `fc0c114`, stash `f49570ef` conservado; existe además un worktree ajeno `smartfin-contextual-rules-0e35e9`
  (no tocado).

### 25.2 API 24 (`emulator-5554`, `SmartFin_Guard_Synthetic_API24`, arranque nuevo con `-no-snapshot-save`)

`run-all-c3a-r5.ps1 -Serial emulator-5554 -Api 24` ([log](validacion-resolvedor-c3a-r5/android-run/android-api24.log)).

**Aprobadas 21 de 28 campañas C3A** (los tres pares cuentan como 6):

| Campaña | Resultado |
|---|---|
| `phasec3a-native` | 9/9 registros; matrices **113/113**: `resolverMatrix` 65, `confirmationMatrix` 4, `verifyOpenedMatrix` 6, **`classificationMatrix` 14**, `identityMatrix` 9, `concurrencyMatrix` 2, `nativeOpenersMatrix` 13 |
| `phasec3a-js-fresh` | ✓ |
| Pares `adopt`, `adopt-wal`, `same-process` | ✓, veredicto del host aprobado en los tres |
| `phasec3a-refused-*` (13) | ✓ |
| **`phasec3a-driver-open-existing`** | **✗ (§25.3)** |
| `stale`, `capture`, `init-interrupted`/`-resume`, `restart-stage`/`-verify` y las 32 regresiones | No ejecutadas |

`classificationMatrix` con Kotlin real (14/14): base borrada → `DATABASE_LOST`; sustituida → `FILE_IDENTITY_MISMATCH`;
sobrescrita en sitio → `DATABASE_INVALID` con la misma identidad; truncada → `DATABASE_EMPTY`; `chmod 000` →
`DATABASE_ACCESS_DENIED`; archivo intacto → `DATABASE_OPEN_FAILED`; cambio de generación → `GENERATION_CHANGED`; diario →
`RESTORE_PENDING`; instalación nueva → `DATABASE_OPEN_FAILED`; la clasificación de una tentativa conserva el vínculo y el
registro de la otra; consumo al leer; tentativa desconocida nunca es pérdida; liberación por generación; con 9 tentativas se
conservan 8, la desalojada da `OPEN_ATTEMPT_UNKNOWN` y la siguiente `DATABASE_LOST`. En todos los casos: metadatos intactos,
ningún archivo nuevo, vínculo y registro liberados.

`com.smartfin` no está instalado en el emulador; `production-package-unchanged.json` = `true` en todas las campañas. El HONOR
no recibió ninguna orden.

### 25.3 Fallo: defecto del arnés

- Registro `driver-reports-only-generic-open-failure`, error `TypeError: undefined is not a function`.
- Pila Hermes traducida con el mapa del build release: `phaseC3AHarness.js:299` (`await created.close()`) →
  `vendor/sqlite/lib/sqlite.core.js:302` (`error(newSQLError("database cannot be closed while a transaction is in progress"))`).
- Antes de ese punto el registro **aprobó** sus comprobaciones de D-5 con el driver real: rechazo de `c3a-missing.db` con
  `Error('Could not open database')`, `code 0`; el mensaje nativo
  `java.lang.Exception: SmartFin: registered database missing; not created` (`SQLitePlugin.java:395`) solo en logcat; ningún
  archivo creado.
- Causa: en este proceso nuevo el arnés abre el driver directamente antes de cualquier llamada de producción, así que
  `enablePromise(true)` (que solo hace `openSmartFinDatabase`) aún no se ha ejecutado. En modo callback, `executeSql` no
  devuelve promesa, el `await` no espera, `close()` encuentra la transacción en curso y el driver invoca un callback de error
  inexistente. Esta parte del registro viene de r2 y nunca se había ejecutado en dispositivo (en r4 el registro se detuvo
  antes).
- **No es un defecto de producción ni del driver.** No se alcanzaron los registros de pérdida y corrupción entre resolución y
  apertura.

**Propuesta (no aplicada; requiere autorización y un ciclo r6 de arnés: atestación y APK nuevos):** en
`runDriverOpenExisting`, llamar a `enablePromise(true)` de `react-native-sqlite-storage` al empezar (el mismo modo que usa
producción) y añadir a `phaseC3AHarnessR5.test.ts` una comprobación estática de esa llamada. Sin cambios de producción.

### 25.4 Estado al detenerse

No se reintentó, recompiló ni modificó nada. Emulador apagado. HONOR sin tocar. Worktree en `fc0c114`, stash conservado,
`main` en `c179e6e` sin tocar. Inventario r5 `verify` sin cambios; las 64 evidencias íntegras y los 6 logs de r2/r3 sin nuevas
modificaciones; r5 no escribió en las carpetas r1–r4.

**Veredicto:** C3A r5 **no** está validada en Android. API 24: 21/28 campañas C3A; matriz nativa de D-5 14/14 con Kotlin real;
la ruta JS del error genérico confirmada; pendientes la pérdida y la corrupción por la ruta JS completa, `stale`, captura,
interrupción, reinicio, las 32 regresiones y todo API 35.
